"use client";

import { finishAddPasskey, reportPasskeyProblem, startAddPasskey } from "@/lib/actions/passkeys";
import { creationOptions, credentialJson, deviceUnlockName, rememberDevicePasskey } from "@/lib/webauthn-browser";

/**
 * Adds a passkey on this device (Settings card and the after-sign-in offer share it). A device that already
 * has one counts as done. On success the device remembers it, so the sign-in page offers Face ID here.
 */
export async function addPasskeyHere(): Promise<{ ok: true } | { ok: false; error: string; cancelled?: boolean }> {
  try {
    const s = await startAddPasskey();
    if (!s.ok) return { ok: false, error: s.error };
    const cred = await navigator.credentials.create({ publicKey: creationOptions(s.data.options) });
    if (!cred) return { ok: false, error: "No passkey was made.", cancelled: true };
    const done = await finishAddPasskey(s.data.challengeId, credentialJson(cred as unknown as Parameters<typeof credentialJson>[0]));
    if (!done.ok && !/already has a passkey/.test(done.error)) return { ok: false, error: done.error };
    rememberDevicePasskey(true);
    return { ok: true };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : "";
    if (name !== "NotAllowedError") {
      void reportPasskeyProblem("add", name || "unknown", err instanceof Error ? err.message : String(err), deviceUnlockName(navigator.userAgent)).catch(() => undefined);
    }
    // InvalidStateError: this device already holds a passkey for the account.
    if (name === "InvalidStateError") {
      rememberDevicePasskey(true);
      return { ok: true };
    }
    return name === "NotAllowedError"
      ? { ok: false, error: "Cancelled.", cancelled: true }
      : { ok: false, error: "This device couldn't make a passkey." };
  }
}
