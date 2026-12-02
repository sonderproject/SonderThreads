"use server";

import { query, queryOne } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { createSupabaseServer } from "@/lib/supabase/server";
import { passkeysEnabled, sessionIdOf } from "@/lib/passkeys";
import { noteSignIn } from "@/lib/sign-in-alerts";
import { logEvent } from "@/lib/events";
import { safeNextPath } from "@/lib/auth";

/**
 * Passkeys, done through our server (Dec 2, 2026): Supabase Auth issues each challenge and checks each answer;
 * the browser only runs the device prompt (lib/webauthn-browser.ts). Nothing biometric ever reaches us: the
 * device checks the face or fingerprint and signs the challenge.
 */
type Result<T> = { ok: true; data: T } | { ok: false; error: string };
type Json = Record<string, unknown>;

const FRIENDLY: Record<string, string> = {
  passkey_disabled: "Passkeys aren't switched on yet.",
  too_many_passkeys: "You already have the most passkeys allowed. Remove one first.",
  webauthn_credential_exists: "This device already has a passkey for your account.",
  webauthn_credential_not_found: "That passkey isn't linked to a Surfdesk account. Sign in with your password, then add it in Settings.",
  webauthn_challenge_expired: "That took too long. Try again.",
  webauthn_challenge_not_found: "That took too long. Try again.",
  webauthn_verification_failed: "Your device couldn't confirm it was you. Try again.",
  captcha_failed: "The security check didn't finish. Wait a moment and try again.",
  email_not_confirmed: "Confirm your email first, then sign in.",
  user_banned: "This account can't sign in.",
};
const friendly = (err: { code?: string; message?: string } | null | undefined, fallback: string) =>
  (err?.code && FRIENDLY[err.code]) || fallback;

/** Keeps users.passkey_count in step with Supabase (a passkey counts as the team's sign-in code). */
async function syncPasskeyCount(userId: string): Promise<number> {
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.passkey.list();
  const n = data?.length ?? 0;
  await query(`update users set passkey_count = $2 where id = $1`, [userId, n]);
  return n;
}

export async function listPasskeys(): Promise<Result<{ id: string; name: string; created: string; lastUsed: string | null }[]>> {
  if (!passkeysEnabled()) return { ok: false, error: FRIENDLY.passkey_disabled };
  await requireUserId();
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.passkey.list();
  if (error) return { ok: false, error: friendly(error, "Couldn't load your passkeys.") };
  return {
    ok: true,
    data: (data ?? []).map((p) => ({ id: p.id, name: p.friendly_name || "Passkey", created: p.created_at, lastUsed: p.last_used_at ?? null })),
  };
}

export async function startAddPasskey(): Promise<Result<{ challengeId: string; options: Json }>> {
  if (!passkeysEnabled()) return { ok: false, error: FRIENDLY.passkey_disabled };
  await requireUserId();
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.passkey.startRegistration();
  if (error || !data) return { ok: false, error: friendly(error, "Couldn't start adding a passkey.") };
  return { ok: true, data: { challengeId: data.challenge_id, options: data.options as unknown as Json } };
}

export async function finishAddPasskey(challengeId: string, credential: Json): Promise<Result<{ count: number }>> {
  if (!passkeysEnabled()) return { ok: false, error: FRIENDLY.passkey_disabled };
  const userId = await requireUserId();
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.passkey.verifyRegistration({ challengeId: String(challengeId), credential: credential as never });
  if (error) return { ok: false, error: friendly(error, "Couldn't add that passkey.") };
  await logEvent("auth.passkey_added", "Passkey added", { meta: { user: userId } }).catch(() => undefined);
  return { ok: true, data: { count: await syncPasskeyCount(userId) } };
}

export async function removePasskey(passkeyId: string): Promise<Result<{ count: number }>> {
  if (!passkeysEnabled()) return { ok: false, error: FRIENDLY.passkey_disabled };
  const userId = await requireUserId();
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.passkey.delete({ passkeyId: String(passkeyId) });
  if (error) return { ok: false, error: friendly(error, "Couldn't remove that passkey.") };
  return { ok: true, data: { count: await syncPasskeyCount(userId) } };
}

/** Sign-in step 1 (no account needed yet): a challenge for the device. Passes the bot-check token through. */
export async function startPasskeySignIn(captchaToken?: string): Promise<Result<{ challengeId: string; options: Json }>> {
  if (!passkeysEnabled()) return { ok: false, error: FRIENDLY.passkey_disabled };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.passkey.startAuthentication(captchaToken ? { options: { captchaToken } } : undefined);
  if (error || !data) return { ok: false, error: friendly(error, "Couldn't start passkey sign-in.") };
  return { ok: true, data: { challengeId: data.challenge_id, options: data.options as unknown as Json } };
}

/**
 * Sign-in step 2: Supabase checks the device's signature and starts the session (in cookies). A passkey
 * proves the device and the person, so it also stands in for the sign-in code: the session is recorded
 * in passkey_sessions, which lib/session.ts accepts in place of the authenticator-app step.
 */
export async function finishPasskeySignIn(challengeId: string, credential: Json, next?: string): Promise<Result<{ next: string }>> {
  if (!passkeysEnabled()) return { ok: false, error: FRIENDLY.passkey_disabled };
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.passkey.verifyAuthentication({ challengeId: String(challengeId), credential: credential as never });
  if (error || !data?.session || !data.user) return { ok: false, error: friendly(error, "Couldn't sign you in with that passkey.") };
  const user = data.user;
  const email = (user.email ?? "").toLowerCase();
  const sessionId = sessionIdOf(data.session.access_token);
  if (sessionId) {
    await query(`insert into passkey_sessions (session_id, user_id) values ($1, $2) on conflict do nothing`, [sessionId, user.id]);
  }
  const hasFactor = (user.factors ?? []).some((f) => f.status === "verified");
  await query(`update users set mfa_enabled = $1 where id = $2`, [hasFactor, user.id]).catch(() => undefined);
  await noteSignIn(user.id, email);
  await logEvent("auth.passkey_sign_in", "Signed in with a passkey", { email }).catch(() => undefined);
  if (Math.random() < 0.02) await query(`delete from passkey_sessions where created_at < now() - interval '45 days'`).catch(() => undefined);
  return { ok: true, data: { next: safeNextPath(next) } };
}

/** For the security page: does this account have a passkey yet (and are passkeys on at all)? */
export async function passkeyStatus(): Promise<{ enabled: boolean; count: number }> {
  if (!passkeysEnabled()) return { enabled: false, count: 0 };
  const userId = await requireUserId();
  const row = await queryOne<{ passkey_count: number }>(`select passkey_count from users where id = $1`, [userId]);
  return { enabled: true, count: row?.passkey_count ?? 0 };
}

/** A device refused a passkey: record why (error name and message only, no personal data) so it can be fixed. */
export async function reportPasskeyProblem(step: "add" | "sign-in", name: string, message: string, device: string): Promise<void> {
  await logEvent("auth.passkey_problem", `Passkey ${step} failed on ${String(device).slice(0, 60)}: ${String(name).slice(0, 40)}`, {
    level: "warn",
    meta: { step, name: String(name).slice(0, 40), message: String(message).slice(0, 200), device: String(device).slice(0, 60) },
  }).catch(() => undefined);
}
