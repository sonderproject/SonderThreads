import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed link for the morning summary's Done / Tomorrow buttons (Dec 2, 2026). It names one task and one
 * person and expires after 36 hours, so tapping a button works straight from the notification, even
 * when the app is locked, and can never touch any other task. Signed with CRON_SECRET.
 */
const LIFETIME_MS = 36 * 3_600_000;

function sign(body: string): string {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("CRON_SECRET is not set");
  return createHmac("sha256", `push-task:${secret}`).update(body).digest("base64url");
}

export function makeTaskToken(userId: string, taskId: string, now = Date.now()): string {
  const body = `${userId}.${taskId}.${now + LIFETIME_MS}`;
  return `${body}.${sign(body)}`;
}

export function readTaskToken(token: string, now = Date.now()): { userId: string; taskId: string } | null {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 4) return null;
  const [userId, taskId, exp, mac] = parts;
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(userId) || !uuid.test(taskId) || !/^\d+$/.test(exp) || Number(exp) < now) return null;
  let expected: string;
  try {
    expected = sign(`${userId}.${taskId}.${exp}`);
  } catch {
    return null;
  }
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? { userId, taskId } : null;
}
