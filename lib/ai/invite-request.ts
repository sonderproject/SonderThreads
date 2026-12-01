import { extractDate } from "./date.ts";

/**
 * Spoken or typed calendar invitations (Dec 1, 2026): "send a calendar invite to sjohnson tomorrow at 9",
 * "send Sam an invite for Friday at 3 about the budget", "invite Sam and Maria to Planning Monday at 10".
 * Plain module (tested in scripts/invite-request.test.mts). Names are matched against the user's own
 * teammates and contacts with email; when a name fits more than one person, or nobody, it says so
 * and never guesses (lib/actions/command.ts asks which one, with a button per person).
 */

export type InviteRequest = { names: string[]; title: string; date: string | null };

/** A name already resolved by tapping a choice: "[[internal_user:<uuid>]]". */
export const PICKED = /^\[\[(internal_user|external_person):([0-9a-f-]{36})\]\]$/i;

const SEND_TO = /^(?:please\s+|can you\s+|could you\s+)?(?:send|create|make|set up)\s+(?:a\s+|an\s+)?(?:calendar\s+|meeting\s+)?invit(?:e|ation)s?\s+(?:to|for)\s+(.+)$/i;
const SEND_NAME = /^(?:please\s+|can you\s+|could you\s+)?send\s+(.+?)\s+(?:a\s+|an\s+)(?:calendar\s+|meeting\s+)?invit(?:e|ation)\b\s*(.*)$/i;
const INVITE_TO = /^(?:please\s+)?invite\s+(.+?)\s+to\s+(.+)$/i;

/** Topic clauses that name the event: "about the budget", "for the planning meeting", "to discuss…". */
const TOPIC = /\s+(?:about|regarding|re:?|to discuss|to talk about|called|titled|for (?=(?:the|a|an|our|my)\s))\s*(.+)$/i;

function splitNames(text: string): string[] {
  return text
    .split(/\s*(?:,|\band\b|&)\s*/i)
    .map((n) => n.trim().replace(/^(?:to|with)\s+/i, "").replace(/[.!?]+$/, ""))
    .filter((n) => n && n.length <= 80);
}

function cleanTitle(text: string): string {
  return text.trim().replace(/^["“]|["”]$/g, "").replace(/[.!?]+$/, "").replace(/^\w/, (c) => c.toUpperCase()).slice(0, 160);
}

export function parseInviteRequest(input: string, now: Date, tzOffset: number): InviteRequest | null {
  const text = input.trim().replace(/[.!]+$/, "");
  const tz = Math.max(-840, Math.min(840, Number(tzOffset) || 0));

  // "Invite Sam and Maria to Planning Monday at 10": the words after "to" are the title and the time.
  const invite = text.match(INVITE_TO);
  if (invite && !/^(?:a|an)\s/i.test(invite[1])) {
    const { date, remaining } = extractDate(invite[2], now, tz);
    return { names: splitNames(invite[1]), title: cleanTitle(remaining) || "Meeting", date };
  }

  // "Send a calendar invite to sjohnson for tomorrow at 9 about the budget".
  let names: string;
  let rest: string;
  const sendTo = text.match(SEND_TO);
  const sendName = sendTo ? null : text.match(SEND_NAME);
  if (sendTo) {
    const { date, remaining } = extractDate(sendTo[1], now, tz);
    const topic = remaining.match(TOPIC);
    names = (topic ? remaining.slice(0, topic.index) : remaining).replace(/\s+(?:for|at|on)\s*$/i, "");
    return { names: splitNames(names), title: cleanTitle(topic?.[1] ?? "") || "Meeting", date };
  }
  if (sendName) {
    names = sendName[1];
    rest = sendName[2];
    const { date, remaining } = extractDate(rest, now, tz);
    const topic = remaining.match(TOPIC) ?? ` ${remaining}`.match(TOPIC);
    return { names: splitNames(names), title: cleanTitle(topic?.[1] ?? "") || "Meeting", date };
  }
  return null;
}

export type InviteCandidate = { id: string; type: "internal_user" | "external_person"; name: string; email: string | null };
export type NameMatch =
  | { kind: "one"; candidate: InviteCandidate }
  | { kind: "several"; options: InviteCandidate[] }
  | { kind: "none" };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9@. ]/g, "").replace(/\s+/g, " ").trim();

/**
 * Who a spoken name means, scored: the exact full name or email (or its name part, "sjohnson") is
 * certain; initial + last name ("s johnson", "sjohnson"), a unique first name or a unique last name
 * is likely. Only the single best is ever chosen, and only when nobody else scores the same.
 */
export function matchName(spoken: string, candidates: InviteCandidate[]): NameMatch {
  const picked = spoken.match(PICKED);
  if (picked) {
    const c = candidates.find((x) => x.type === picked[1] && x.id === picked[2]);
    return c ? { kind: "one", candidate: c } : { kind: "none" };
  }
  const want = norm(spoken.replace(/^@/, ""));
  if (!want) return { kind: "none" };
  const compact = want.replace(/[ .]/g, "");
  const scored = candidates.map((c) => {
    const name = norm(c.name);
    const parts = name.split(" ").filter(Boolean);
    const first = parts[0] ?? "";
    const last = parts.length > 1 ? parts[parts.length - 1] : "";
    const email = norm(c.email ?? "");
    const local = email.split("@")[0]?.replace(/[._-]/g, "") ?? "";
    let score = 0;
    if (want === name || (email && want === email)) score = 4;
    else if (local && !want.includes(" ") && compact === local) score = 4; // "sjohnson" said as one word

    else if (last && (compact === first[0] + last || want === `${first[0]} ${last}` || want === `${first[0]}. ${last}`)) score = 3;
    else if (want === first || want === last) score = 2;
    else if (want.length >= 3 && (name.startsWith(want) || (last && last.startsWith(want) && want.length >= 4))) score = 1;
    return { c, score };
  });
  const best = Math.max(0, ...scored.map((s) => s.score));
  if (best === 0) return { kind: "none" };
  const top = scored.filter((s) => s.score === best).map((s) => s.c);
  // A weak guess (a partial word) is never acted on alone: it's offered as a choice.
  if (top.length === 1 && best >= 2) return { kind: "one", candidate: top[0] };
  return { kind: "several", options: top.slice(0, 6) };
}
