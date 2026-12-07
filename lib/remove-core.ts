import { query } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";
import type { RemoveRequest } from "@/lib/ai/remove-request";

/**
 * Finding what a spoken delete means ("erase Adam", "scratch that"; Dec 6, 2026). Reads only; the
 * delete itself goes through the normal delete actions (lib/actions/command.ts). Only the user's own
 * things, or their organization's shared clients. DB test: scripts/db-tests/remove-command.test.ts.
 */

export type RemovableKind = "person" | "task" | "note" | "list";
export type Removable = { what: RemovableKind; id: string; label: string; created_at: string; detail?: string | null };
export const KIND_WORD: Record<RemovableKind, string> = { person: "contact", task: "task", note: "note", list: "list" };

/** The user's own things that fit what was said. People: exact name or unique first name, never a loose guess. */
export async function findRemovable(userId: string, req: RemoveRequest): Promise<Removable[]> {
  const name = req.name.trim().toLowerCase();
  const like = `%${name.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const listName = name.replace(/\s+(list|group)$/i, "");
  const want = (w: RemovableKind) => req.what === "any" || req.what === w;
  const [people, tasks, notes, lists] = await Promise.all([
    want("person")
      ? query<Removable>(
          `select 'person' as what, id, display_name as label, created_at, coalesce(email, phone) as detail from people
           where ${mineOrOrg("$1")} and deleted_at is null and (lower(display_name) = $2 or lower(first_name) = $2)
           order by created_at desc limit 10`,
          [userId, name],
        )
      : [],
    want("task")
      ? query<Removable>(
          `select 'task' as what, id, title as label, created_at from tasks
           where user_id = $1 and deleted_at is null and not completed and (lower(title) = $2 or ($3::boolean and lower(title) like $4))
           order by (lower(title) = $2) desc, created_at desc limit 10`,
          [userId, name, req.what === "task", like],
        )
      : [],
    want("note")
      ? query<Removable>(
          `select 'note' as what, n.id, left(n.content, 60) as label, n.created_at from notes n left join people p on p.id = n.person_id
           where n.user_id = $1 and n.deleted_at is null and n.created_at > now() - interval '30 days'
             and (lower(p.display_name) = $2 or lower(p.first_name) = $2 or lower(n.content) like $3)
           order by n.created_at desc limit 10`,
          [userId, name, like],
        )
      : [],
    want("list")
      ? query<Removable>(
          `select 'list' as what, id, name as label, created_at from lists where user_id = $1 and deleted_at is null and lower(name) in ($2, $3) limit 5`,
          [userId, name, listName],
        )
      : [],
  ]);
  // "Erase Adam" with no kind said: a person or list by that name wins over notes that mention it.
  if (req.what === "any" && (people.length || lists.length || tasks.length)) return [...people, ...lists, ...tasks];
  return [...people, ...tasks, ...notes, ...lists];
}

/** The newest thing this user made in the last 15 minutes ("scratch that"), or null. */
export async function lastRemovable(userId: string): Promise<Removable | null> {
  const [last] = await query<Removable>(
    `select * from (
       select 'person' as what, id, display_name as label, created_at from people where user_id = $1 and deleted_at is null
       union all select 'task', id, title, created_at from tasks where user_id = $1 and deleted_at is null
       union all select 'note', id, left(content, 60), created_at from notes where user_id = $1 and deleted_at is null
       union all select 'list', id, name, created_at from lists where user_id = $1 and deleted_at is null
     ) x where created_at > now() - interval '15 minutes' order by created_at desc limit 1`,
    [userId],
  );
  return last ?? null;
}

export type NamedPerson = { id: string; display_name: string; email: string | null; phone: string | null; created_at: string };

/**
 * Everyone the user can see whose full name or first name is exactly what was said (Dec 6, 2026).
 * Used so "add Andrew" or "note on Andrew" never quietly picks one of two Andrews.
 */
export async function peopleNamed(userId: string, name: string): Promise<NamedPerson[]> {
  const n = name.trim().toLowerCase();
  if (!n) return [];
  return query<NamedPerson>(
    `select id, display_name, email, phone, created_at from people
     where ${mineOrOrg("$1")} and deleted_at is null and (lower(display_name) = $2 or lower(first_name) = $2)
     order by last_activity_at desc nulls last limit 6`,
    [userId, n],
  );
}

/** "Andrew Smith · andrew@x.com" or "Andrew · added Dec 6": enough to tell two Andrews apart on a button. */
export function personChoiceLabel(p: Pick<NamedPerson, "display_name" | "email" | "phone" | "created_at">): string {
  const added = new Date(p.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${p.display_name} · ${p.email || p.phone || `added ${added}`}`;
}

/** Older than this, a spoken delete asks first (Dec 7, 2026). */
export const FRESH_MS = 60 * 60 * 1000;

/**
 * Whether a spoken delete may go ahead without a tap: only a clear, low-stakes match. Something just
 * made (last hour, usually a mistake being corrected), or an open task named exactly. Older people,
 * notes and lists always ask (and a note matched by its text unless "note" was said), so "delete Maria" never quietly removes a client with history.
 */
export function deletesWithoutAsking(
  r: Pick<Removable, "what" | "label" | "created_at">,
  req: Pick<RemoveRequest, "what" | "name">,
  now = Date.now(),
): boolean {
  const said = req.name;
  // A note found only because its text mentions the word ("delete milk") always asks, unless "note" was said.
  if (r.what === "note" && req.what !== "note") return false;
  if (now - Date.parse(r.created_at) < FRESH_MS) return true;
  return r.what === "task" && r.label.trim().toLowerCase() === said.trim().toLowerCase();
}

/** What else goes with it, for the "are you sure" line: "14 visits and 6 notes", "12 items", or "". */
export async function removalStakes(r: Pick<Removable, "what" | "id">): Promise<string> {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (r.what === "person") {
    const [c] = await query<{ visits: number; notes: number }>(
      `select (select count(*) from check_ins where person_id = $1)::int as visits,
              (select count(*) from notes where person_id = $1 and deleted_at is null)::int as notes`,
      [r.id],
    );
    const parts = [c.visits ? plural(c.visits, "visit") : "", c.notes ? plural(c.notes, "note") : ""].filter(Boolean);
    return parts.join(" and ");
  }
  if (r.what === "list") {
    const [c] = await query<{ n: number }>(`select count(*)::int as n from list_items where list_id = $1`, [r.id]);
    return c.n ? plural(c.n, "item") : "";
  }
  return "";
}
