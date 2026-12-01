import { query } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";
import type { SectionRole } from "@/lib/note-draft";
import { learnablePhrases, nameWords, usualFollowUps, type LearnedRow } from "@/lib/note-learning";

/** Database side of notes that learn (lib/note-learning.ts). The caller passes the signed-in user's id. */

/**
 * Remembers the clauses in a saved note for this user (lib/note-learning.ts), with which people they were
 * used for (up to 5). Rarely used ones that never reached 3 people are purged after 180 days.
 */
export async function learnFromNote(userId: string, personId: string, sections: { role: SectionRole; text: string }[]): Promise<void> {
  const learned = learnablePhrases(sections);
  if (!learned.length) return;
  await query(
    `insert into learned_phrases (user_id, role, phrase, people)
     select $1, l.role, l.phrase, array[$2::uuid] from jsonb_to_recordset($3::jsonb) as l(role text, phrase text)
     on conflict (user_id, role, phrase) do update set
       uses = learned_phrases.uses + 1,
       last_used_at = now(),
       people = case when $2::uuid = any(learned_phrases.people) or cardinality(learned_phrases.people) >= 5
                     then learned_phrases.people else learned_phrases.people || $2::uuid end`,
    [userId, personId, JSON.stringify(learned)],
  );
  if (Math.random() < 0.05) {
    await query(`delete from learned_phrases where user_id = $1 and cardinality(people) < 3 and last_used_at < now() - interval '180 days'`, [userId]);
  }
}

/** What the app has learned from this user's notes and tasks, for a note about this person. */
export async function learnedFor(userId: string, person: { id: string; first_name: string | null; display_name: string }) {
  const [rows, names, past, open] = await Promise.all([
    query<LearnedRow>(
      `select role, phrase, cardinality(people)::int as people, uses from learned_phrases
        where user_id = $1 and cardinality(people) >= 3 order by uses desc limit 200`, [userId]),
    query<{ name: string }>(
      `select concat_ws(' ', display_name, first_name, last_name) as name from people
        where ${mineOrOrg("$1")} and deleted_at is null limit 5000`, [userId]),
    // Tasks are private: only this user's own, with a person and a due date, from the last year.
    query<{ title: string; person_id: string; first_name: string | null; display_name: string; days: number }>(
      `select t.title, t.person_id, p.first_name, p.display_name,
              floor(extract(epoch from (t.due_at - t.created_at)) / 86400)::int as days
         from tasks t join people p on p.id = t.person_id
        where t.user_id = $1 and t.due_at is not null and t.created_at > now() - interval '365 days'
        order by t.created_at desc limit 2000`, [userId]),
    query<{ title: string }>(
      `select title from tasks where user_id = $1 and person_id = $2 and not completed order by due_at nulls last limit 5`,
      [userId, person.id]),
  ]);
  const firstName = person.first_name || person.display_name.split(" ")[0];
  return {
    rows,
    names: nameWords(names.map((n) => n.name)),
    usual: usualFollowUps(
      past.map((t) => ({ title: t.title, personId: t.person_id, firstName: t.first_name ?? "", displayName: t.display_name, days: t.days })),
      firstName, open.map((t) => t.title)),
    openTasks: open.map((t) => t.title),
  };
}

