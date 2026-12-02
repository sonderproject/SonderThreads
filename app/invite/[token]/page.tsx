import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { Button } from "@/components/ui/Button";
import { addGuestInviteToCalendar, rsvpExternal } from "@/lib/actions/calendar-invites";
import { allowCalendarRsvp, publicCalendarInvite, validRsvpToken } from "@/lib/calendar-invites";
import { CALENDAR_INVITE_SIGNUP, RSVP_CHOICES, RSVP_LABEL, isRsvpChoice } from "@/lib/calendar-invite-types";
import { googleEventUrl } from "@/lib/ics-invite";
import { getSessionUser } from "@/lib/session";
import { GuestInviteTime } from "./GuestInviteTime";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Calendar invitation", robots: { index: false, follow: false }, referrer: "no-referrer" };
const labels = { accepted: "Accept", tentative: "Maybe", declined: "Decline" };

export default async function GuestInvite({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ reply?: string; saved?: string; error?: string }>;
}) {
  const [{ token }, sp, h] = await Promise.all([params, searchParams, headers()]);
  const network = (h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "unknown").split(",")[0].trim();
  const allowed = await allowCalendarRsvp(network).catch(() => false);
  const event = allowed && validRsvpToken(token) ? await publicCalendarInvite(token).catch(() => null) : null;
  const active = event?.status === "active";
  const open = active && new Date(event.endsAt).getTime() > Date.now();
  const viewer = active ? await getSessionUser({ allowPendingCode: true }).catch(() => null) : null;
  const requested = isRsvpChoice(sp.reply) ? sp.reply : null;
  const notice = !allowed || sp.error === "busy" ? "Too many attempts. Try again later."
    : sp.error ? "The response could not be saved. Check that this invitation is still open." : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col gap-4 px-4 pb-16 pt-12 sm:pt-20">
      <div className="space-y-2">
        <p className="eyebrow">Surfdesk calendar invitation</p>
        <h1 className="page-title break-words">{event?.title ?? "Invitation unavailable"}</h1>
      </div>
      {notice && <p className="flag" role="status">{notice}</p>}
      {active && (
        <section className="card space-y-4 p-5">
          <GuestInviteTime start={event.startsAt} end={event.endsAt} organizerZone={event.timezone} openEnded={event.openEnded} />
          {event.location && <p className="break-words text-sm"><strong>Location</strong> · {event.location}</p>}
          {event.description && <p className="whitespace-pre-wrap break-words text-sm">{event.description}</p>}
          {sp.saved === "1" && event.rsvp !== "pending"
            ? <p role="status" className="font-medium text-accent">Response saved · {RSVP_LABEL[event.rsvp]}</p>
            : event.rsvp !== "pending" && <p className="text-sm text-text-muted">Your response · {RSVP_LABEL[event.rsvp]}</p>}
          {open && requested && <p className="text-sm">Confirm your response below.</p>}
          {open && <form action={rsvpExternal.bind(null, token)} className="flex flex-wrap gap-2">
            {RSVP_CHOICES.map((choice) => <Button className="min-h-11" key={choice} type="submit" name="response" value={choice}
              variant={choice === (requested ?? "accepted") ? "primary" : "ghost"}>{labels[choice]}</Button>)}
          </form>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a className="text-accent hover:underline" href={`/invite/${token}/ics`}>Add to Apple or Outlook calendar</a>
            <a className="text-accent hover:underline" href={googleEventUrl(event)} rel="noreferrer">Add to Google Calendar</a>
          </div>
          {viewer && <form action={addGuestInviteToCalendar.bind(null, token)}>
            <Button type="submit" variant="ghost" className="min-h-11">Add to my Surfdesk calendar</Button>
          </form>}
        </section>
      )}
      <section className="card space-y-2 p-5">
        <h2 className="section-title">Sign up with Surfdesk</h2>
        <p className="text-sm text-text-muted">Organize your calendar, clients, and follow-ups in one place.</p>
        <Link href={CALENDAR_INVITE_SIGNUP} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
          Sign up free with Surfdesk →
        </Link>
      </section>
    </main>
  );
}
