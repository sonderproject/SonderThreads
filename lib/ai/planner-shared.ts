/**
 * "Say anything" (Nov 30, 2026): one AI call turns a sentence into a short list of actions from a
 * fixed menu; coercePlan() checks every field before anything runs (lib/actions/command.ts runs
 * them). Nothing here can delete, email, invite, or reach outside the user's own account: the only
 * action types are the ones below, people are matched only against the user's own People, and a
 * command does at most MAX_PLAN_ACTIONS things. Plain module (no server imports) so it's tested
 * directly in scripts/planner.test.mts.
 */
import type { KnownPerson, KnownList } from "./providers/types.ts";

export const MAX_PLAN_ACTIONS = 6;

export type PersonRef = { id: string | null; name: string };

export type PlanAction =
  | { type: "note"; person: PersonRef | null; text: string }
  | { type: "task"; title: string; person: PersonRef | null; due: string | null; repeat: "daily" | "weekly" | "monthly" | null }
  | { type: "event"; title: string; start: string; end: string; person: PersonRef | null }
  | { type: "visit"; person: PersonRef; when: string | null; service: string | null; amountCents: number | null }
  | { type: "add_person"; name: string; email: string | null; phone: string | null; about: string | null }
  | { type: "remove"; what: "person" | "task" | "note" | "list" | "any"; name: string }
  | { type: "status"; person: PersonRef; field: "current_status" | "next_action"; text: string }
  | { type: "list_add"; list: string; items: string[] }
  | { type: "list_create"; list: string; isGroup: boolean }
  | { type: "search"; query: string };

export type PlanContext = {
  now: Date;
  /** getTimezoneOffset() of the user, in minutes. */
  tzOffset: number;
  people: KnownPerson[];
  lists: KnownList[];
  services: string[];
};

const ACTION_DOC = `Action types (use only these):
- {"type":"note","person":string|null,"text":string}  Something to remember. With "person" it goes on that person's profile. Keep the user's own words.
- {"type":"task","title":string,"person":string|null,"due":"YYYY-MM-DDTHH:mm"|null,"repeat":"daily"|"weekly"|"monthly"|null}  A to-do or reminder. Short imperative title ("Send Ana the contract").
- {"type":"event","title":string,"start":"YYYY-MM-DDTHH:mm","end":"YYYY-MM-DDTHH:mm"|null,"person":string|null}  Something at a set time on the calendar: meeting, call, appointment, lunch, class. Only when a day/time is said. Title like "Meeting with Thomas Reed".
- {"type":"visit","person":string,"when":"YYYY-MM-DDTHH:mm"|null,"service":string|null,"amount":number|null}  A meeting, visit, session or service that already HAPPENED or is happening now with a person (met with, saw, talked to, had a call with, did a haircut for; also "check in Maria", "check Maria in", "log a visit/check-in with Maria", "Maria is here / came in / just arrived" = a visit now, when null; never a note or calendar event for these). "service" only if it matches a known service. amount in dollars.
- {"type":"add_person","name":string,"email":string|null,"phone":string|null,"about":string|null}  A new contact the user wants added. "about" = who they are, in the user's words: role or relationship (potential business partner, new client, supplier), their business or company name, where you met, anything else said about them. Never drop these details.
- {"type":"remove","what":"person"|"task"|"note"|"list"|"any","name":string}  The user wants something deleted ("erase/delete/remove/get rid of Adam"). Never create anything for a delete request.
- {"type":"status","person":string,"field":"current_status"|"next_action","text":string}  The person's current situation changed ("Ana started her new job") or their next step was named.
- {"type":"list_add","list":string,"items":[string]}  Add people or items to a list or group.
- {"type":"list_create","list":string,"isGroup":boolean}  A new list (isGroup true for a group of people).
- {"type":"search","query":string}  The user is asking to find/look up something, not to save it.`;

const RULES = `Rules:
- Return {"actions":[...]} with 1 to ${MAX_PLAN_ACTIONS} actions, in the order they should happen. One sentence can need several actions.
- A meeting/call that happened with a person → a "visit" for that person AND a "note" on them with what was said (the user's words). If they mention something to do next, or the person wants/needs/asked for something, also add a follow-up "task" for that person (due tomorrow at 09:00 unless a day is said).
- Scheduling something in the future at a time → "event" (not a task). A reminder or to-do → "task".
- Use a person's full name exactly as in Known people when it clearly refers to them (first name is enough if only one person has it). A person not in the list: use the name as said.
- Times are the user's local wall-clock time. "tonight" = 19:00, "morning" = 09:00, "afternoon" = 14:00, "evening" = 18:00, "noon" = 12:00. A bare hour 1–7 with no am/pm means pm.
- One person per name the user said. "Add", "at", "with" are never part of a name. If a voice transcript seems to repeat one name in two spellings ("Adam… Andrew"), it is ONE person: use the clearer, fuller name once.
- Only make a list when the user asks for one ("Known people" and "Known lists" below are context, never list names).
- Put details about a new contact in "about" (and a business name stays there, never as a separate person).
- Never invent people, dates or amounts that weren't said. If the input is just a thought, return one "note".`;

function localNow(ctx: PlanContext): string {
  const wall = new Date(ctx.now.getTime() - ctx.tzOffset * 60_000);
  const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][wall.getUTCDay()];
  return `${day} ${wall.toISOString().slice(0, 16)}`;
}

