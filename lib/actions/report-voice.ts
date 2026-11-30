"use server";

import { logEvent } from "@/lib/events";

/** A voice problem someone hit (the message they saw and their browser; never audio or words), for the owner's command center. */
export async function reportVoiceIssue(message: string, detail: string): Promise<void> {
  await logEvent("voice.error", String(message).slice(0, 200), {
    level: "warn",
    meta: { browser: String(detail).slice(0, 200) },
  }).catch(() => undefined);
}
