"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { query, queryOne } from "@/lib/db/client";
import { OWNER_UNLOCK_COOKIE } from "@/lib/auth";
import { appUrl, escapeHtml, sendEmail } from "@/lib/email";
import { logEvent } from "@/lib/events";
import { logOwnerAction, ownerEmails, requireOwnerIdentity } from "@/lib/owner";
import {
  UNLOCK_HOURS,
  WRONG_LIMIT,
  ownerPasscodeHash,
  passcodeProblem,
  resetToken,
  unlockToken,
  validResetToken,
} from "@/lib/owner-passcode";
import { hashPassword, verifyPassword } from "@/lib/session";

/*
 * Command-center passcode (/owner-unlock). Each action checks the owner's identity
 * itself (requireOwnerIdentity); nobody else can reach them.
 */

async function unlockDevice(userId: string, hash: string): Promise<void> {
  (await cookies()).set(OWNER_UNLOCK_COOKIE, unlockToken(userId, hash), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: UNLOCK_HOURS * 3600,
  });
}

async function savePasscode(userId: string, code: string): Promise<string> {
  const hash = await hashPassword(code);
  await query(
    `insert into user_settings (user_id, owner_passcode_hash) values ($1, $2)
     on conflict (user_id) do update set owner_passcode_hash = excluded.owner_passcode_hash, updated_at = now()`,
    [userId, hash],
  );
  return hash;
}

async function wrongTries(userId: string): Promise<number> {
  const row = await queryOne<{ n: number }>(
    `select count(*)::int as n from app_events where kind = 'owner.wrong_passcode' and meta->>'user' = $1 and created_at > now() - interval '15 minutes'`,
    [userId],
  );
  return row?.n ?? 0;
}

/** First time: create the passcode (only while none is set). */
export async function createOwnerPasscode(formData: FormData): Promise<void> {
  const { userId } = await requireOwnerIdentity();
  if (await ownerPasscodeHash(userId)) redirect("/owner-unlock");
  const code = formData.get("code")?.toString() ?? "";
  const problem = passcodeProblem(code, formData.get("confirm")?.toString() ?? "");
  if (problem) redirect(`/owner-unlock?error=${problem}`);
  const hash = await savePasscode(userId, code);
  await logOwnerAction("passcode_set", "Command center passcode created");
  await unlockDevice(userId, hash);
  redirect("/owner");
}

/** Enter the passcode to open the command center on this device. */
export async function unlockOwner(formData: FormData): Promise<void> {
  const { userId } = await requireOwnerIdentity();
  const hash = await ownerPasscodeHash(userId);
  if (!hash) redirect("/owner-unlock");
  if ((await wrongTries(userId)) >= WRONG_LIMIT) redirect("/owner-unlock?error=locked");
  const code = formData.get("code")?.toString() ?? "";
  if (!(await verifyPassword(code, hash))) {
    await logEvent("owner.wrong_passcode", "Wrong command center passcode", { level: "warn", meta: { user: userId } });
    await new Promise((r) => setTimeout(r, 1200)); // slow down guessing
    if ((await wrongTries(userId)) >= WRONG_LIMIT) {
      await logOwnerAction("passcode_locked", `Command center locked after ${WRONG_LIMIT} wrong passcodes`);
      redirect("/owner-unlock?error=locked");
    }
    redirect("/owner-unlock?error=wrong");
  }
  await unlockDevice(userId, hash);
  redirect("/owner");
}

/** Change it with the current passcode. Every other device is locked again. */
export async function changeOwnerPasscode(formData: FormData): Promise<void> {
  const { userId } = await requireOwnerIdentity();
  const hash = await ownerPasscodeHash(userId);
  if (!hash) redirect("/owner-unlock");
  if ((await wrongTries(userId)) >= WRONG_LIMIT) redirect("/owner-unlock?change=1&error=locked");
  if (!(await verifyPassword(formData.get("current")?.toString() ?? "", hash))) {
    await logEvent("owner.wrong_passcode", "Wrong command center passcode", { level: "warn", meta: { user: userId } });
    redirect("/owner-unlock?change=1&error=wrong");
  }
  const code = formData.get("code")?.toString() ?? "";
  const problem = passcodeProblem(code, formData.get("confirm")?.toString() ?? "");
  if (problem) redirect(`/owner-unlock?change=1&error=${problem}`);
  const next = await savePasscode(userId, code);
  await logOwnerAction("passcode_changed", "Command center passcode changed");
  await unlockDevice(userId, next);
  redirect("/owner?passcode=changed");
}

/** Forgot it: email a reset link (good for 30 minutes) to the owner's address. */
export async function sendOwnerPasscodeReset(): Promise<void> {
  const { userId } = await requireOwnerIdentity();
  const hash = await ownerPasscodeHash(userId);
  if (!hash) redirect("/owner-unlock");
  const sent = await queryOne<{ n: number }>(
    `select count(*)::int as n from app_events where kind = 'owner.passcode_reset_sent' and created_at > now() - interval '1 hour'`,
  );
  if ((sent?.n ?? 0) >= 3) redirect("/owner-unlock?error=reset-limit");
  const link = `${appUrl()}/owner-unlock?${new URLSearchParams({ reset: resetToken(userId, hash) })}`;
  const text = `Someone (hopefully you) asked to reset the Surfdesk command center passcode.\n\nSet a new one here (works for 30 minutes, on a device where you're signed in):\n${link}\n\nIf this wasn't you, ignore this email and change your password.`;
  const html = `<div style="font-family:Inter,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6">
<p>Someone (hopefully you) asked to reset the Surfdesk command center passcode.</p>
<p><a href="${escapeHtml(link)}">Set a new passcode</a> (works for 30 minutes, on a device where you're signed in).</p>
<p style="color:#6e5f4d;font-size:13px">If this wasn&#39;t you, ignore this email and change your password.</p></div>`;
  await Promise.all(ownerEmails().map((to) => sendEmail({ to, subject: "Reset your command center passcode", text, html })));
  await logEvent("owner.passcode_reset_sent", "Command center passcode reset link sent", { level: "warn", meta: { user: userId } });
  redirect("/owner-unlock?sent=1");
}

/** From the emailed link: set a new passcode. */
export async function resetOwnerPasscode(formData: FormData): Promise<void> {
  const { userId } = await requireOwnerIdentity();
  const token = formData.get("token")?.toString() ?? "";
  const hash = await ownerPasscodeHash(userId);
  if (!validResetToken(userId, token, hash)) redirect("/owner-unlock?error=reset-expired");
  const code = formData.get("code")?.toString() ?? "";
  const problem = passcodeProblem(code, formData.get("confirm")?.toString() ?? "");
  if (problem) redirect(`/owner-unlock?${new URLSearchParams({ reset: token, error: problem })}`);
  const next = await savePasscode(userId, code);
  await logOwnerAction("passcode_reset", "Command center passcode reset from the emailed link");
  await unlockDevice(userId, next);
  redirect("/owner?passcode=changed");
}

/** Lock the command center on this device now. */
export async function lockOwner(): Promise<void> {
  await requireOwnerIdentity();
  (await cookies()).delete(OWNER_UNLOCK_COOKIE);
  redirect("/settings");
}
