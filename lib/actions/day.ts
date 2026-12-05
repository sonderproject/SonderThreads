"use server";

import { readOnlyReason } from "@/lib/billing";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { query, queryOne } from "@/lib/db/client";
import { getTimeZone } from "@/lib/timezone";
import { createCheckIn, deleteCheckIn } from "./check-ins";
import { createTask } from "./tasks";
import { autoLogFor } from "@/lib/auto-log";

/**
 * Start my day (Nov 30, 2026): finished appointments become visits by themselves (Dec 1, 2026), and
 * all overdue tasks move in one tap. Only the signed-in person's own bookings, events and tasks.
 */

/** Appointments the app logged as visits by itself, shown on Home for a day with a "No-show" undo. */
export type AutoLogged = {
  source: "booking" | "invite";
  sourceId: string;
  personId: string;
  personName: string;
  checkInId: string;
  startsAt: string;
  reason: string | null;
  amountCents: number | null;
};

/**
 * Logs finished appointments as visits without asking (Dec 1, 2026; replaces "Did these happen?").
 * The rules live in lib/auto-log.ts. Called from the browser (components/home/AutoLogAppointments.tsx),
 * not while a page renders, because logging a visit refreshes cached pages.
 */
export async function autoLogAppointments(): Promise<{ logged: number }> {
  try {
    const userId = await requireUserId();
    if (await readOnlyReason()) return { logged: 0 }; // view-only: nothing is logged
    const logged = await autoLogFor(userId, async (visit) => {
      // A service that's since been removed from the list: log the visit without it.
      const saved = await createCheckIn(visit).catch(() => createCheckIn({ ...visit, serviceId: null }));
      return saved.id;
    });
    if (logged) revalidatePath("/");
    return { logged };
  } catch (err) {
    unstable_rethrow(err);
    return { logged: 0 };
  }
}

/** Visits logged automatically in the last 24 hours that are still on the record, newest first. */
export async function recentAutoLogged(): Promise<AutoLogged[]> {
  const userId = await requireUserId();
  return query<AutoLogged>(
    `select o.source, o.source_id as "sourceId", o.person_id as "personId", p.display_name as "personName",
            c.id as "checkInId", c.checked_in_at as "startsAt", c.reason, c.amount_cents as "amountCents"
       from appointment_outcomes o
       join check_ins c on c.id = o.check_in_id and c.deleted_at is null
       join people p on p.id = o.person_id and p.deleted_at is null
      where o.user_id = $1 and o.auto_logged and o.outcome = 'happened' and o.created_at > now() - interval '24 hours'
      order by c.checked_in_at desc
      limit 10`,
    [userId],
  );
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** Undo an automatic visit: it was a no-show. Removes the visit and adds "Reschedule with …" for tomorrow 9 AM. */
export async function markAutoLoggedNoShow(input: { source: string; sourceId: string; personId: string }): Promise<Result<{ message: string }>> {
  try {
    const userId = await requireUserId();
    const readOnly = await readOnlyReason();
    if (readOnly) return { ok: false, error: readOnly };
    const row = await queryOne<{ check_in_id: string | null; name: string }>(
      `select o.check_in_id, p.display_name as name from appointment_outcomes o join people p on p.id = o.person_id
        where o.source = $1 and o.source_id = $2 and o.person_id = $3 and o.user_id = $4 and o.auto_logged and o.outcome = 'happened'`,
      [input.source, input.sourceId, input.personId, userId],
    );
    if (!row) return { ok: false, error: "Couldn't find that visit." };
    if (row.check_in_id) await deleteCheckIn(row.check_in_id);
    await query(
      `update appointment_outcomes set outcome = 'no_show', check_in_id = null where source = $1 and source_id = $2 and person_id = $3`,
      [input.source, input.sourceId, input.personId],
    );
    const first = row.name.split(" ")[0];
    const tz = await getTimeZone();
    const due = await queryOne<{ at: string }>(`select ((((now() at time zone $1)::date + 1) + time '09:00') at time zone $1) as at`, [tz]);
    await createTask({ title: `Reschedule with ${first}`, personId: input.personId, dueAt: due ? new Date(due.at).toISOString() : null });
    revalidatePath("/");
    return { ok: true, data: { message: `Marked as a no-show. Added "Reschedule with ${first}" for tomorrow.` } };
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
    const readOnly = await readOnlyReason();
    if (readOnly) return { ok: false, error: readOnly };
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
