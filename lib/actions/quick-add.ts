"use server";

import { requireUserId } from "@/lib/current-user";
import { takeQuota } from "@/lib/usage";
import { readOnlyReason } from "@/lib/billing";
import { findPeopleNames } from "@/lib/actions/people";
import { buildQuickAddPrompt, coerceQuickAdd, needsAi, quickAddRules, type QuickRead } from "@/lib/quick-add";

export type QuickAddResult = Omit<QuickRead, "person"> & { personId: string | null };

const AI_TIMEOUT_MS = 4000;

/**
 * One step for every quick-add box (lib/quick-add.ts): the free rules first, instantly; the AI only
 * when they find nothing and the words sound dated, and only within the user's "ai.command" cap
 * (takeQuota also refuses when their organization turned Smart features off). Off, over the cap,
 * slow or failing → the rules' answer, quietly. The form builds the due time on the device.
 */
export async function readQuickAdd(input: {
  text: string;
  pickedDay?: string | null;
  tzOffset?: number;
  /** The form already has a person: don't look one up. */
  hasPerson?: boolean;
}): Promise<QuickAddResult> {
  const userId = await requireUserId();
  const text = String(input.text ?? "").slice(0, 300);
  const tz = Number.isFinite(input.tzOffset) ? Math.max(-840, Math.min(840, Number(input.tzOffset))) : 0;
  const pickedDay = typeof input.pickedDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.pickedDay) ? input.pickedDay : null;
  const now = new Date();
  const rules = quickAddRules(text, now, tz);
  let read: QuickRead = rules;

  const provider = process.env.AI_PROVIDER;
  if ((provider === "openai" || provider === "anthropic") && needsAi(text, rules) && !(await readOnlyReason()) && (await takeQuota(userId, "ai.command"))) {
    try {
      const { system, user } = buildQuickAddPrompt({ text, pickedDay, now, tzOffset: tz });
      const call = provider === "openai"
        ? (await import("@/lib/ai/providers/openai")).chatJson(system, user, { kind: "ai.command", userId })
        : (await import("@/lib/ai/providers/anthropic")).completeJson(system, user, { kind: "ai.command", userId });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const raw = await Promise.race([
        call,
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), AI_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      read = coerceQuickAdd(raw, rules, { now, tzOffset: tz });
    } catch (err) {
      console.error("[quick-add] AI read failed, using the rules", err instanceof Error ? err.message : err);
    }
  }

  let personId: string | null = null;
  if (read.person && !input.hasPerson) {
    const name = read.person.toLowerCase();
    const found = await findPeopleNames(read.person).catch(() => []);
    // Only a full or first name that fits exactly one person; never a guess.
    const exact = found.filter((p) => {
      const full = p.display_name.toLowerCase();
      return full === name || full.split(/\s+/)[0] === name;
    });
    personId = exact.length === 1 ? exact[0].id : null;
  }

  return { title: read.title, day: read.day, time: read.time, recurrence: read.recurrence, personId };
}
