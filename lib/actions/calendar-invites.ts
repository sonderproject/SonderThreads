"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { assertCanWrite, ReadOnlyError } from "@/lib/billing";
import { isUuid } from "@/lib/ids";
import { isRsvpChoice } from "@/lib/calendar-invite-types";
import { deliverCalendarInvite } from "@/lib/calendar-invite-email";
import {
  allowCalendarRsvp, CalendarInviteError, cancelCalendarInvite, inviteShareToken, inviteWallTime, respondToInvite,
  saveCalendarInvite, saveGuestCalendarCopy, validRsvpToken,
} from "@/lib/calendar-invites";

function read(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function inviteError(err: unknown): { error: string } {
  if (err instanceof CalendarInviteError || err instanceof ReadOnlyError) return { error: err.message };
  console.error("[calendar invites] An action failed.");
  return { error: "Couldn't save the invitation. Try again." };
}

function refresh(inviteId: string) {
  revalidatePath("/calendar");
  revalidatePath(`/calendar/invites/${inviteId}`);
  revalidatePath("/notifications");
}

export async function saveInvite(form: FormData): Promise<{ id: string } | { error: string }> {
  const userId = await requireUserId();
  const inviteId = read(form, "inviteId");
  if (inviteId && !isUuid(inviteId)) return { error: "Invalid invitation." };
  const timezone = read(form, "timezone");
  const startsAt = inviteWallTime(read(form, "startsAt"), timezone);
  // No end time = open-ended: kept as one hour for calendars, shown as the start time only.
  const openEnded = !read(form, "endsAt");
  const endsAt = openEnded ? (startsAt ? new Date(Date.parse(startsAt) + 3_600_000).toISOString() : null) : inviteWallTime(read(form, "endsAt"), timezone);
  if (!startsAt || !endsAt) return { error: "Choose a valid time." };
  try {
    await assertCanWrite();
    const delivery = await saveCalendarInvite(userId, {
      title: read(form, "title"), description: read(form, "description") || null, location: read(form, "location") || null,
      startsAt, endsAt, timezone, openEnded, inviteId: inviteId || undefined,
      expectedSequence: Number(read(form, "sequence")),
      internalIds: form.getAll("internal_user").map(String), personIds: form.getAll("external_person").map(String),
      guestEmails: form.getAll("guest_email").map(String).filter(Boolean),
    });
    after(() => deliverCalendarInvite(delivery));
    refresh(delivery.event.id);
    return { id: delivery.event.id };
  } catch (err) {
    return inviteError(err);
  }
}

/** A link to send by text or any app: the event page with "add to calendar" and an optional sign-up. */
export async function shareInviteLink(id: string): Promise<{ url: string } | { error: string }> {
  const userId = await requireUserId();
  const token = await inviteShareToken(userId, id).catch(() => null);
  if (!token) return { error: "This invitation can't be shared." };
  const base = (process.env.APP_URL || "https://thesurfdesk.app").replace(/\/$/, "");
  return { url: `${base}/event/${token}` };
}

export async function cancelInvite(id: string, sequence: number): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  if (!isUuid(id) || !Number.isSafeInteger(sequence)) return { error: "Invalid invitation." };
  try {
    const delivery = await cancelCalendarInvite(userId, id, sequence);
    after(() => deliverCalendarInvite(delivery));
    refresh(id);
    return { ok: true };
  } catch (err) {
    return inviteError(err);
  }
}

export async function rsvpInternal(id: string, response: string): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  if (!isUuid(id) || !isRsvpChoice(response)) return { error: "Invalid invitation response." };
  try {
    if (!(await respondToInvite({ userId, inviteId: id }, response))) return { error: "This invitation is no longer open." };
    refresh(id);
    return { ok: true };
  } catch (err) {
    return inviteError(err);
  }
}

async function allowPublicAction(): Promise<boolean> {
  const h = await headers();
  const network = (h.get("x-vercel-forwarded-for") ?? h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "unknown").split(",")[0].trim();
  return allowCalendarRsvp(network).catch(() => false);
}

export async function rsvpExternal(token: string, form: FormData): Promise<void> {
  if (!validRsvpToken(token)) redirect("/");
  const path = `/invite/${token}`;
  if (!(await allowPublicAction())) redirect(path + "?error=busy");
  const response = read(form, "response");
  if (!isRsvpChoice(response)) redirect(path + "?error=response");
  const saved = await respondToInvite({ token }, response).catch(() => false);
  if (!saved) redirect(path + "?error=closed");
  revalidatePath("/calendar");
  revalidatePath("/notifications");
  redirect(path + "?saved=1");
}

export async function addGuestInviteToCalendar(token: string): Promise<void> {
  if (!validRsvpToken(token)) redirect("/");
  const userId = await requireUserId();
  if (!(await allowPublicAction())) redirect(`/invite/${token}?error=busy`);
  const id = await saveGuestCalendarCopy(userId, token).catch(() => null);
  if (!id) redirect(`/invite/${token}?error=closed`);
  refresh(id);
  redirect(`/calendar/invites/${id}`);
}
