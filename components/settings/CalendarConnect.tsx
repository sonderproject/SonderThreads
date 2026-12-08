"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { AppleLogo, GoogleLogo } from "@/components/settings/BrandLogos";
import { Button } from "@/components/ui/Button";
import { Dot } from "@/components/calendar/CalendarItems";
import {
  connectAppleCalendar,
  disconnectCalendar,
  refreshConnectedCalendars,
  setConnectedCalendar,
  setGoogleTaskSync,
  type CalendarConnectState,
  type CalendarConnectionView,
} from "@/lib/actions/calendar-connect";

/** Apple's account page, where "App-Specific Passwords" lives (under Sign-In and Security). */
const APPLE_PASSWORDS_URL = "https://account.apple.com/account/manage/section/security";

const RESULTS: Record<string, { ok: boolean; text: string }> = {
  google: { ok: true, text: "Google Calendar is connected. Your events show on your Surfdesk calendar." },
  cancelled: { ok: false, text: "Google wasn't connected. Try again whenever you like." },
  expired: { ok: false, text: "That took too long. Tap Connect Google Calendar again." },
  "missing-access": { ok: false, text: "Google needs permission to see your calendar. Tap Connect again and tick every box." },
  failed: { ok: false, text: "Google didn't connect. Please try again." },
  unavailable: { ok: false, text: "Google Calendar isn't available yet." },
  "view-only": { ok: false, text: "Your plan is view-only, so new connections are paused. Turn on your plan in Billing." },
};

