"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { InviteEditor } from "./InviteEditor";
import { InviteRsvpButtons } from "./InviteRsvpButtons";
import { cancelInvite } from "@/lib/actions/calendar-invites";
import { ShareInvite } from "./ShareInvite";
import { RSVP_LABEL, type InviteCandidate, type InviteEvent, type OrganizerAttendee, type RsvpStatus } from "@/lib/calendar-invite-types";
import { dayKey } from "@/lib/tz";

export function InviteDetails({ event, organizer, roster, rsvp, candidates }: {
  event: InviteEvent; organizer: boolean; roster: OrganizerAttendee[]; rsvp: RsvpStatus | null; candidates: InviteCandidate[];
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const format = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: event.timezone });
  const when = event.openEnded ? format.format(new Date(event.startsAt)) : format.formatRange(new Date(event.startsAt), new Date(event.endsAt));
  if (editing) return <InviteEditor key={event.sequence} event={event} day={dayKey(event.startsAt, event.timezone)}
    timezone={event.timezone} candidates={candidates} draft={{ ids: roster.flatMap((row) => row.candidateId ? [row.candidateId] : []), emails: roster.flatMap((row) => row.email ? [row.email] : []) }}
    onSaved={() => { setEditing(false); router.refresh(); }} />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">{when} · {event.timezone}</p>
      {event.status === "cancelled" && <p className="flag">This invitation was cancelled.</p>}
      {event.location && <p className="break-words text-sm"><strong>Location</strong> · {event.location}</p>}
      {event.description && <p className="whitespace-pre-wrap break-words text-sm">{event.description}</p>}
      {rsvp && event.status === "active" && <InviteRsvpButtons id={event.id} value={rsvp} />}
      {organizer && roster.length > 0 && <div className="space-y-1">
        <h3 className="eyebrow">Attendees</h3>
        <ul className="divide-y divide-border-subtle">
          {roster.map((row) => <li key={row.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="break-words">{row.name}</span>
            <span className={`tag ${row.rsvp === "accepted" ? "tag-v" : row.rsvp === "declined" ? "tag-u" : "tag-e"}`}>{RSVP_LABEL[row.rsvp]}</span>
          </li>)}
        </ul>
      </div>}
      {organizer && event.status === "active" && <ShareInvite id={event.id} title={event.title} />}
      {organizer && event.status === "active" && (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" type="button" onClick={() => setEditing(true)} disabled={pending}>Edit invitation</Button>
          <Button variant="danger" type="button" disabled={pending} onClick={() => {
            if (!confirming) { setConfirming(true); return; }
            start(async () => {
              try {
                const result = await cancelInvite(event.id, event.sequence);
                if ("error" in result) setError(result.error);
                else router.refresh();
              } catch {
                setError("Couldn't cancel the invitation. Try again.");
              }
            });
          }}>{confirming ? "Confirm cancellation" : "Cancel invitation"}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
