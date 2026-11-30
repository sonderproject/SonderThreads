import { notFound, redirect } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { calendarInviteDetail } from "@/lib/calendar-invites";
import { getTimeZone } from "@/lib/timezone";
import { dayKey } from "@/lib/tz";

export default async function CalendarInviteLink({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, userId, tz] = await Promise.all([params, requireUserId(), getTimeZone()]);
  const detail = await calendarInviteDetail(userId, id);
  if (!detail) notFound();
  redirect(`/calendar?date=${dayKey(detail.event.startsAt, tz)}&invite=${id}`);
}