function ago(at: string | null): string {
  if (!at) return "";
  const mins = Math.round((Date.now() - Date.parse(at)) / 60_000);
  return mins < 2 ? "just now" : mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.round(mins / 60)} hr ago` : `${Math.round(mins / 1440)} days ago`;
}

export const bigButton =
  "inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full border border-border bg-bg px-5 text-sm font-semibold text-text hover:bg-bg-hover sm:w-auto";

/** Settings → Calendar: one button each for Google and Apple (Dec 5, 2026). */
export function CalendarConnect({ state, result }: { state: CalendarConnectState; result: string | null }) {
  const google = state.connections.find((c) => c.provider === "google");
  const apple = state.connections.find((c) => c.provider === "apple");
  const reads = Boolean(state.googleReads);
  const notice =
    result === "google" && !reads
      ? { ok: true, text: "Google Calendar is connected. Your Surfdesk tasks will show on a \u201cSurfdesk\u201d calendar there within a few minutes." }
      : result
        ? RESULTS[result]
        : undefined;
  const intro =
    state.google && !reads
      ? state.apple
        ? "Put your tasks in Google Calendar, or see your Apple events next to your tasks."
        : "Put your tasks in Google Calendar. One tap to connect."
      : `See your ${state.google && state.apple ? "Google or Apple" : state.google ? "Google" : "Apple"} events next to your tasks.`;
  return (
    <section className="card space-y-4 p-4" id="connect">
      <div className="space-y-0.5">
        <h2 className="text-base font-semibold text-text">Connect your calendars</h2>
        <p className="text-sm text-text-muted">{intro}</p>
      </div>
      {notice && <p className={`text-sm ${notice.ok ? "text-accent" : "text-danger"}`}>{notice.text}</p>}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      {state.google &&
        (google ? (
          <Connected conn={google} label="Google Calendar" reads={reads} />
        ) : (
          <a href="/api/calendar/google/start" className={bigButton}>
            <GoogleLogo />
            Connect Google Calendar
          </a>
        ))}

      {state.apple && (apple ? <Connected conn={apple} label="Apple Calendar" /> : <AppleConnect />)}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-accent">More details</summary>
        <div className="mt-2 space-y-2 text-text-muted">
          <p>
            We read your events only to show them on your Surfdesk calendar; they aren&apos;t saved. With Google, your dated tasks also go on a
            separate &ldquo;Surfdesk&rdquo; calendar in your account. Your own calendars are never changed.
          </p>
          <p>
            Apple asks other apps to use an app-specific password, not your usual one. It only opens your calendars, and you can remove it at
            Apple any time. Disconnecting here deletes it from Surfdesk.
          </p>
        </div>
      </details>
    </section>
  );
}

function AppleConnect() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={bigButton}>
        <AppleLogo />
        Connect Apple Calendar
      </button>
    );
  }

  function connect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await connectAppleCalendar({ email, password });
      if (!r.ok) return setError(r.error);
      setPassword("");
      router.refresh();
    });
  }

  return (
    <form onSubmit={connect} className="space-y-3 rounded-xl border border-border p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-text">
        <AppleLogo className="h-4 w-4" />
        Connect Apple Calendar
      </p>
      <div className="space-y-1">
        <p className="text-sm text-text">1. Get a password for Surfdesk from Apple</p>
        <p className="text-xs text-text-muted">Open Apple&apos;s page, choose App-Specific Passwords, name it &ldquo;Surfdesk&rdquo; and copy it.</p>
        <a href={APPLE_PASSWORDS_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          Open Apple&apos;s page <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        </a>
      </div>
      <p className="text-sm text-text">2. Paste it here</p>
      {error && <p className="text-xs text-danger">{error}</p>}
      <input
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="input"
        type="email"
        placeholder="Apple ID email"
        autoComplete="username"
        aria-label="Apple ID email"
        required
      />
      <input
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="input font-mono"
        placeholder="abcd-efgh-ijkl-mnop"
        autoComplete="off"
        spellCheck={false}
        aria-label="App-specific password"
        required
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !email.trim() || !password.trim()}>
          {pending ? "Connecting..." : "Connect"}
        </Button>
      </div>
    </form>
  );
}

function Connected({ conn, label, reads = true }: { conn: CalendarConnectionView; label: string; reads?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  function disconnect() {
    if (!confirm(`Disconnect ${label}? Its events stop showing in Surfdesk.${conn.provider === "google" ? " The Surfdesk task calendar in Google is removed too." : ""}`)) return;
    run(() => disconnectCalendar(conn.provider));
  }

  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-text">
            {conn.provider === "google" ? <GoogleLogo className="h-4 w-4" /> : <AppleLogo className="h-4 w-4" />}
            {label}
          </p>
          <p className={`text-xs ${conn.lastError ? "text-urgent" : "text-text-muted"}`}>
            {conn.lastError ?? `Connected${conn.email ? ` as ${conn.email}` : ""}${conn.lastSyncedAt ? ` · updated ${ago(conn.lastSyncedAt)}` : ""}`}
          </p>
        </div>
        <div className="flex gap-1">
          {conn.provider === "google" && reads && (
            <button type="button" onClick={() => run(() => refreshConnectedCalendars("google"))} disabled={pending} className="rounded-full px-2.5 py-1 text-xs font-medium text-accent hover:bg-bg-hover">
              Refresh list
            </button>
          )}
          <button type="button" onClick={disconnect} disabled={pending} className="rounded-full px-2.5 py-1 text-xs font-medium text-danger hover:bg-bg-hover">
            Disconnect
          </button>
        </div>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      {conn.calendars.length > 0 && (
        <fieldset className="space-y-1.5">
        <legend className="mb-1 text-xs text-text-muted">Show on my Surfdesk calendar</legend>
        {conn.calendars.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={c.selected}
              disabled={pending}
              onChange={(e) => run(() => setConnectedCalendar(conn.provider, c.id, e.target.checked))}
            />
            <Dot color={`var(--cal-ext-${c.color})`} className="h-3 w-3" />
            <span className="truncate">{c.name}</span>
          </label>
        ))}
        </fieldset>
      )}
      {conn.provider === "google" && (
        <label className="flex items-start gap-2 text-sm text-text">
          <input type="checkbox" className="mt-1" checked={conn.pushOn} disabled={pending} onChange={(e) => run(() => setGoogleTaskSync(e.target.checked))} />
          <span>
            Put my tasks in Google Calendar
            <span className="block text-xs text-text-muted">On a separate &ldquo;Surfdesk&rdquo; calendar, updated every few minutes.</span>
          </span>
        </label>
      )}
    </div>
  );
}
