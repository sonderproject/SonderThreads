import { query, queryOne } from "@/lib/db/client";

/**
 * Finished appointments become visits by themselves (Dec 1, 2026): the user's own bookings with a
 * person (an hour after they start) and calendar invitations with a person (once they end), from the
 * last 7 days, when no visit is logged for that person within 12 hours. A repeat client's visit gets
 * their usual service (and its price) from their last visit. Each appointment is claimed in
 * appointment_outcomes first, so two open tabs never log it twice; a failed save releases the claim.
 * `logVisit` saves the visit and returns its id (lib/actions/day.ts passes createCheckIn).
 */
export type VisitToLog = { personId: string; checkedInAt: string; reason: string | null; serviceId: string | null };

type Due = { source: "booking" | "invite"; source_id: string; person_id: string; title: string; starts_at: string | Date };

export async function autoLogFor(userId: string, logVisit: (visit: VisitToLog) => Promise<string>): Promise<number> {
  const due = await query<Due>(
    `with appts as (
       select 'booking'::text as source, b.id as source_id, b.person_id, 'Appointment'::text as title, b.starts_at
         from bookings b
        where b.user_id = $1 and b.canceled_at is null and b.person_id is not null
          and b.starts_at between now() - interval '7 days' and now() - interval '1 hour'
       union all
       select 'invite', i.id, a.person_id, i.title, i.starts_at
         from calendar_invites i
         join calendar_invite_attendees a on a.invite_id = i.id
        where i.organizer_user_id = $1 and i.status = 'active' and a.person_id is not null
          and a.removed_at is null and a.rsvp_status <> 'declined'
          and i.ends_at between now() - interval '7 days' and now() - interval '15 minutes'
     )
     select x.source, x.source_id, x.person_id, x.title, x.starts_at
       from appts x
       join people p on p.id = x.person_id and p.deleted_at is null and p.exited_on is null
      where not exists (select 1 from appointment_outcomes o where o.source = x.source and o.source_id = x.source_id and o.person_id = x.person_id)
        and not exists (
          select 1 from check_ins c
           where c.person_id = x.person_id and c.deleted_at is null
             and c.checked_in_at between x.starts_at - interval '12 hours' and x.starts_at + interval '12 hours')
      order by x.starts_at
      limit 20`,
    [userId],
  );
  let logged = 0;
  for (const a of due) {
    const key = [a.source, a.source_id, a.person_id];
    const claimed = await queryOne(
      `insert into appointment_outcomes (user_id, source, source_id, person_id, outcome, auto_logged)
       values ($1, $2, $3, $4, 'happened', true) on conflict (source, source_id, person_id) do nothing returning 1`,
      [userId, ...key],
    );
    if (!claimed) continue;
    try {
      const usual = await queryOne<{ service_id: string }>(
        `select service_id from check_ins where person_id = $1 and deleted_at is null and service_id is not null
          order by checked_in_at desc limit 1`,
        [a.person_id],
      );
      const id = await logVisit({
        personId: a.person_id,
        checkedInAt: new Date(a.starts_at).toISOString(),
        reason: a.source === "invite" ? a.title.slice(0, 200) : null,
        serviceId: usual?.service_id ?? null,
      });
      await query(`update appointment_outcomes set check_in_id = $4 where source = $1 and source_id = $2 and person_id = $3`, [...key, id]);
      logged++;
    } catch {
      // Couldn't log it (e.g. a view-only account): release the claim so it's tried again later.
      await query(`delete from appointment_outcomes where source = $1 and source_id = $2 and person_id = $3 and check_in_id is null`, key);
    }
  }
  return logged;
}
