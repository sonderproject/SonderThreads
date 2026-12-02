"use client";

import { useEffect, useState } from "react";
import { Fingerprint } from "lucide-react";
import { finishPasskeySignIn, reportPasskeyProblem, startPasskeySignIn } from "@/lib/actions/passkeys";
import { credentialJson, deviceHasPasskey, devicePasskeyMode, deviceUnlockName, passkeysSupported, rememberDevicePasskey, requestOptions } from "@/lib/webauthn-browser";

/**
 * "Sign in with Face ID" (Dec 2, 2026). Place inside the sign-in <form>, after <Turnstile />: it reuses the
 * bot-check token from the form. Shown only on a device that already has a passkey (added or used here),
 * so nobody gets an empty passkey picker. After the team auto-lock it's the first button ("Unlock").
 */
export function PasskeySignIn({ next, unlock = false }: { next?: string; unlock?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [label, setLabel] = useState("face or fingerprint");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setSupported(passkeysSupported() && deviceHasPasskey());
    setLabel(devicePasskeyMode() === "phone" ? "your phone" : deviceUnlockName(navigator.userAgent));
  }, []);
  if (!supported) return null;

  async function go(e: React.MouseEvent<HTMLButtonElement>) {
    setBusy(true);
    setError(null);
    try {
      const token = (e.currentTarget.form?.elements.namedItem("captcha_token") as HTMLInputElement | null)?.value || undefined;
      const start = await startPasskeySignIn(token);
      if (!start.ok) return setError(start.error);
      const cred = await navigator.credentials.get({ publicKey: requestOptions(start.data.options) });
      if (!cred) return setError("No passkey was chosen.");
      const done = await finishPasskeySignIn(start.data.challengeId, credentialJson(cred as unknown as Parameters<typeof credentialJson>[0]), next);
      if (!done.ok) return setError(done.error);
      // Signed in with a phone through the QR code: keep offering "your phone" here, not this device's own unlock.
      rememberDevicePasskey((cred as PublicKeyCredential).authenticatorAttachment === "cross-platform" ? "phone" : true);
      window.location.assign(done.data.next);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : "";
      if (name !== "NotAllowedError") {
        void reportPasskeyProblem("sign-in", name || "unknown", err instanceof Error ? err.message : String(err), label).catch(() => undefined);
      }
      setError(name === "NotAllowedError" ? "Cancelled. Try again, or sign in with your password." : "Your device couldn't use a passkey here.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className={`flex w-full items-center justify-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
          unlock ? "bg-accent text-bg hover:bg-accent-dim" : "border border-border text-text hover:border-accent hover:text-accent"
        }`}
      >
        <Fingerprint className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        {busy ? "Waiting for your device…" : unlock ? `Unlock with ${label}` : `Sign in with ${label}`}
      </button>
      {error && <p className="text-center text-xs text-danger">{error}</p>}
    </div>
  );
}
