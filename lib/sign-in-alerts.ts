import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { query, queryOne } from "@/lib/db/client";
import { appUrl, sendEmail } from "@/lib/email";
import { describeDevice } from "@/lib/device-name";

/**
 * New sign-in alerts (Dec 2, 2026). Each browser gets a random, long-lived device cookie; we keep only a
 * hash of it per account (`known_devices`, server-only). When an account signs in from a browser it has
 * never used, its owner gets an email naming the device, with a link to sign out everywhere. An account's
 * very first device (sign-up, or the first sign-in after this shipped) gets no email. At most 5 alerts a day.
 */
export const DEVICE_COOKIE = "sd_device";

export async function noteSignIn(userId: string, email: string): Promise<void> {
  try {
    const jar = await cookies();
    let device = jar.get(DEVICE_COOKIE)?.value ?? "";
    if (!/^[\w-]{43}$/.test(device)) {
      device = randomBytes(32).toString("base64url");
      jar.set(DEVICE_COOKIE, device, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 400 * 86_400,
      });
    }
    if (!(await shouldAlert(userId, device))) return;
    const name = describeDevice((await headers()).get("user-agent") ?? "");
    after(() => sendSignInAlert(userId, email, name).catch((err) => console.error("[auth] sign-in alert failed", err)));
  } catch (err) {
    // An alert problem never blocks signing in.
    console.error("[auth] noting sign-in failed", err instanceof Error ? err.message : err);
  }
}

/** Records this browser for the account; true when it's new and the account already had another one (at most 5 a day). */
export async function shouldAlert(userId: string, device: string): Promise<boolean> {
  const hash = createHash("sha256").update(`${userId}:${device}`).digest("hex");
  const row = await queryOne<{ is_new: boolean; others: number; today: number }>(
    `with up as (
       insert into known_devices (user_id, device_hash) values ($1, $2)
       on conflict (user_id, device_hash) do update set last_seen = now()
       returning (xmax = 0) as is_new
     )
     select (select is_new from up) as is_new,
            (select count(*) from known_devices where user_id = $1 and device_hash <> $2)::int as others,
            (select count(*) from known_devices where user_id = $1 and first_seen > now() - interval '24 hours')::int as today`,
    [userId, hash],
  );
  return Boolean(row?.is_new && row.others > 0 && row.today <= 5);
}

async function sendSignInAlert(userId: string, email: string, device: string): Promise<void> {
  const tz = (await queryOne<{ timezone: string | null }>(`select timezone from users where id = $1`, [userId]))?.timezone || "UTC";
  let when: string;
  try {
    when = new Date().toLocaleString("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" });
  } catch {
    when = new Date().toUTCString();
  }
  const link = `${appUrl()}/settings/security#sign-out-everywhere`;
  await sendEmail({
    to: email,
    subject: "New sign-in to your Surfdesk account",
    text: [
      "Your Surfdesk account was just signed in on a new device.",
      "",
      `Device: ${device}`,
      `When: ${when}`,
      "",
      "If this was you, there's nothing to do.",
      `If it wasn't, change your password and sign out everywhere: ${link}`,
      "",
      "Surfdesk",
    ].join("\n"),
    idempotencyKey: `sign-in-alert:${userId}:${Date.now() - (Date.now() % 60_000)}`,
  });
  await query(`delete from known_devices where last_seen < now() - interval '400 days'`).catch(() => undefined);
}
