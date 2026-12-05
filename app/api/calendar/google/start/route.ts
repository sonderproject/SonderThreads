import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readOnlyReason } from "@/lib/billing";
import { googleAuthUrl, googleCalendarConfigured } from "@/lib/calendar-connect";

export const dynamic = "force-dynamic";
const STATE_COOKIE = "sd_gcal_state";

/** "Connect Google Calendar": a plain link here, then on to Google's consent screen. */
export async function GET(request: Request) {
  const back = new URL(request.url).searchParams.get("from") === "calendar" ? "/calendar" : "/settings/calendar";
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!googleCalendarConfigured()) return NextResponse.redirect(new URL(`${back}?calendar=unavailable`, request.url));
  if (await readOnlyReason()) return NextResponse.redirect(new URL(`${back}?calendar=view-only`, request.url));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(googleAuthUrl(state));
  res.cookies.set(STATE_COOKIE, `${state}.${user.id}.${back === "/calendar" ? "c" : "s"}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/calendar/google",
    maxAge: 600,
  });
  return res;
}
