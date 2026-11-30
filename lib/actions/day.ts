"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { query, queryOne } from "@/lib/db/client";
import { getTimeZone } from "@/lib/timezone";
import { createCheckIn } from "./check-ins";
import { createTask } from "./tasks";

/**
 * Start my day (Nov 30, 2026): "Did it happen?" for appointments that just ended, and moving all
 * overdue tasks in one tap. Only the signed-in person's own bookings, events and tasks.
 */

export type PendingAppointment = {
  source: "booking" | "invite";
  sourceId: string;
  personId: string;
  personName: string;
  title: string;
  startsAt: string;
};

/**
 * Appointments with a person that ended in the last 7 days, not answered yet, and with no visit
 * logged for that person around that time. At most 5, newest first.
 */
export async function pendingAppointments(): Promise<PendingAppointment[]> {
  const userId = await requireUserId();
  return query<PendingAppointment>(
    `with appts as (
       select 'booking'::text as source, b.id as source_id, b.person_id, 'Appointment'::text as title, b.starts_at
         from bookings b
        where b.user_id = $1 and b.canceled_at is null and b.person_id is not null
          and b.starts_at between now() - interval '7 days' and now() - interval '15 minutes'
       union all
       select 'invite', i.id, a.person_id, i.title, i.starts_at
         from calendar_invites i
         join calendar_invite_attendees a on a.invite_id = i.id
        where i.organizer_user_id = $1 and i.status = 'active' and a.person_id is not null
          and a.removed_at is null and a.rsvp_status <> 'declined'
          and i.ends_at between now() - interval '7 days' and now()
     )
     select x.source, x.source_id as "sourceId", x.person_id as "personId", p.display_name as "personName", x.title, x.starts_at as "startsAt"
       from appts x
       join people p on p.id = x.person_id and p.deleted_at is null and p.exited_on is null
      where not exists (select 1 from appointment_outcomes o where o.source = x.source and o.source_id = x.source_id and o.person_id = x.person_id)
        and not exists (
          select 1 from check_ins c
           where c.person_id = x.person_id and c.deleted_at is null
             and c.checked_in_at between x.starts_at - interval '12 hours' and x.starts_at + interval '12 hours')
      order by x.starts_at desc
      limit 5`,
    [userId],
  );
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** ✓ Happened (logs the visit at the appointment time), ✗ No-show (adds a "Reschedule" task), or dismiss. */
export async function answerAppointment(input: {
  source: string;
  sourceId: string;
  personId: string;
  outcome: "happened" | "no_show" | "dismissed";
}): Promise<Result<{ checkInId: string | null; message: string }>> {
  try {
    const userId = await requireUserId();
    if (!["booking", "invite"].includes(input.source) || !["happened", "no_show", "dismissed"].includes(input.outcome)) {
      return { ok: false, error: "Something's off with that appointment." };
    }
    // The appointment must be this user's own, with this person on it.
    const appt =
      input.source === "booking"
        ? await queryOne<{ starts_at: string; title: string; name: string }>(
            `select b.starts_at, 'Appointment' as title, p.display_name as name from bookings b join people p on p.id = b.person_id
              where b.id = $1 and b.user_id = $2 and b.person_id = $3`,
            [input.sourceId, userId, input.personId],
          )
        : await queryOne<{ starts_at: string; title: string; name: string }>(
            `select i.starts_at, i.title, p.display_name as name from calendar_invites i
               join calendar_invite_attendees a on a.invite_id = i.id join people p on p.id = a.person_id
              where i.id = $1 and i.organizer_user_id = $2 and a.person_id = $3`,
            [input.sourceId, userId, input.personId],
          );
    if (!appt) return { ok: false, error: "Couldn't find that appointment." };

    let checkInId: string | null = null;
    let message = "Got it.";
    if (input.outcome === "happened") {
      const visit = await createCheckIn({
        personId: input.personId,
        checkedInAt: new Date(appt.starts_at).toISOString(),
        reason: input.source === "invite" ? appt.title.slice(0, 200) : null,
      });
      checkInId = visit.id;
      message = `Logged the visit with ${appt.name}.`;
    } else if (input.outcome === "no_show") {
      // Tomorrow at 9 AM in the user's own time zone.
      const tz = await getTimeZone();
      const due = await queryOne<{ at: string }>(`select ((((now() at time zone $1)::date + 1) + time '09:00') at time zone $1) as at`, [tz]);
      await createTask({ title: `Reschedule with ${appt.name.split(" ")[0]}`, personId: input.personId, dueAt: due ? new Date(due.at).toISOString() : null });
      message = `Marked as a no-show. Added "Reschedule with ${appt.name.split(" ")[0]}" for tomorrow.`;
    }
    await query(
      `insert into appointment_outcomes (user_id, source, source_id, person_id, outcome, check_in_id)
       values ($1, $2, $3, $4, $5, $6) on conflict (source, source_id, person_id) do nothing`,
      [userId, input.source, input.sourceId, input.personId, input.outcome, checkInId],
    );
    revalidatePath("/");
    return { ok: true, data: { checkInId, message } };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't save that." };
  }
}

/**
 * Moves every overdue task (due before today, not done) to today, tomorrow or next Monday,
 * keeping each task's time of day. Only the user's own tasks.
 */
export async function moveOverdueTasks(to: "today" | "tomorrow" | "next_week"): Promise<Result<{ moved: number }>> {
  try {
    const userId = await requireUserId();
    const tz = await getTimeZone();
    const target =
      to === "today"
        ? "(now() at time zone $2)::date"
        : to === "tomorrow"
          ? "(now() at time zone $2)::date + 1"
          : // next Monday
            "(now() at time zone $2)::date + (8 - extract(isodow from (now() at time zone $2))::int)";
    const rows = await query<{ id: string }>(
      `update tasks
          set due_at = due_at + ((${target} - (due_at at time zone $2)::date) * interval '1 day')
        where user_id = $1 and deleted_at is null and not completed and due_at is not null
          and (due_at at time zone $2)::date < (now() at time zone $2)::date
       returning id`,
      [userId, tz],
    );
    revalidatePath("/");
    revalidatePath("/tasks");
    return { ok: true, data: { moved: rows.length } };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't move those tasks." };
  }
}

/** How many appointments today (bookings and calendar events), in the user's time zone. */
export async function appointmentsToday(): Promise<number> {
  const userId = await requireUserId();
  const tz = await getTimeZone();
  const row = await queryOne<{ n: number }>(
    `select ((select count(*) from bookings where user_id = $1 and canceled_at is null and (starts_at at time zone $2)::date = (now() at time zone $2)::date)
           + (select count(*) from calendar_invites where organizer_user_id = $1 and status = 'active' and (starts_at at time zone $2)::date = (now() at time zone $2)::date))::int as n`,
    [userId, tz],
  );
  return row?.n ?? 0;
}
