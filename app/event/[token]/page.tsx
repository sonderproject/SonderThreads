import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, MapPin } from "lucide-react";
import { allowCalendarRsvp, sharedCalendarInvite, validRsvpToken } from "@/lib/calendar-invites";
import { CALENDAR_INVITE_SIGNUP } from "@/lib/calendar-invite-types";
import { googleEventUrl } from "@/lib/ics-invite";
import { requestNetwork } from "@/lib/event-download";
import { GuestInviteTime } from "@/app/invite/[token]/GuestInviteTime";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "You're invited", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * The page behind an invitation shared by text or any app (components/calendar/ShareInvite.tsx).
 * Anyone with the link sees the event and can add it to their own calendar; signing up is a small,
 * optional link. It never shows who else is invited.
 */
export default async function SharedEvent({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const allowed = await allowCalendarRsvp(await requestNetwork()).catch(() => false);
  const event = allowed && validRsvpToken(token) ? await sharedCalendarInvite(token).catch(() => null) : null;
  const active = event?.status === "active";

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col gap-4 px-4 pb-16 pt-12 sm:pt-20">
      <div className="space-y-2">
        <p className="eyebrow">{active ? "You're invited" : "Invitation"}</p>
        <h1 className="page-title break-words">{event?.title ?? "Invitation unavailable"}</h1>
      </div>
      {!allowed && <p className="flag" role="status">Too many attempts. Try again later.</p>}
      {event && !active && <p className="text-sm text-text-muted">This invitation was cancelled.</p>}
      {active && (
        <section className="card space-y-4 p-5">
          <GuestInviteTime start={event.startsAt} end={event.endsAt} organizerZone={event.timezone} openEnded={event.openEnded} />
          {event.location && (
            <p className="flex items-start gap-2 break-words text-sm">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" strokeWidth={1.5} aria-hidden /> {event.location}
            </p>
          )}
          {event.description && <p className="whitespace-pre-wrap break-words text-sm">{event.description}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <a href={`/event/${token}/ics`}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-dim">
              <CalendarPlus className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Add to my calendar
            </a>
            <a href={googleEventUrl(event)} rel="noreferrer"
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-semibold text-text hover:bg-bg-hover">
              Google Calendar
            </a>
          </div>
          <p className="text-xs text-text-muted">&quot;Add to my calendar&quot; works with iPhone, Mac and Outlook calendars.</p>
        </section>
      )}
      <div className="mt-6 flex flex-col items-center gap-2 text-center">
        <Link href="/?ref=calendar_invite" aria-label="Surfdesk" className="inline-flex items-center gap-2.5">
          <span className="brand-mark h-6 w-8" aria-hidden />
          <span className="font-display text-xs font-light uppercase tracking-[0.25em] text-text">Surfdesk</span>
        </Link>
        <p className="text-sm text-text-muted">Your whole day in one place: tasks, calendar, clients and notes.</p>
        <Link href={CALENDAR_INVITE_SIGNUP}
          className="inline-flex min-h-10 items-center gap-1 rounded-full border border-accent/40 px-4 text-sm font-semibold text-accent transition-colors hover:bg-accent-soft">
          Try it free →
        </Link>
      </div>
    </main>
  );
}
