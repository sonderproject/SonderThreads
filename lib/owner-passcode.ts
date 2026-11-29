import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { queryOne } from "@/lib/db/client";
import { OWNER_UNLOCK_COOKIE } from "@/lib/auth";

/**
 * The owner's command-center passcode (owner's decision, Nov 29, 2026; replaces the 2FA
 * requirement). Stored as a scrypt hash in user_settings.owner_passcode_hash. Entering it
 * sets a signed cookie for this device for UNLOCK_HOURS. Every token is tied to the current
 * hash, so changing or resetting the passcode locks every device again.
 */
export const UNLOCK_HOURS = 12;
export const RESET_MINUTES = 30;
export const PASSCODE_MIN = 6;
export const WRONG_LIMIT = 5; // wrong tries per 15 minutes before entry locks

function secret(): string {
  return process.env.CRON_SECRET || (process.env.NODE_ENV === "production" ? "" : "dev-only");
}

function sign(kind: string, userId: string, exp: number, hash: string): string {
  return createHmac("sha256", secret()).update(`${kind}:${userId}:${exp}:${hash}`).digest("base64url");
}

function check(kind: string, userId: string, token: string | undefined, hash: string | null): boolean {
  if (!token || !hash || !secret()) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !sig) return false;
  const want = Buffer.from(sign(kind, userId, exp, hash));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function ownerPasscodeHash(userId: string): Promise<string | null> {
  const row = await queryOne<{ owner_passcode_hash: string | null }>(`select owner_passcode_hash from user_settings where user_id = $1`, [userId]);
  return row?.owner_passcode_hash ?? null;
}

export function unlockToken(userId: string, hash: string): string {
  const exp = Date.now() + UNLOCK_HOURS * 3_600_000;
  return `${exp}.${sign("owner-unlock", userId, exp, hash)}`;
}

export async function isOwnerUnlocked(userId: string, hash: string | null): Promise<boolean> {
  return check("owner-unlock", userId, (await cookies()).get(OWNER_UNLOCK_COOKIE)?.value, hash);
}

/** Emailed "forgot passcode" link token; stops working once the passcode changes. */
export function resetToken(userId: string, hash: string): string {
  const exp = Date.now() + RESET_MINUTES * 60_000;
  return `${exp}.${sign("owner-reset", userId, exp, hash)}`;
}

export function validResetToken(userId: string, token: string | undefined, hash: string | null): boolean {
  return check("owner-reset", userId, token, hash);
}

export function passcodeProblem(code: string, confirm: string): string | null {
  if (code.length < PASSCODE_MIN) return "short";
  if (code.length > 100) return "long";
  if (code !== confirm) return "match";
  return null;
}
