"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { saveInvite } from "@/lib/actions/calendar-invites";
import { MAX_CALENDAR_ATTENDEES, type InviteCandidate, type InviteEvent } from "@/lib/calendar-invite-types";
import { dayKey, timeParts } from "@/lib/tz";

export type InviteDraft = { title?: string; startsAt?: string; ids?: string[] };

function localField(at: string, zone: string): string {
  const { hour, minute } = timeParts(at, zone);
  return `${dayKey(at, zone)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function InviteEditor({ day, timezone, candidates, event, draft, onSaved }: {
  day: string; timezone: string; candidates: InviteCandidate[]; event?: InviteEvent; draft?: InviteDraft; onSaved: (id: string) => void;
}) {
  const zone = event?.timezone ?? timezone;
  const [selected, setSelected] = useState(() => new Set(draft?.ids ?? []));
  const [search, setSearch] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const visible = candidates.filter((item) => item.name.toLowerCase().includes(search.trim().replace(/^@/, "").toLowerCase()) &&
    (!search.trim().startsWith("@") || item.type === "internal_user"));
  const startAt = event?.startsAt ?? draft?.startsAt;
  const endAt = event?.endsAt ?? (draft?.startsAt ? new Date(Date.parse(draft.startsAt) + 3_600_000).toISOString() : null);
  const selectedCandidates = candidates.filter((item) => selected.has(item.id));

  return (
    <form className="space-y-3" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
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
      <label className="block space-y-1 text-sm">Title
        <input name="title" required maxLength={160} defaultValue={event?.title ?? draft?.title} className="input w-full" />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="min-w-0 space-y-1 text-sm">Starts
          <input name="startsAt" type="datetime-local" required className="input w-full" defaultValue={startAt ? localField(startAt, zone) : day + "T09:00"} />
        </label>
        <label className="min-w-0 space-y-1 text-sm">Ends
          <input name="endsAt" type="datetime-local" required className="input w-full" defaultValue={endAt ? localField(endAt, zone) : day + "T10:00"} />
        </label>
      </div>
      <label className="block space-y-1 text-sm">Time zone
        <input name="timezone" className="input w-full" defaultValue={zone} required maxLength={80} placeholder="America/Los_Angeles" />
      </label>
      <label className="block space-y-1 text-sm">Location
        <input name="location" maxLength={250} className="input w-full" defaultValue={event?.location ?? ""} />
      </label>
      <label className="block space-y-1 text-sm">Description
        <textarea name="description" maxLength={3000} rows={2} className="input w-full" defaultValue={event?.description ?? ""} />
      </label>
      <fieldset className="space-y-2">
        <legend className="eyebrow">Attendees</legend>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="input w-full"
          aria-label="Find attendees" placeholder="@teammate or a person’s name" />
        {selectedCandidates.length > 0 && <div className="flex flex-wrap gap-1">
          {selectedCandidates.map((item) => <button key={item.id} type="button" className="tag tag-v min-h-8"
            aria-label={`Remove ${item.name}`} onClick={() => setSelected((before) => new Set([...before].filter((id) => id !== item.id)))}>
            {item.name} ×
          </button>)}
        </div>}
        <div className="max-h-40 overflow-auto rounded-xl border border-border">
          {visible.length === 0 ? <p className="p-3 text-sm text-text-muted">No teammates or people with email found.</p> :
            visible.map((item) => <label key={item.id} className="flex min-h-10 items-center gap-2 px-3 text-sm hover:bg-bg-hover">
              <input type="checkbox" checked={selected.has(item.id)} disabled={!selected.has(item.id) && selected.size >= MAX_CALENDAR_ATTENDEES}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((before) => {
                    const next = new Set(before);
                    if (checked) next.add(item.id);
                    else next.delete(item.id);
                    return next;
                  });
                }} />
              <span className="flex-1 break-words">{item.type === "internal_user" ? "@" : ""}{item.name}</span>
              <span className="text-xs text-text-muted">{item.type === "internal_user" ? "Teammate" : "Guest"}</span>
            </label>)}
        </div>
        {selectedCandidates.map((item) => <input key={item.id} type="hidden" name={item.type} value={item.id} />)}
      </fieldset>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" className="min-h-11 w-full" disabled={pending}>
        {pending ? "Saving…" : event ? "Save changes" : selected.size ? "Send invitation" : "Save event"}
      </Button>
    </form>
  );
}
