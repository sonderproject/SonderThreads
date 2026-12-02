"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Fingerprint, X } from "lucide-react";
import { addPasskeyHere } from "@/components/settings/add-passkey";
import { OFFER_SHOWN_KEY } from "@/components/notifications/NotificationsOffer";
import { deviceHasPasskey, deviceUnlockName, passkeysSupported } from "@/lib/webauthn-browser";

const DISMISS_KEY = "sd_passkey_offer_until";
const SNOOZE_DAYS = 30;

/**
 * After signing in, a small card offers face or fingerprint sign-in once (Dec 2, 2026): "Sign in with Face ID
 * next time?" Turn on / Not now. Only on devices that can use passkeys and don't have one yet; "Not now"
 * hides it for 30 days on this device. Rendered by app/(app)/layout.tsx when passkeys are switched on.
 */
export function PasskeyOffer() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  const [name, setName] = useState("Face ID");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let snoozed = false;
    try {
      snoozed = Number(localStorage.getItem(DISMISS_KEY) ?? 0) > Date.now();
    } catch {
      snoozed = true; // no storage: don't nag on every page
    }
    // One offer per visit: the notifications card (rendered first) takes precedence.
    let otherShowing = false;
    try {
      otherShowing = sessionStorage.getItem(OFFER_SHOWN_KEY) === "1";
    } catch {
      // ignore
    }
    setName(deviceUnlockName(navigator.userAgent));
    setShow(passkeysSupported() && !deviceHasPasskey() && !snoozed && !otherShowing);
  }, []);

  if (!show || pathname.startsWith("/settings/security")) return null;

  function later() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + SNOOZE_DAYS * 86_400_000));
    } catch {
      // ignore
    }
    setShow(false);
  }

  async function turnOn() {
    setBusy(true);
    setError(null);
    const res = await addPasskeyHere();
    setBusy(false);
    if (res.ok) return setShow(false);
    if (!res.cancelled) setError(res.error);
  }

  return (
    <div
      role="dialog"
      aria-label={`Sign in with ${name}`}
      className="card fixed inset-x-4 bottom-24 z-40 mx-auto max-w-sm space-y-3 p-4 shadow-lg shadow-black/15 md:bottom-6"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Fingerprint className="h-5 w-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-semibold text-text">Sign in with {name} next time?</p>
          <p className="text-sm text-text-muted">No password to type. Your {name === "fingerprint" ? "fingerprint" : "face or fingerprint"} never leaves this device.</p>
        </div>
        <button type="button" onClick={later} aria-label="Not now" className="-m-1 rounded-full p-1 text-text-muted hover:bg-bg-hover hover:text-text">
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={turnOn} disabled={busy} className="flex-1 rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-bg hover:bg-accent-dim">
          {busy ? "Waiting for your device…" : "Turn on"}
        </button>
        <button type="button" onClick={later} className="rounded-full border border-border px-3 py-1.5 text-sm text-text-muted hover:text-text">
          Not now
        </button>
      </div>
    </div>
  );
}
