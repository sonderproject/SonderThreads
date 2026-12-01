"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { saveInvite } from "@/lib/actions/calendar-invites";
import { MAX_CALENDAR_ATTENDEES, type InviteCandidate, type InviteEvent } from "@/lib/calendar-invite-types";
import { dayKey, timeParts } from "@/lib/tz";

export type InviteDraft = { title?: string; startsAt?: string; ids?: string[]; emails?: string[] };

const HOUR = 3_600_000;
const EMAIL = /^[^\s@<>:;,"\\]+@[^\s@<>:;,"\\]+\.[^\s@<>:;,"\\]+$/;

function localField(at: string, zone: string): string {
  const { hour, minute } = timeParts(at, zone);
  return `${dayKey(at, zone)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Wall-clock math on "YYYY-MM-DDTHH:MM" values (the time zone is applied on the server). */
const wallMs = (value: string) => Date.parse(`${value}:00Z`);
const wallValue = (ms: number) => new Date(ms).toISOString().slice(0, 16);

export function InviteEditor({ day, timezone, candidates, event, draft, onSaved }: {
  day: string; timezone: string; candidates: InviteCandidate[]; event?: InviteEvent; draft?: InviteDraft; onSaved: (id: string) => void;
}) {
  const zone = event?.timezone ?? timezone;
  const [selected, setSelected] = useState(() => new Set(draft?.ids ?? []));
  const [emails, setEmails] = useState<string[]>(() => draft?.emails ?? []);
  const [search, setSearch] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const initialStart = event?.startsAt ?? draft?.startsAt;
  const [startAt, setStartAt] = useState(() => (initialStart ? localField(initialStart, zone) : `${day}T09:00`));
  // End time is optional: hidden until asked for, and it moves with the start.
  const [endAt, setEndAt] = useState<string | null>(() => (event && !event.openEnded ? localField(event.endsAt, zone) : null));
  const query = search.trim().replace(/^@/, "").toLowerCase();
  const visible = query
    ? candidates.filter((item) => item.name.toLowerCase().includes(query) && (!search.trim().startsWith("@") || item.type === "internal_user"))
    : [];
  const typedEmail = EMAIL.test(search.trim()) ? search.trim().toLowerCase() : null;
  const selectedCandidates = candidates.filter((item) => selected.has(item.id));
  const guests = selected.size + emails.length;
  const full = guests >= MAX_CALENDAR_ATTENDEES;

  function changeStart(value: string) {
    if (!value) return;
    if (endAt) {
      const length = Math.max(wallMs(endAt) - wallMs(startAt), 15 * 60_000) || HOUR;
      setEndAt(wallValue(wallMs(value) + length));
    }
    setStartAt(value);
  }

  function addEmail(email: string) {
    if (!emails.includes(email) && !full) setEmails([...emails, email]);
    setSearch("");
  }

  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      start(async () => {
        setError("");
        try {
          const result = await saveInvite(form);
          if ("error" in result) setError(result.error);
          else onSaved(result.id);
        } catch {
          setError("Couldn't save the invitation. Try again.");
        }
      });
    }}>
      {event && <><input type="hidden" name="inviteId" value={event.id} /><input type="hidden" name="sequence" value={event.sequence} /></>}
      <label className="block space-y-1 text-sm">What
        <input name="title" required maxLength={160} defaultValue={event?.title ?? draft?.title} className="input w-full"
          placeholder="Hang out, Coffee, Team call…" autoFocus={!event} />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="min-w-0 space-y-1 text-sm">When
          <input name="startsAt" type="datetime-local" required className="input w-full" value={startAt}
            onChange={(e) => changeStart(e.target.value)} />
        </label>
        {endAt !== null ? (
          <label className="min-w-0 space-y-1 text-sm">
            <span className="flex items-center justify-between">Ends
              <button type="button" className="text-xs text-text-muted hover:text-accent" onClick={() => setEndAt(null)}>No end time</button>
            </span>
            <input name="endsAt" type="datetime-local" required className="input w-full" value={endAt}
              onChange={(e) => e.target.value && setEndAt(e.target.value)}
              onBlur={() => { if (wallMs(endAt) <= wallMs(startAt)) setEndAt(wallValue(wallMs(startAt) + HOUR)); }} />
          </label>
        ) : (
          <div className="flex items-end">
            <button type="button" className="min-h-11 text-sm text-accent hover:underline"
              onClick={() => setEndAt(wallValue(wallMs(startAt) + HOUR))}>+ Add end time</button>
          </div>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm">Who <span className="text-text-muted">(optional)</span></legend>
        {(selectedCandidates.length > 0 || emails.length > 0) && <div className="flex flex-wrap gap-1">
          {selectedCandidates.map((item) => <button key={item.id} type="button" className="tag tag-v min-h-8"
            aria-label={`Remove ${item.name}`} onClick={() => setSelected((before) => new Set([...before].filter((id) => id !== item.id)))}>
            {item.name} ×
          </button>)}
          {emails.map((email) => <button key={email} type="button" className="tag tag-v min-h-8"
            aria-label={`Remove ${email}`} onClick={() => setEmails(emails.filter((e) => e !== email))}>
            {email} ×
          </button>)}
        </div>}
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} className="input w-full"
          onKeyDown={(e) => { if (e.key === "Enter" && typedEmail) { e.preventDefault(); addEmail(typedEmail); } }}
          aria-label="Find or type who to invite" placeholder="A name, @teammate, or an email address" />
        {(visible.length > 0 || typedEmail) && <div className="max-h-40 overflow-auto rounded-xl border border-border">
          {typedEmail && !emails.includes(typedEmail) && (
            <button type="button" disabled={full} onClick={() => addEmail(typedEmail)}
              className="flex min-h-10 w-full items-center gap-2 px-3 text-left text-sm hover:bg-bg-hover">
              <span className="flex-1 break-all">Invite <strong>{typedEmail}</strong></span>
              <span className="text-xs text-text-muted">Email</span>
            </button>
          )}
          {visible.map((item) => <label key={item.id} className="flex min-h-10 items-center gap-2 px-3 text-sm hover:bg-bg-hover">
            <input type="checkbox" checked={selected.has(item.id)} disabled={!selected.has(item.id) && full}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setSelected((before) => {
                  const next = new Set(before);
                  if (checked) next.add(item.id);
                  else next.delete(item.id);
                  return next;
                });
                setSearch("");
              }} />
            <span className="flex-1 break-words">{item.type === "internal_user" ? "@" : ""}{item.name}</span>
            <span className="text-xs text-text-muted">{item.type === "internal_user" ? "Teammate" : "Guest"}</span>
          </label>)}
        </div>}
        <p className="text-xs text-text-muted">Not sure of their email? Save it, then use Share to send it by text or any app.</p>
        {selectedCandidates.map((item) => <input key={item.id} type="hidden" name={item.type} value={item.id} />)}
        {emails.map((email) => <input key={email} type="hidden" name="guest_email" value={email} />)}
      </fieldset>

      <details className="group" open={Boolean(event?.location || event?.description)}>
        <summary className="cursor-pointer text-sm text-text-muted hover:text-text">More options</summary>
        <div className="mt-2 space-y-3">
          <label className="block space-y-1 text-sm">Where
            <input name="location" maxLength={250} className="input w-full" defaultValue={event?.location ?? ""} />
          </label>
          <label className="block space-y-1 text-sm">Notes
            <textarea name="description" maxLength={3000} rows={2} className="input w-full" defaultValue={event?.description ?? ""} />
          </label>
          <label className="block space-y-1 text-sm">Time zone
            <input name="timezone" className="input w-full" defaultValue={zone} required maxLength={80} placeholder="America/Los_Angeles" />
          </label>
        </div>
      </details>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" className="min-h-11 w-full" disabled={pending}>
        {pending ? "Saving…" : event ? "Save changes" : guests ? "Send invitation" : "Save"}
      </Button>
    </form>
  );
}
