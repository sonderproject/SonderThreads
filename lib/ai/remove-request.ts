/**
 * "Erase Adam", "No, delete Adam. Thank you.", "remove the task call the landlord", "scratch that"
 * (Dec 6, 2026). Spoken corrections used to fall through to the planner, which had no way to delete
 * and made something else instead. Pure word rules, run before any AI, so it's instant and free.
 * Tested in scripts/remove-request.test.mts.
 */

export type RemoveWhat = "person" | "task" | "note" | "list" | "any" | "last";
export type RemoveRequest = { what: RemoveWhat; name: string };

const VERB = String.raw`(?:erase|delete|remove|get rid of|scratch|undo|trash|take out|take off)`;
const KIND: Record<string, RemoveWhat> = {
  person: "person", contact: "person", client: "person", customer: "person", "the person": "person",
  task: "task", reminder: "task", todo: "task", "to-do": "task", "to do": "task",
  note: "note",
  list: "list", group: "list",
};

/** Words around the request that aren't part of the name. */
function tidy(s: string): string {
  return s
    .replace(/[.!?]+(\s+(thank you|thanks|please|thank you very much)[.!?]*)?\s*$/i, "")
    .replace(/\s+(please|thank you|thanks|for me|right now|now)$/i, "")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
}

export function parseRemoveRequest(raw: string): RemoveRequest | null {
  let s = raw.trim().replace(/\s+/g, " ");
  // Leading corrections: "No,", "Oops", "Actually", "Wait", "Please", "Can you", "Hey".
  s = s.replace(/^(?:(?:no|nope|oops|actually|wait|sorry|hey|ok|okay|please|can you|could you|go ahead and|i want to|i need to)[,.!]?\s+)+/i, "");
  s = s.replace(/[.!?]+\s*(thank you|thanks)[.!?]*\s*$/i, "").replace(/\s+(thank you|thanks)[.!?]*$/i, "");
  if (new RegExp(String.raw`^${VERB}\s+(?:that|this|it|the last one|what you just (?:made|did|added))\b[.!?]*$`, "i").test(s) || /^(?:never ?mind|scratch that)[.!?]*$/i.test(s)) {
    return { what: "last", name: "" };
  }
  const m = s.match(new RegExp(String.raw`^${VERB}\s+(.+)$`, "i"));
  if (!m) return null;
  let rest = m[1].trim();
  // "remove Sam from the VIP list" is about a list's items, not deleting Sam: leave it to the planner.
  if (/\s(?:from|off)\s+(?:the|my)?\s*\S+.*\b(list|group)\b/i.test(rest) && !/\bfrom (?:my )?(?:people|contacts|clients|customers)\b/i.test(rest)) return null;
  rest = rest.replace(/\s+(?:from|off|out of)\s+(?:my\s+)?(?:people|contacts|clients|customers|tasks|to-?dos|reminders|notes|lists|surfdesk|the app)\b.*$/i, "");
  rest = rest.replace(/^(?:the|my|that|this)\s+/i, "");
  let what: RemoveWhat = "any";
  const k = rest.match(/^(person|contact|client|customer|task|reminder|to-do|todo|to do|note|list|group)\b\s*(?:called|named|about|for|with|:)?\s*/i);
  if (k) {
    what = KIND[k[1].toLowerCase()] ?? "any";
    rest = rest.slice(k[0].length);
  }
  rest = rest.replace(/^(?:called|named)\s+/i, "").replace(/\s+(?:person|contact|client|customer)$/i, "");
  const name = tidy(rest);
  if (!name || name.length > 120 || /^(that|this|it)$/i.test(name)) return name ? { what: "last", name: "" } : null;
  return { what, name };
}
