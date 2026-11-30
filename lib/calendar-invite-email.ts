import { createHash } from "node:crypto";
import { appUrl, EmailDeliveryError, escapeHtml, sendEmail } from "@/lib/email";
import { sendPushBatch } from "@/lib/notify/push";
import { googleInviteUrl, makeCalendarInviteIcs } from "@/lib/ics-invite";
import { CALENDAR_INVITE_SIGNUP } from "@/lib/calendar-invite-types";
import type { InviteDelivery } from "@/lib/calendar-invites";

export function calendarInviteEmail(delivery: InviteDelivery, guest: InviteDelivery["guests"][number]) {
  const url = `${appUrl()}/invite/${guest.token}`;
  const signup = appUrl() + CALENDAR_INVITE_SIGNUP;
  const links = guest.cancelled
    ? [["View Details", url]]
    : [["Accept", url + "?reply=accepted"], ["Decline", url + "?reply=declined"],
      ["Add to Google Calendar", googleInviteUrl(delivery.event)], ["View Details", url]];
  const subject = guest.cancelled ? "Calendar invitation cancelled" : delivery.event.sequence
    ? "Calendar invitation updated" : "New calendar invitation";
  const attribution = "Scheduled with Surfdesk — Organize your calendar, clients, and follow-ups in one place.";
  const method = guest.cancelled ? "CANCEL" : "REQUEST";
  return {
    to: guest.email,
    replyTo: delivery.organizerEmail,
    subject,
    text: [subject, ...links.map(([label, href]) => `${label}: ${href}`), "", attribution,
      `Sign up free with Surfdesk → ${signup}`].join("\n"),
    html: `<p>${subject}</p><p>${links.map(([label, href]) =>
      `<a href="${escapeHtml(href)}">${label}</a>`).join(" · ")}</p><p>${attribution} <a href="${escapeHtml(signup)}">Sign up free with Surfdesk →</a></p>`,
    attachments: [{ filename: "invite.ics", contentType: `text/calendar; method=${method}`,
      content: Buffer.from(makeCalendarInviteIcs(delivery.event, delivery.organizerEmail, guest.email, method)) }],
    privateContent: true,
    idempotencyKey: `calendar-${delivery.event.id}-${delivery.event.sequence}-${method}-${createHash("sha256").update(guest.token).digest("hex")}`,
  };
}

async function emailGuest(delivery: InviteDelivery, guest: InviteDelivery["guests"][number]): Promise<void> {
  const message = calendarInviteEmail(delivery, guest);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await sendEmail(message);
      return;
    } catch (err) {
      const permanent = err instanceof EmailDeliveryError && err.status < 500 && err.status !== 429;
      if (permanent || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1100 * (attempt + 1)));
    }
  }
}

export async function deliverCalendarInvite(delivery: InviteDelivery): Promise<void> {
  const pushes = sendPushBatch(delivery.notices.map(({ userId, title }) => ({
    userId, payload: { title, url: "/notifications" },
  })), true).catch(() => console.error("[calendar invites] A push notification failed."));
  for (let i = 0; i < delivery.guests.length; i += 2) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 1100));
    const outcomes = await Promise.allSettled(delivery.guests.slice(i, i + 2).map((guest) => emailGuest(delivery, guest)));
    if (outcomes.some((result) => result.status === "rejected")) console.error("[calendar invites] A guest email failed.");
  }
  await pushes;
}
