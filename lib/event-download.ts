import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { allowCalendarRsvp } from "@/lib/calendar-invites";
import { makeEventDownloadIcs } from "@/lib/ics-invite";
import type { InviteEvent } from "@/lib/calendar-invite-types";

/** The network a public request came from, for the shared rate limit. */
export async function requestNetwork(): Promise<string> {
  const h = await headers();
  return (h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "unknown").split(",")[0].trim();
}

/** "Add to Apple or Outlook calendar": a calendar file for an active event, rate limited like the invite pages. */
export async function eventDownload(load: () => Promise<(Pick<InviteEvent, "id" | "sequence" | "title" | "description" | "location" | "startsAt" | "endsAt" | "timezone" | "status">) | null>) {
  if (!(await allowCalendarRsvp(await requestNetwork()).catch(() => false))) {
    return new NextResponse("Too many requests. Try again later.", { status: 429 });
  }
  const event = await load().catch(() => null);
  if (!event || event.status !== "active") return new NextResponse("This invitation isn't available.", { status: 404 });
  return new NextResponse(makeEventDownloadIcs(event), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="invite.ics"',
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
