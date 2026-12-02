"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, Share, X } from "lucide-react";
import { needsHomeScreen, pushSupported, turnOnPush } from "@/components/notifications/push-subscribe";

const DISMISS_KEY = "sd_push_offer_until";
const SNOOZE_DAYS = 14;
/** Set for the rest of the visit when this card shows, so the Face ID offer waits for another visit. */
export const OFFER_SHOWN_KEY = "sd_offer_shown";

/**
 * "Get your day every morning?" (Dec 2, 2026): nobody found phone notifications in Settings, so the morning
 * summary had nowhere to go. After signing in, devices that can get notifications and haven't turned them on
 * see this card once (Turn on / Not now, snoozed 14 days). On an iPhone in the browser it explains Add to
 * Home Screen first, since Apple only allows web notifications from there. Rendered by app/(app)/layout.tsx.
 */
export function NotificationsOffer({ publicKey }: { publicKey: string }) {
  const pathname = usePathname();
  const [mode, setMode] = useState<"hidden" | "offer" | "homescreen">("hidden");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let snoozed = false;
    try {
      snoozed = Number(localStorage.getItem(DISMISS_KEY) ?? 0) > Date.now();
    } catch {
      snoozed = true;
    }
    if (snoozed) return;
    const show = (m: "offer" | "homescreen") => {
      try {
        sessionStorage.setItem(OFFER_SHOWN_KEY, "1");
      } catch {
        // ignore
      }
      setMode(m);
    };
    if (needsHomeScreen()) return show("homescreen");
    if (!pushSupported() || Notification.permission !== "default") return;
    navigator.serviceWorker
      .getRegistration("/")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => !sub && show("offer"))
      .catch(() => undefined);
  }, []);

  if (mode === "hidden" || pathname.startsWith("/settings")) return null;

  function later() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + SNOOZE_DAYS * 86_400_000));
    } catch {
      // ignore
    }
    setMode("hidden");
  }

  async function turnOn() {
    setBusy(true);
    const result = await turnOnPush(publicKey);
    setBusy(false);
    if (result === "on") return setMode("hidden");
    if (result === "blocked") setNote("Notifications are blocked for Surfdesk. Allow them in your phone or browser settings.");
    else if (result === "error") setNote("Couldn't turn them on here. Try again from Settings → Notifications.");
    else later();
  }

  return (
    <div role="dialog" aria-label="Turn on notifications" className="card fixed inset-x-4 bottom-24 z-40 mx-auto max-w-sm space-y-3 p-4 shadow-lg shadow-black/15 md:bottom-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Bell className="h-5 w-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-semibold text-text">Get your day every morning?</p>
          {mode === "homescreen" ? (
            <p className="text-sm text-text-muted">
              On iPhone, add Surfdesk to your Home Screen first: tap <Share className="inline h-3.5 w-3.5 align-[-2px]" strokeWidth={1.75} aria-label="Share" />{" "}
              then &ldquo;Add to Home Screen&rdquo;, and open it from the new icon. You&apos;ll be asked there.
            </p>
          ) : (
            <p className="text-sm text-text-muted">A quick summary of your day at 8 AM, plus a reminder when something is due.</p>
          )}
        </div>
        <button type="button" onClick={later} aria-label="Not now" className="-m-1 rounded-full p-1 text-text-muted hover:bg-bg-hover hover:text-text">
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
      {note && <p className="text-sm text-danger">{note}</p>}
      {mode === "offer" ? (
        <div className="flex gap-2">
          <button type="button" onClick={turnOn} disabled={busy} className="flex-1 rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-bg hover:bg-accent-dim">
            {busy ? "One moment…" : "Turn on"}
          </button>
          <button type="button" onClick={later} className="rounded-full border border-border px-3 py-1.5 text-sm text-text-muted hover:text-text">
            Not now
          </button>
        </div>
      ) : (
        <button type="button" onClick={later} className="w-full rounded-full border border-border px-3 py-1.5 text-sm text-text-muted hover:text-text">
          Got it
        </button>
      )}
    </div>
  );
}
