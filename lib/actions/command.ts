"use server";

import { readOnlyReason } from "@/lib/billing";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { listOutcomes } from "@/lib/outcomes";
import { matchOutcome } from "@/lib/outcome-match";
import { takeQuota } from "@/lib/usage";
import { query } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { parseCommand, type ParserContext } from "@/lib/ai/command-parser";
import { fallbackProvider } from "@/lib/ai/providers/fallback";
import { splitCommands } from "@/lib/ai/split";
import { createPersonRecord, deletePersonRecord, getPerson, findPersonByName, findOrCreatePersonByName, restorePersonRecord, updatePerson } from "./people";
import { createNote, deleteNote, restoreNote } from "./notes";
import { createTask, deleteTask, restoreTask } from "./tasks";
import { createList, deleteList, restoreList, findOrCreateListByName, addNamesToList } from "./lists";
import { searchAll, type SearchResults } from "./search";
import { createCheckIn, deleteCheckIn } from "./check-ins";
import { listPeople } from "./people";
import { listServices, type Service } from "@/lib/services";
import { matchServiceCommand, type ServiceMatch } from "@/lib/service-command";
import { calendarInviteCandidates, cancelCalendarInvite, inviteeDirectory, saveCalendarInvite } from "@/lib/calendar-invites";
import { isUuid } from "@/lib/ids";
import { mineOrOrg } from "@/lib/db/scope";
import { parseRemoveRequest, type RemoveRequest } from "@/lib/ai/remove-request";
import { KIND_WORD, findRemovable, lastRemovable, deletesWithoutAsking, removalStakes, peopleNamed, personChoiceLabel, type Removable, type RemovableKind } from "@/lib/remove-core";
import { deliverCalendarInvite } from "@/lib/calendar-invite-email";
import { matchName, parseInviteRequest, type InviteRequest } from "@/lib/ai/invite-request";
import { detectCheckIn, detectEvent, detectRecap } from "@/lib/ai/meeting-intents";
import { getTerms } from "@/lib/terms-server";
import { planWithAi } from "@/lib/ai/planner";
import type { PlanAction, PersonRef } from "@/lib/ai/planner-shared";
import { extractDate } from "@/lib/ai/date";
import { getTimeZone } from "@/lib/timezone";
import { dayKey } from "@/lib/tz";
import { formatMoney } from "@/lib/money";

/** "Ana - haircut" / "Marcus bought catering $200": a service to log, if the sentence is one. */
async function serviceCommand(
  input: string,
): Promise<{ match: ServiceMatch; service: Service; personName: string } | null> {
  const services = await listServices();
  if (!services.length) return null;
  const people = await listPeople();
  const match = matchServiceCommand(
    input,
    people.map((p) => ({ id: p.id, displayName: p.display_name, firstName: p.first_name })),
    services,
  );
  if (!match) return null;
  return {
    match,
    service: services.find((s) => s.id === match.serviceId)!,
    personName: people.find((p) => p.id === match.personId)!.display_name,
  };
}

/** Something a command made, so one tap on the voice screen can take it back (undoCommand). */
export type UndoItem =
  | { type: "note" | "task" | "visit" | "person" | "list"; id: string }
  | { type: "event"; id: string; sequence: number }
  /** Undo of a spoken delete ("erase Adam"): brings the item back from the trash. */
  | { type: "restore"; what: RemovableKind; id: string };

export type CommandResult =
  | {
      kind: "confirmation";
      message: string;
      undo?: UndoItem[];
      href?: string;
      listName?: string;
      /** The note mentioned one of the account's outcomes: offer to record it (one tap). */
      outcome?: { personId: string; outcomeId: string; name: string };
    }
  | { kind: "batch"; results: CommandResult[] }
  | { kind: "search_results"; query: string; results: SearchResults }
  /** Not sure who was meant: one button per person; tapping runs the same words again with that choice. */
  | { kind: "choose"; message: string; input: string; options: { label: string; picks: Record<string, string> }[] }
  | { kind: "error"; message: string };

