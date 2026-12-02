"use client";

import { finishAddPasskey, reportPasskeyProblem, startAddPasskey } from "@/lib/actions/passkeys";
import { creationOptions, credentialJson, deviceUnlockName, rememberDevicePasskey } from "@/lib/webauthn-browser";

/**
 * Adds a passkey on this device (Settings card and the after-sign-in offer share it). A device that already
 * has one counts as done. On success the device remembers it, so the sign-in page offers Face ID here.
 */
export async function addPasskeyHere(): Promise<{ ok: true } | { ok: false; error: string; cancelled?: boolean; usePhone?: boolean }> {
  // The account already has a passkey somewhere (usually the phone): Supabase lists it in excludeCredentials.
  let hasOther = false;
  try {
    const s = await startAddPasskey();
    if (!s.ok) return { ok: false, error: s.error };
    const excluded = (s.data.options as { excludeCredentials?: unknown[] }).excludeCredentials;
    hasOther = Array.isArray(excluded) && excluded.length > 0;
    const cred = await navigator.credentials.create({ publicKey: creationOptions(s.data.options) });
    if (!cred) return { ok: false, error: "No passkey was made.", cancelled: true };
    const done = await finishAddPasskey(s.data.challengeId, credentialJson(cred as unknown as Parameters<typeof credentialJson>[0]));
    if (!done.ok && !/already has a passkey/.test(done.error)) return { ok: false, error: done.error };
    rememberDevicePasskey(true);
    return { ok: true };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : "";
    // Cancels are logged too: Windows reports a phone's refusal as a plain cancel, so nothing showed before.
    {
      void reportPasskeyProblem("add", name || "unknown", err instanceof Error ? err.message : String(err), deviceUnlockName(navigator.userAgent)).catch(() => undefined);
    }
    // InvalidStateError: this device already holds a passkey for the account.
    if (name === "InvalidStateError") {
      rememberDevicePasskey(true);
      return { ok: true };
    }
    // A phone that already holds this account's passkey refuses a second one (Windows: "problem saving your
    // passkey"). This device can still sign in with that phone, so offer that here from now on.
    if (hasOther) {
      rememberDevicePasskey("phone");
      return {
        ok: false,
        usePhone: true,
        error: "You already have a passkey, likely on your phone. Next time you sign in here, choose \"Sign in with your phone\" and scan the code.",
      };
    }
    return name === "NotAllowedError"
      ? { ok: false, error: "Cancelled.", cancelled: true }
      : { ok: false, error: "This device couldn't make a passkey." };
  }
}
