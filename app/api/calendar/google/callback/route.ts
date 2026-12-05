import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/session";
import { CalendarConnectError, finishGoogleConnect } from "@/lib/calendar-connect";
import { logEvent } from "@/lib/events";

export const dynamic = "force-dynamic";
const STATE_COOKIE = "sd_gcal_state";

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Google sends people back here after "Allow". Checks it's the same person and browser that started, then saves the connection. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const [state, userId, from] = (request.cookies.get(STATE_COOKIE)?.value ?? "").split(".");
  const back = from === "c" ? "/calendar" : "/settings/calendar";
  const done = (result: string) => {
    const res = NextResponse.redirect(new URL(`${back}?calendar=${result}`, request.url));
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/calendar/google" });
    return res;
  };
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (url.searchParams.get("error")) return done("cancelled");
  const code = url.searchParams.get("code");
  const given = url.searchParams.get("state") ?? "";
  if (!code || !state || !given || !same(state, given) || userId !== user.id) return done("expired");
  try {
    await finishGoogleConnect(user.id, code);
  } catch (err) {
    if (err instanceof CalendarConnectError && err.message === "missing-access") return done("missing-access");
    console.error("[calendar/google] connect failed", err instanceof Error ? err.message : err);
    return done("failed");
  }
  await logEvent("calendar.connected", "Connected Google Calendar", { meta: { provider: "google", userId: user.id } });
  return done("google");
}