function formatDateShort(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

async function loadParserContext(tzOffset: number): Promise<ParserContext> {
  const userId = await requireUserId();
  const [people, lists] = await Promise.all([
    query<{ id: string; display_name: string; first_name: string; last_name: string | null }>(
      `select id, display_name, first_name, last_name from people where user_id = $1 and deleted_at is null`,
      [userId],
    ),
    query<{ id: string; name: string; is_group: boolean }>(
      `select id, name, is_group from lists where user_id = $1 and deleted_at is null`,
      [userId],
    ),
  ]);

  return {
    now: new Date(),
    tzOffset: Number.isFinite(tzOffset) ? Math.max(-840, Math.min(840, tzOffset)) : 0,
    people: people.map((c) => ({
      id: c.id,
      displayName: c.display_name,
      firstName: c.first_name,
      lastName: c.last_name,
    })),
    lists: lists.map((l) => ({ id: l.id, name: l.name, isGroup: l.is_group })),
  };
}

function calendarInviteCommand(input: string, tzOffset: number) {
  const match = input.match(/^invite\s+(.+?)\s+to\s+(.+)$/i);
  if (!match) return null;
  const names = match[1].split(",").map((text) => text.trim()).filter(Boolean);
  const { date, remaining } = extractDate(match[2], new Date(), Math.max(-840, Math.min(840, Number(tzOffset) || 0)));
  const title = remaining.trim().replace(/^["“]|["”]$/g, "").slice(0, 160);
  return { names, title: title || "New invitation", date };
}

async function openInviteDraft(input: ReturnType<typeof calendarInviteCommand>): Promise<CommandResult> {
  if (!input) return { kind: "error", message: "Try: Invite @Ana, Jordan to Project planning tomorrow at 3 pm." };
  const userId = await requireUserId();
  const [candidates, zone] = await Promise.all([calendarInviteCandidates(userId), getTimeZone()]);
  if (!input.names.length || input.names.length > 20) return { kind: "error", message: "Choose up to 20 attendees separated by commas." };
  const ids: string[] = [];
  for (const name of input.names) {
    const type = name.startsWith("@") ? "internal_user" : "external_person";
    const needle = name.replace(/^[@#]/, "").trim().toLowerCase();
    const matching = candidates.filter((candidate) => candidate.type === type && candidate.name.toLowerCase() === needle);
    const matches = matching.length ? matching : candidates.filter((candidate) =>
      candidate.type === type && candidate.name.split(" ")[0].toLowerCase() === needle);
    if (matches.length !== 1) return { kind: "error", message: `Couldn't choose ${name}. Use an exact name or pick them in Calendar.` };
    ids.push(matches[0].id);
  }
  const params = new URLSearchParams({ compose: "invite", title: input.title, attendees: [...new Set(ids)].join(",") });
  if (input.date) {
    params.set("at", input.date);
    params.set("date", dayKey(input.date, zone));
  }
  return { kind: "confirmation", message: "Review and send your calendar invitation.", href: `/calendar?${params}` };
}

export type CommandPreview = {
  /** What will happen, e.g. "task", "note on", "new group". */
  action: string;
  /** Short facts to show after the action: the title, person, list, repeat. */
  details: string[];
  /** ISO due date; formatted in the browser so it's in the user's time zone. */
  dueDate: string | null;
};

/**
 * A best-guess preview of what executeCommand() would do, shown live under
 * the command bar as you type. Always uses the built-in parser (instant, no
 * AI cost), so with an AI provider configured the real result can differ
 * slightly on ambiguous input.
 */
export async function previewCommand(input: string, tzOffset = 0): Promise<CommandPreview[] | null> {
  const trimmed = input.trim();
  if (trimmed.length < 3) return null;
  if (/^invite\b/i.test(trimmed)) {
    const invitation = calendarInviteCommand(trimmed, tzOffset);
    return invitation ? [{ action: "calendar invitation", details: [invitation.title, ...invitation.names], dueDate: invitation.date }] : null;
  }

  const context = await loadParserContext(tzOffset);
  const segments = splitCommands(trimmed);
  const previews = await Promise.all(segments.map((segment) => previewOne(segment, context)));
  return previews.length ? previews : null;
}

async function previewOne(input: string, context: ParserContext): Promise<CommandPreview> {
  const event = detectEvent(input, context.people, context.now, context.tzOffset);
  if (event) return { action: "calendar event", details: [event.title], dueDate: event.startsAt };
  const recap = detectRecap(input, context.people, context.now, context.tzOffset);
  if (recap) {
    const who = context.people.find((p) => p.id === recap.personId)?.displayName ?? recap.name ?? "";
    return { action: "note, meeting & follow-up", details: [who, `"${recap.taskTitle.slice(0, 40)}"`], dueDate: recap.taskDueAt };
  }
  const svc = await serviceCommand(input);
  if (svc) {
    const amount = svc.match.amountCents ?? svc.service.priceCents;
    return {
      action: "log service",
      details: [svc.service.name, svc.personName, amount !== null ? formatMoney(amount) : null, svc.match.daysAgo ? "yesterday" : null].filter(
        Boolean,
      ) as string[],
      dueDate: null,
    };
  }
  const p = await fallbackProvider.parse(input, context);
  const quote = (s: string | null) => (s ? `"${s.length > 40 ? `${s.slice(0, 39)}…` : s}"` : null);
  const listKnown = p.listName ? context.lists.some((l) => l.name.toLowerCase() === p.listName!.toLowerCase()) : false;
  const compact = (xs: (string | null | false | undefined)[]) => xs.filter(Boolean) as string[];

  switch (p.intent) {
    case "create_person":
      return { action: p.names.length > 1 ? "new people" : "new person", details: p.names, dueDate: null };
    case "add_person_note":
      return { action: "note on", details: compact([p.names[0], p.category && `#${p.category}`]), dueDate: null };
    case "create_task":
      return {
        action: p.dueDate ? "reminder" : "task",
        details: compact([quote(p.content), p.names[0], p.recurrence && `↻ ${p.recurrence}`]),
        dueDate: p.dueDate,
      };
    case "create_list":
      return { action: p.isGroup ? "new group" : "new list", details: compact([p.listName]), dueDate: null };
    case "add_to_list":
      return {
        action: `add to ${p.listName}`,
        details: compact([p.names.join(", "), !listKnown && (p.isGroup ? "new group" : "new list")]),
        dueDate: null,
      };
    case "update_person_status":
      return {
        action: `update ${p.statusField === "next_action" ? "next action" : "status"}`,
        details: compact([p.names[0], quote(p.content)]),
        dueDate: null,
      };
    case "search":
      return { action: "search", details: compact([quote(p.content)]), dueDate: null };
    default:
      return { action: "note", details: compact([p.category && `#${p.category}`]), dueDate: null };
  }
}

/**
 * Runs a command from the command bar. Input with several lines or
 * sentences ("Call Marcus Friday. Buy printer ink.") runs as one command
 * per piece and returns a batch result.
 */
/**
 * A spoken or typed calendar invitation (lib/ai/invite-request.ts). Every name must point to exactly one
 * teammate or contact with email (or be an email address). If one fits several people it asks which,
 * with a button each; if nobody fits, or there's no time, it says what's missing. It never guesses.
 * Clear requests are sent right away: teammates get an in-app invitation, contacts the usual email.
 */
async function sendInviteRequest(req: InviteRequest, input: string, tzOffset: number, picks: Record<string, string>): Promise<CommandResult> {
  try {
    const userId = await requireUserId();
    if (!req.names.length) return { kind: "error", message: "Who should get it? Say a name, like: send an invite to Sam tomorrow at 9." };
    if (req.names.length > 20) return { kind: "error", message: "That's more than 20 people. Send it from Calendar instead." };
    const directory = await inviteeDirectory(userId);
    const internalIds: string[] = [];
    const personIds: string[] = [];
    const guestEmails: string[] = [];
    const names: string[] = [];
    for (const spoken of req.names) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(spoken)) {
        guestEmails.push(spoken.toLowerCase());
        names.push(spoken.toLowerCase());
        continue;
      }
      const chosen = picks[spoken.toLowerCase()];
      const pickedOne = chosen ? directory.find((d) => `${d.type}:${d.id}` === chosen) : null;
      const found = pickedOne ? { kind: "one" as const, candidate: pickedOne } : matchName(spoken, directory);
      if (found.kind === "none") {
        return { kind: "error", message: `I couldn't find "${spoken}" among your teammates or contacts with an email. Say their full name or their email address.` };
      }
      if (found.kind === "several") {
        return {
          kind: "choose",
          message: `Which "${spoken}" did you mean?`,
          input,
          options: found.options.map((o) => ({
            label: `${o.name}${o.type === "internal_user" ? " (teammate)" : ""}`,
            picks: { ...picks, [spoken.toLowerCase()]: `${o.type}:${o.id}` },
          })),
        };
      }
      (found.candidate.type === "internal_user" ? internalIds : personIds).push(found.candidate.id);
      names.push(found.candidate.name);
    }
    const zone = await getTimeZone();
    if (!req.date) {
      // No time said: open the invitation with everyone filled in, ready to pick a time and send.
      const params = new URLSearchParams({ compose: "invite", title: req.title, attendees: [...internalIds, ...personIds].join(",") });
      return { kind: "confirmation", message: `When should it be? Pick a time and send the invitation to ${names.join(", ")}.`, href: `/calendar?${params}` };
    }
    if (new Date(req.date).getTime() < Date.now() - 5 * 60_000) {
      return { kind: "error", message: "That time has already passed. Say a time that's still ahead." };
    }
    const delivery = await saveCalendarInvite(userId, {
      title: req.title, description: null, location: null,
      startsAt: req.date, endsAt: new Date(new Date(req.date).getTime() + 3_600_000).toISOString(),
      timezone: zone, openEnded: true,
      internalIds: [...new Set(internalIds)], personIds: [...new Set(personIds)], guestEmails,
    });
    after(() => deliverCalendarInvite(delivery));
    const undo: UndoItem[] = [{ type: "event", id: delivery.event.id, sequence: delivery.event.sequence }];
    const when = new Date(req.date).toLocaleString("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return { kind: "confirmation", message: `✓ Invitation sent to ${names.join(", ")}: ${req.title}, ${when}`, href: `/calendar/invites/${delivery.event.id}`, undo };
  } catch (err) {
    unstable_rethrow(err);
    return { kind: "error", message: err instanceof Error ? err.message : "Couldn't send that invitation." };
  }
}

export async function executeCommand(input: string, tzOffset = 0, picks: Record<string, string> = {}): Promise<CommandResult> {
  const trimmed = input.trim();
  if (!trimmed) {
    return { kind: "error", message: "Type something first." };
  }
  // View-only accounts (trial or plan ended): nothing is made, and nothing is sent to an AI provider.
  const readOnly = await readOnlyReason();
  if (readOnly) return { kind: "error", message: readOnly };

  // "Erase Adam", "No, delete Adam. Thank you.", "scratch that": deleted at once (one tap brings it back).
  // A button from an earlier "which one?" carries the exact item in picks.remove.
  if (picks.remove) return removeOne(picks.remove);
  const removeRequest = parseRemoveRequest(trimmed);
  if (removeRequest) return runRemove(removeRequest);

  // "Send a calendar invite to sjohnson tomorrow at 9": sent when everyone is clear, asked when not.
  const inviteRequest = parseInviteRequest(trimmed, new Date(), tzOffset);
  if (inviteRequest) return sendInviteRequest(inviteRequest, trimmed, tzOffset, picks);

  if (/^invite\b/i.test(trimmed)) return openInviteDraft(calendarInviteCommand(trimmed, tzOffset));
  const segments = splitCommands(trimmed);

  // Say anything: with AI on, the whole sentence becomes a short list of checked actions
  // (lib/ai/planner-shared.ts). "Ana - haircut" style service logging stays instant and free.
  const usesAi = process.env.AI_PROVIDER === "openai" || process.env.AI_PROVIDER === "anthropic";
  let aiTried = false;
  if (usesAi && !(segments.length <= 1 && (await serviceCommand(trimmed)))) {
    aiTried = true;
    if (await takeQuota(await requireUserId(), "ai.command")) {
      const [context, services] = await Promise.all([loadParserContext(tzOffset), listServices().catch(() => [])]);
      const plan = await planWithAi(trimmed, { ...context, services: services.map((s) => s.name) });
      if (plan) return runPlan(plan, tzOffset, services, trimmed, picks);
    }
  }

  // Built-in rules: AI off, over the usage cap, or the AI call failed.
  if (segments.length <= 1) return executeOne(segments[0] ?? trimmed, tzOffset, aiTried);
  const results: CommandResult[] = [];
  for (const segment of segments) results.push(await executeOne(segment, tzOffset, aiTried));
  return { kind: "batch", results };
}

async function executeOne(trimmed: string, tzOffset: number, skipAi = false): Promise<CommandResult> {
  const svc = await serviceCommand(trimmed);
  if (svc) {
    const at = svc.match.daysAgo ? new Date(Date.now() - svc.match.daysAgo * 86_400_000).toISOString() : null;
    const visit = await createCheckIn({ personId: svc.match.personId, serviceId: svc.service.id, amountCents: svc.match.amountCents, checkedInAt: at });
    const amount = svc.match.amountCents ?? svc.service.priceCents;
    return {
      kind: "confirmation",
      message: `✓ Logged ${svc.service.name} for ${svc.personName}${amount !== null ? ` (${formatMoney(amount)})` : ""}`,
      href: `/people/${svc.match.personId}`,
      undo: [{ type: "visit", id: visit.id }],
    };
  }
  const context = await loadParserContext(tzOffset);
  const special = await runMeetingIntent(trimmed, context, tzOffset);
  if (special) return special;
  // AI costs per call: within the user's cap it reads the sentence; past it, the free built-in parser does.
  const usesAi = !skipAi && (process.env.AI_PROVIDER === "openai" || process.env.AI_PROVIDER === "anthropic");
  const parsed =
    !usesAi || !(await takeQuota(await requireUserId(), "ai.command"))
      ? await fallbackProvider.parse(trimmed, context)
      : await parseCommand(trimmed, context);

  try {
    switch (parsed.intent) {
      case "create_person": {
        const names = parsed.names.length > 0 ? parsed.names : [trimmed];
        const created: string[] = [];
        const undo: UndoItem[] = [];
        for (const name of names) {
          const { person, created: wasCreated } = await findOrCreatePersonByName(name);
          if (wasCreated) {
            created.push(person.display_name);
            undo.push({ type: "person", id: person.id });
          }
        }
        if (created.length === 0) {
          return { kind: "confirmation", message: "Already have that person on file." };
        }
        return { kind: "confirmation", message: `✓ Added ${created.join(", ")}`, undo };
      }

      case "add_person_note": {
        let personId = parsed.personId;
        const undo: UndoItem[] = [];
        if (!personId && parsed.names[0]) {
          const { person, created } = await findOrCreatePersonByName(parsed.names[0]);
          personId = person.id;
          if (created) undo.push({ type: "person", id: person.id });
        }
        if (!personId) {
          const note = await createNote({ content: parsed.content ?? trimmed, category: parsed.category, tzOffset, smart: false });
          return { kind: "confirmation", message: "✓ Note saved", href: "/notes", undo: [{ type: "note", id: note.id }] };
        }
        const note = await createNote({ content: parsed.content ?? trimmed, personId, category: parsed.category, tzOffset, smart: false });
        const person = await findPersonByName(parsed.names[0] ?? "");
        // "Marcus got the job" → offer to record the "Got a job" outcome.
        const match = matchOutcome(parsed.content ?? trimmed, await listOutcomes().catch(() => []));
        return {
          kind: "confirmation",
          message: `✓ Added note to ${person?.display_name ?? "person"}`,
          href: `/people/${personId}`,
          undo: [{ type: "note", id: note.id }, ...undo],
          ...(match ? { outcome: { personId, outcomeId: match.id, name: match.name } } : {}),
        };
      }

      case "add_note": {
        const note = await createNote({ content: parsed.content ?? trimmed, category: parsed.category, tzOffset, smart: false });
        return { kind: "confirmation", message: "✓ Note saved", undo: [{ type: "note", id: note.id }] };
      }

      case "create_task": {
        let personId = parsed.personId;
        if (!personId && parsed.names[0]) {
          const match = await findPersonByName(parsed.names[0]);
          personId = match?.id ?? null;
        }
        const task = await createTask({
          title: parsed.content ?? trimmed,
          personId,
          dueAt: parsed.dueDate,
          recurrence: parsed.recurrence,
        });
        const person = personId ? await findPersonByName(parsed.names[0] ?? "") : null;
        const parts = [parsed.dueDate ? "Reminder" : "Task", "created"];
        if (person) parts.push(`for ${person.display_name}`);
        if (parsed.dueDate) parts.push(`(${formatDateShort(parsed.dueDate)})`);
        if (parsed.recurrence) parts.push(`↻ ${parsed.recurrence}`);
        return { kind: "confirmation", message: `✓ ${parts.join(" ")}`, href: `/tasks#${task.id}`, undo: [{ type: "task", id: task.id }] };
      }

      case "create_list": {
        const name = parsed.listName ?? trimmed;
        try {
          const list = await createList({ name, isGroup: parsed.isGroup });
          return {
            kind: "confirmation",
            message: `✓ ${parsed.isGroup ? "Group" : "List"} "${list.name}" created`,
            href: `/lists/${list.id}`,
            listName: list.name,
            undo: [{ type: "list", id: list.id }],
          };
        } catch {
          return { kind: "confirmation", message: `"${name}" already exists` };
        }
      }

      case "add_to_list": {
        if (!parsed.listName || parsed.names.length === 0) {
          return { kind: "error", message: "Couldn't tell who to add or which list." };
        }
        const { list } = await findOrCreateListByName(parsed.listName, parsed.isGroup);
        await addNamesToList(list.id, list.is_group, parsed.names);
        return {
          kind: "confirmation",
          message: `✓ Added ${parsed.names.join(", ")} to ${list.name}`,
          href: `/lists/${list.id}`,
        };
      }

      case "update_person_status": {
        if (!parsed.personId && parsed.names[0]) {
          const match = await findPersonByName(parsed.names[0]);
          parsed.personId = match?.id ?? null;
        }
        if (!parsed.personId || !parsed.statusField || !parsed.content) {
          return { kind: "error", message: "Couldn't find that person to update." };
        }
        await updatePerson(parsed.personId, { [parsed.statusField]: parsed.content });
        return {
          kind: "confirmation",
          message: `✓ Updated ${parsed.statusField === "next_action" ? "next action" : "current status"}`,
          href: `/people/${parsed.personId}`,
        };
      }

      case "search": {
        const results = await searchAll(parsed.content ?? trimmed);
        return { kind: "search_results", query: parsed.content ?? trimmed, results };
      }

      case "unknown":
      default: {
        const note = await createNote({ content: trimmed, tzOffset, smart: false });
        return { kind: "confirmation", message: "✓ Saved as a note", undo: [{ type: "note", id: note.id }] };
      }
    }
  } catch (err) {
    unstable_rethrow(err);
    console.error("[command] execution failed", err);
    const message = err instanceof Error ? err.message : "Something went wrong running that command.";
    return { kind: "error", message };
  }
}

/**
 * "Schedule a meeting at 5 tomorrow" → a calendar event; "I met with Thomas today and he wants…" →
 * a note on Thomas, a logged meeting/visit and a follow-up task (lib/ai/meeting-intents.ts).
 */
async function runMeetingIntent(input: string, context: ParserContext, tzOffset: number): Promise<CommandResult | null> {
  // "Check in Maria" / "log a visit with Maria" / "Maria is here": a visit or check-in now.
  const checkIn = detectCheckIn(input, context.people, context.now, context.tzOffset);
  if (checkIn) {
    try {
      const made = checkIn.personId ? null : await findOrCreatePersonByName(checkIn.name!);
      const personId = checkIn.personId ?? made!.person.id;
      const visit = await createCheckIn({ personId });
      const name = context.people.find((p) => p.id === personId)?.displayName ?? checkIn.name ?? "them";
      const terms = await getTerms();
      return {
        kind: "confirmation", message: `✓ ${terms.checkIn} logged for ${name}`, href: `/people/${personId}`,
        undo: [{ type: "visit", id: visit.id }, ...(made?.created ? [{ type: "person" as const, id: personId }] : [])],
      };
    } catch (err) {
      unstable_rethrow(err);
      return { kind: "error", message: err instanceof Error ? err.message : "Couldn't log that." };
    }
  }
  const event = detectEvent(input, context.people, context.now, context.tzOffset);
  if (event) {
    try {
      const [userId, timezone] = await Promise.all([requireUserId(), getTimeZone()]);
      // Just the user's own event: nobody is invited or emailed.
      const saved = await saveCalendarInvite(userId, {
        title: event.title,
        description: null,
        location: null,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        timezone,
        internalIds: [],
        personIds: [],
      });
      const when = new Date(event.startsAt).toLocaleString("en-US", { timeZone: timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      return {
        kind: "confirmation", message: `✓ Added to your calendar: ${event.title}, ${when}`, href: `/calendar?date=${dayKey(event.startsAt, timezone)}`,
        undo: [{ type: "event", id: saved.event.id, sequence: saved.event.sequence }],
      };
    } catch (err) {
      unstable_rethrow(err);
      console.error("[command] calendar event failed", err);
      return { kind: "error", message: err instanceof Error ? err.message : "Couldn't add that to your calendar." };
    }
  }

  const recap = detectRecap(input, context.people, context.now, tzOffset);
  if (!recap) return null;
  try {
    const made = recap.personId ? null : await findOrCreatePersonByName(recap.name!);
    const personId = recap.personId ?? made!.person.id;
    const name = context.people.find((p) => p.id === personId)?.displayName ?? recap.name ?? "them";
    const note = await createNote({ content: recap.note, personId, tzOffset, smart: false });
    const task = await createTask({ title: recap.taskTitle, personId, dueAt: recap.taskDueAt });
    const undo: UndoItem[] = [{ type: "note", id: note.id }, { type: "task", id: task.id }];
    // The meeting itself counts as a visit/check-in, so it shows in Insights.
    let logged = true;
    try {
      const visit = await createCheckIn({ personId, checkedInAt: new Date(Date.now() - recap.daysAgo * 86_400_000).toISOString() });
      undo.push({ type: "visit", id: visit.id });
    } catch (err) {
      unstable_rethrow(err);
      logged = false;
    }
    const match = matchOutcome(recap.note, await listOutcomes().catch(() => []));
    return {
      kind: "confirmation",
      message: `✓ Note on ${name}${logged ? ", meeting logged" : ""}, follow-up task for ${formatDateShort(recap.taskDueAt)}`,
      href: `/people/${personId}`,
      undo: [...undo, ...(made?.created ? [{ type: "person" as const, id: personId }] : [])],
      ...(match ? { outcome: { personId, outcomeId: match.id, name: match.name } } : {}),
    };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[command] meeting recap failed", err);
    return { kind: "error", message: err instanceof Error ? err.message : "Something went wrong saving that." };
  }
}

/** Runs the checked actions from the AI planner, one by one; each reports what it did. */
/** Key for a "which Andrew?" answer in picks: an existing person's id, or "new". */
const whoKey = (name: string) => `who:${name.trim().toLowerCase()}`;

async function runPlan(actions: PlanAction[], tzOffset: number, services: Service[], input = "", picks: Record<string, string> = {}): Promise<CommandResult> {
  const timezone = await getTimeZone();
  const userId = await requireUserId();

  // Two people with the same name (Dec 6, 2026): before anything is saved, every name the plan uses
  // that fits more than one person, or a new contact whose name is already taken, is asked about once,
  // with a button per person. Nothing is saved until the answer; the answer comes back in picks.
  const chosen = new Map<string, string>(); // lowercased name → person id or "new"
  for (const a of actions) {
    const name = a.type === "add_person" ? a.name : "person" in a && a.person && !a.person.id ? a.person.name : null;
    if (!name || chosen.has(name.toLowerCase())) continue;
    const pick = picks[whoKey(name)];
    const matches = await peopleNamed(userId, name);
    if (pick && (pick === "new" || matches.some((m) => m.id === pick))) {
      chosen.set(name.toLowerCase(), pick);
      continue;
    }
    const adding = a.type === "add_person";
    if (matches.length === 0) continue;
    if (!adding && matches.length === 1) {
      chosen.set(name.toLowerCase(), matches[0].id);
      continue;
    }
    const options = matches.map((m) => ({ label: adding ? `Same person: ${personChoiceLabel(m)}` : personChoiceLabel(m), picks: { ...picks, [whoKey(name)]: m.id } }));
    if (adding) options.push({ label: `A new person named ${name}`, picks: { ...picks, [whoKey(name)]: "new" } });
    return {
      kind: "choose",
      message: adding
        ? `You already have ${matches.length === 1 ? `someone named ${name}` : `${matches.length} people named ${name}`}. Is this one of them, or someone new? Nothing is saved until you pick.`
        : `Which ${name} did you mean? Nothing is saved until you pick.`,
      input,
      options,
    };
  }
  const chosenId = (name: string): string | null => {
    const c = chosen.get(name.toLowerCase());
    return c && c !== "new" ? c : null;
  };
  const when = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { timeZone: timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  // Only the user's own People: an id from the plan came from their list; a name is looked up or added.
  // People a step had to add, so Undo can take them back with the step.
  let madePeople: UndoItem[] = [];
  const personId = async (ref: PersonRef | null, create: boolean): Promise<string | null> => {
    if (!ref) return null;
    if (ref.id) return ref.id;
    const picked = chosenId(ref.name);
    if (picked) return picked;
    if (create) {
      const { person, created } = await findOrCreatePersonByName(ref.name);
      if (created) madePeople.push({ type: "person", id: person.id });
      return person.id;
    }
    return (await findPersonByName(ref.name))?.id ?? null;
  };

  if (actions.length === 1 && actions[0].type === "search") {
    const results = await searchAll(actions[0].query);
    return { kind: "search_results", query: actions[0].query, results };
  }

  const results: CommandResult[] = [];
  for (const a of actions) {
    madePeople = [];
    try {
      switch (a.type) {
        case "note": {
          const id = await personId(a.person, true);
          const note = await createNote({ content: a.text, personId: id, tzOffset, smart: false });
          const match = id ? matchOutcome(a.text, await listOutcomes().catch(() => [])) : null;
          results.push({
            kind: "confirmation",
            message: id ? `✓ Note on ${a.person!.name}` : "✓ Note saved",
            href: id ? `/people/${id}` : "/notes",
            undo: [{ type: "note", id: note.id }, ...madePeople],
            ...(match && id ? { outcome: { personId: id, outcomeId: match.id, name: match.name } } : {}),
          });
          break;
        }
        case "task": {
          const id = await personId(a.person, false);
          const task = await createTask({ title: a.title, personId: id, dueAt: a.due, recurrence: a.repeat });
          results.push({
            kind: "confirmation",
            message: `✓ ${a.due ? "Reminder" : "Task"}: ${a.title}${a.due ? ` (${when(a.due)})` : ""}${a.repeat ? ` ↻ ${a.repeat}` : ""}`,
            href: `/tasks#${task.id}`,
            undo: [{ type: "task", id: task.id }],
          });
          break;
        }
        case "event": {
          // The user's own event: nobody is invited or emailed.
          const saved = await saveCalendarInvite(userId, { title: a.title, description: null, location: null, startsAt: a.start, endsAt: a.end, timezone, internalIds: [], personIds: [] });
          results.push({
            kind: "confirmation", message: `✓ Calendar: ${a.title}, ${when(a.start)}`, href: `/calendar?date=${dayKey(a.start, timezone)}`,
            undo: [{ type: "event", id: saved.event.id, sequence: saved.event.sequence }],
          });
          break;
        }
        case "visit": {
          const id = (await personId(a.person, true))!;
          const service = a.service ? services.find((s) => s.name.toLowerCase() === a.service!.toLowerCase()) ?? null : null;
          const visit = await createCheckIn({ personId: id, serviceId: service?.id ?? null, amountCents: a.amountCents, checkedInAt: a.when });
          const amount = a.amountCents ?? service?.priceCents ?? null;
          results.push({
            kind: "confirmation",
            message: `✓ Logged ${service ? service.name : "a meeting"} with ${a.person.name}${amount !== null ? ` (${formatMoney(amount)})` : ""}`,
            href: `/people/${id}`,
            undo: [{ type: "visit", id: visit.id }, ...madePeople],
          });
          break;
        }
        case "add_person": {
          // Never merged into a different person by a loose name match: an existing one only when picked.
          const picked = chosenId(a.name);
          const same = picked ? await getPerson(picked) : null;
          const { person, created } = same ? { person: same, created: false } : { person: await createPersonRecord({ fullName: a.name }), created: true };
          const patch = { ...(a.email && !person.email ? { email: a.email } : {}), ...(a.phone && !person.phone ? { phone: a.phone } : {}) };
          if (Object.keys(patch).length) await updatePerson(person.id, patch);
          // Who they are ("potential business partner, owns a shop in Chula Vista") goes on their profile.
          const about = a.about ? await createNote({ content: a.about, personId: person.id, tzOffset, smart: false }) : null;
          results.push({
            kind: "confirmation",
            message: `${created ? `✓ Added ${person.display_name}` : `${person.display_name} is already in People`}${about ? ` · ${a.about}` : ""}`,
            href: `/people/${person.id}`,
            ...(created || about
              ? { undo: [...(about ? [{ type: "note" as const, id: about.id }] : []), ...(created ? [{ type: "person" as const, id: person.id }] : [])] }
              : {}),
          });
          break;
        }
        case "status": {
          const id = (await personId(a.person, true))!;
          await updatePerson(id, { [a.field]: a.text });
          results.push({ kind: "confirmation", message: `✓ ${a.person.name}: ${a.field === "next_action" ? "next step" : "status"} updated`, href: `/people/${id}` });
          break;
        }
        case "list_add": {
          const { list } = await findOrCreateListByName(a.list, false);
          await addNamesToList(list.id, list.is_group, a.items);
          results.push({ kind: "confirmation", message: `✓ Added ${a.items.join(", ")} to ${list.name}`, href: `/lists/${list.id}` });
          break;
        }
        case "list_create": {
          try {
            const list = await createList({ name: a.list, isGroup: a.isGroup });
            results.push({ kind: "confirmation", message: `✓ ${a.isGroup ? "Group" : "List"} "${list.name}" created`, href: `/lists/${list.id}`, listName: list.name, undo: [{ type: "list", id: list.id }] });
          } catch {
            results.push({ kind: "confirmation", message: `"${a.list}" already exists` });
          }
          break;
        }
        case "remove": {
          results.push(await runRemove({ what: a.what, name: a.name }));
          break;
        }
        case "search": {
          const res = await searchAll(a.query);
          results.push({ kind: "search_results", query: a.query, results: res });
          break;
        }
      }
    } catch (err) {
      unstable_rethrow(err);
      console.error("[command] plan action failed", a.type, err instanceof Error ? err.message : err);
      results.push({ kind: "error", message: err instanceof Error ? err.message : "One step couldn't be saved." });
    }
  }
  return results.length === 1 ? results[0] : { kind: "batch", results };
}

/**
 * Takes back what one voice command made (Dec 1, 2026): notes, tasks, visits and lists go to the
 * trash like a normal delete, people added by that command are removed after their records, and a
 * calendar entry is cancelled (guests who were invited get the usual cancellation). Each step goes
 * through the same checks as deleting it by hand, so it can only touch the user's own things.
 */
export async function undoCommand(items: UndoItem[]): Promise<{ ok: true; undone: number } | { error: string }> {
  if (!Array.isArray(items) || items.length === 0 || items.length > 40) return { error: "Nothing to undo." };
  const userId = await requireUserId();
  const readOnly = await readOnlyReason();
  if (readOnly) return { error: readOnly };
  // People last when deleting (after their records); first when restoring (before anything of theirs).
  const rank = (i: UndoItem) => (i?.type === "person" ? 1 : i?.type === "restore" && i.what === "person" ? -1 : 0);
  const ordered = [...items].sort((a, b) => rank(a) - rank(b));
  let undone = 0;
  for (const item of ordered) {
    if (!item || !isUuid(item.id)) continue;
    try {
      switch (item.type) {
        case "note": await deleteNote(item.id); break;
        case "task": await deleteTask(item.id); break;
        case "visit": await deleteCheckIn(item.id); break;
        case "list": await deleteList(item.id); break;
        case "person": await deletePersonRecord(item.id); break;
        case "restore": {
          if (item.what === "person") await restorePersonRecord(item.id);
          else if (item.what === "task") await restoreTask(item.id);
          else if (item.what === "note") await restoreNote(item.id);
          else if (item.what === "list") await restoreList(item.id);
          else continue;
          break;
        }
        case "event": {
          if (!Number.isSafeInteger(item.sequence)) continue;
          const delivery = await cancelCalendarInvite(userId, item.id, item.sequence);
          after(() => deliverCalendarInvite(delivery));
          break;
        }
        default: continue;
      }
      undone++;
    } catch (err) {
      unstable_rethrow(err);
      console.error("[command] undo step failed", item.type, err instanceof Error ? err.message : err);
    }
  }
  return undone ? { ok: true, undone } : { error: "Couldn't undo that. It may already be changed or deleted." };
}

// ── Spoken deletes (Dec 6, 2026) ────────────────────────────────────────

async function deleteRemovable(r: Removable): Promise<boolean> {
  if (r.what === "person") await deletePersonRecord(r.id);
  else if (r.what === "task") await deleteTask(r.id);
  else if (r.what === "note") await deleteNote(r.id);
  else await deleteList(r.id);
  const table = { person: "people", task: "tasks", note: "notes", list: "lists" }[r.what];
  const row = await query<{ gone: boolean }>(`select deleted_at is not null as gone from ${table} where id = $1`, [r.id]);
  return Boolean(row[0]?.gone);
}

async function removeAndReport(r: Removable): Promise<CommandResult> {
  if (!(await deleteRemovable(r))) {
    return { kind: "error", message: r.what === "person" ? `Couldn't delete ${r.label}. Only an organization Admin can delete a shared client.` : `Couldn't delete that ${KIND_WORD[r.what]}.` };
  }
  const label = r.what === "note" ? "the note" : r.what === "person" ? r.label : `${KIND_WORD[r.what]} "${r.label}"`;
  return { kind: "confirmation", message: `✓ Deleted ${label}`, undo: [{ type: "restore", what: r.what, id: r.id }] };
}

async function runRemove(req: RemoveRequest): Promise<CommandResult> {
  const userId = await requireUserId();
  try {
    if (req.what === "last") {
      const last = await lastRemovable(userId);
      if (!last) return { kind: "error", message: "Nothing new in the last 15 minutes to take back. Say what to delete, like: delete Adam." };
      return removeAndReport(last);
    }
    const found = await findRemovable(userId, req);
    if (!found.length) return { kind: "error", message: `I couldn't find "${req.name}" to delete. Nothing was changed.` };
    if (found.length === 1) {
      const only = found[0];
      if (deletesWithoutAsking(only, req)) return removeAndReport(only);
      // Older or bigger things ask first: one tap to confirm, ignoring it deletes nothing.
      const stakes = await removalStakes(only);
      const what = only.what === "person" ? only.label : `the ${KIND_WORD[only.what]} "${only.label}"`;
      return {
        kind: "choose",
        message: `Delete ${what}?${stakes ? ` That includes ${stakes}.` : ""} Nothing is deleted until you tap. You can undo it after.`,
        input: `delete ${req.name}`,
        options: [{ label: `Delete ${what}`, picks: { remove: `${only.what}:${only.id}` } }],
      };
    }
    // Several fit: never guess, always ask.
    return {
      kind: "choose",
      message: `Which one should I delete? Nothing is deleted until you pick.`,
      input: `delete ${req.name}`,
      options: found.slice(0, 6).map((f) => ({
        label: `${f.what === "person" ? "" : `${KIND_WORD[f.what][0].toUpperCase()}${KIND_WORD[f.what].slice(1)}: `}${f.label}${f.what === "person" ? ` · ${f.detail || `added ${new Date(f.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`}` : ""}`,
        picks: { remove: `${f.what}:${f.id}` },
      })),
    };
  } catch (err) {
    unstable_rethrow(err);
    return { kind: "error", message: err instanceof Error ? err.message : "Couldn't delete that." };
  }
}

/** A "which one?" button: deletes exactly that item, after checking it's still this user's. */
async function removeOne(pick: string): Promise<CommandResult> {
  const [what, id] = pick.split(":");
  if (!["person", "task", "note", "list"].includes(what) || !isUuid(id)) return { kind: "error", message: "Couldn't tell what to delete." };
  const userId = await requireUserId();
  const table = { person: "people", task: "tasks", note: "notes", list: "lists" }[what as RemovableKind];
  const label = { person: "display_name", task: "title", note: "left(content, 60)", list: "name" }[what as RemovableKind];
  const scope = what === "person" ? mineOrOrg("$1") : "user_id = $1";
  const [row] = await query<Removable>(
    `select '${what}' as what, id, ${label} as label, created_at from ${table} where id = $2 and deleted_at is null and ${scope}`,
    [userId, id],
  );
  if (!row) return { kind: "error", message: "That's already gone." };
  return removeAndReport(row);
}