export function buildPlanPrompt(input: string, ctx: PlanContext): { system: string; user: string } {
  const people = ctx.people.slice(0, 400).map((p) => p.displayName).join(", ") || "(none yet)";
  const lists = ctx.lists.slice(0, 100).map((l) => `${l.name}${l.isGroup ? " (group)" : ""}`).join(", ") || "(none yet)";
  const services = ctx.services.slice(0, 100).join(", ") || "(none)";
  const system = `You turn what a busy professional says or types into actions in their organizer app (tasks, notes, calendar, contacts, visits, lists).
${ACTION_DOC}
${RULES}
Now (user's local time): ${localNow(ctx)}
Known people: ${people}
Known lists: ${lists}
Known services: ${services}
Respond with ONLY the JSON object.`;
  return { system, user: input.slice(0, 2000) };
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);

/** "2026-12-01T17:00" in the user's local time → a UTC ISO timestamp (null if missing or nonsense). */
export function wallToIso(v: unknown, tzOffset: number): string | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4] ?? "09", m[5] ?? "00"].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || y < 2000 || y > 2200) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi) + tzOffset * 60_000;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** A person as said → one of the user's own People when it clearly matches, else the name as said. */
export function resolvePerson(v: unknown, people: KnownPerson[]): PersonRef | null {
  const name = str(v, 120);
  if (!name) return null;
  const n = name.toLowerCase();
  const exact = people.filter((p) => p.displayName.toLowerCase() === n);
  if (exact.length === 1) return { id: exact[0].id, name: exact[0].displayName };
  const first = people.filter((p) => p.firstName.toLowerCase() === n);
  if (exact.length === 0 && first.length === 1) return { id: first[0].id, name: first[0].displayName };
  // Unknown, or more than one person fits: keep the name as said (never guess between two people).
  return { id: null, name };
}

/** Checks the AI's answer field by field; anything malformed is dropped, never guessed. */
export function coercePlan(raw: unknown, ctx: PlanContext): PlanAction[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { actions?: unknown }).actions) ? (raw as { actions: unknown[] }).actions : [];
  const out: PlanAction[] = [];
  for (const item of list) {
    if (out.length >= MAX_PLAN_ACTIONS) break;
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const person = resolvePerson(a.person, ctx.people);
    switch (a.type) {
      case "note": {
        const text = str(a.text, 5000);
        if (text) out.push({ type: "note", person, text });
        break;
      }
      case "task": {
        const title = str(a.title, 200);
        const repeat = a.repeat === "daily" || a.repeat === "weekly" || a.repeat === "monthly" ? a.repeat : null;
        if (title) out.push({ type: "task", title, person, due: wallToIso(a.due, ctx.tzOffset), repeat });
        break;
      }
      case "event": {
        const title = str(a.title, 160);
        const start = wallToIso(a.start, ctx.tzOffset);
        if (!title || !start) break;
        let end = wallToIso(a.end, ctx.tzOffset);
        const span = end ? new Date(end).getTime() - new Date(start).getTime() : 0;
        if (!end || span <= 0 || span > 24 * 3_600_000) end = new Date(new Date(start).getTime() + 3_600_000).toISOString();
        out.push({ type: "event", title, start, end, person });
        break;
      }
      case "visit": {
        if (!person) break;
        const service = str(a.service, 120);
        const known = service ? ctx.services.find((s) => s.toLowerCase() === service.toLowerCase()) ?? null : null;
        const amount = typeof a.amount === "number" && Number.isFinite(a.amount) && a.amount >= 0 && a.amount < 1_000_000 ? Math.round(a.amount * 100) : null;
        const when = wallToIso(a.when, ctx.tzOffset);
        // A visit can't be in the future (that's an event).
        const past = when && new Date(when).getTime() <= ctx.now.getTime() + 60_000 ? when : null;
        out.push({ type: "visit", person, when: past, service: known, amountCents: amount });
        break;
      }
      case "add_person": {
        const name = str(a.name, 120);
        if (!name) break;
        const email = str(a.email, 320);
        const phone = str(a.phone, 50);
        out.push({
          type: "add_person",
          name,
          email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
          phone: phone && /\d{3}/.test(phone) ? phone : null,
          about: str(a.about, 500),
        });
        break;
      }
      case "status": {
        const text = str(a.text, 300);
        const field = a.field === "next_action" ? "next_action" : "current_status";
        if (person && text) out.push({ type: "status", person, field, text });
        break;
      }
      case "list_add": {
        const listName = str(a.list, 120);
        const items = Array.isArray(a.items) ? (a.items.map((i) => str(i, 200)).filter(Boolean) as string[]).slice(0, 50) : [];
        if (listName && items.length) out.push({ type: "list_add", list: listName, items });
        break;
      }
      case "list_create": {
        const listName = str(a.list, 120);
        if (listName) out.push({ type: "list_create", list: listName, isGroup: Boolean(a.isGroup) });
        break;
      }
      case "remove": {
        const name = str(a.name, 120);
        const what = ["person", "task", "note", "list"].includes(String(a.what)) ? (a.what as "person" | "task" | "note" | "list") : "any";
        if (name) out.push({ type: "remove", what, name });
        break;
      }
      case "search": {
        const q = str(a.query, 200);
        if (q) out.push({ type: "search", query: q });
        break;
      }
    }
  }
  return out;
}
