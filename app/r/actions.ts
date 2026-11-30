"use server";

import { after } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { query, queryOne } from "@/lib/db/client";
import { verifyCaptcha } from "@/lib/captcha-verify";
import { logEvent } from "@/lib/events";
import { notify } from "@/lib/notify";
import { ADVOCATE_TOKEN_RE, ORG_CODE_RE, REFERRAL_LIMITS, ipHashForReferral, submitReferral } from "@/lib/referrals-program";
import { sendReferralWebhooks } from "@/lib/referral-webhook";

/** The free tier's 10 a month are used: the organization's Admins hear about it once per month (no client details). */
async function tellOrgOnce(orgId: string): Promise<void> {
  const key = `referrals.full:${orgId}:${new Date().toISOString().slice(0, 7)}`;
  if (await queryOne(`select 1 from app_events where kind = 'referrals.free_full' and meta->>'key' = $1`, [key])) return;
  await logEvent("referrals.free_full", "A free referral program reached its monthly limit", { meta: { key, org: orgId } });
  const admins = await query<{ user_id: string }>(`select user_id from memberships where org_id = $1 and active and role = 'admin'`, [orgId]);
  for (const a of admins) {
    await notify(a.user_id, {
      type: "referrals_full",
      title: `Your referral link reached ${REFERRAL_LIMITS.freePerMonth} referrals this month`,
      body: "New referrals are paused until next month. Upgrade to Business for unlimited referrals.",
      href: "/billing",
    }).catch(() => undefined);
  }
}

/**
 * A friend referral from /r/<code> or /r/<code>/<token>: no sign-in. Answers go straight to the
 * database, never into the URL, analytics or logs. Every check runs on the server (lib/referrals-program.ts).
 */
export async function sendFriendReferral(formData: FormData): Promise<void> {
  const code = (formData.get("__code")?.toString() ?? "").slice(0, 40);
  const token = (formData.get("__token")?.toString() ?? "").slice(0, 64) || null;
  if (!ORG_CODE_RE.test(code)) redirect("/");
  const base = `/r/${code}${token && ADVOCATE_TOKEN_RE.test(token) ? `/${token}` : ""}`;
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const raw: Record<string, unknown> = {};
  for (const k of ["first_name", "last_name", "email", "phone", "note", "referrer_name", "referrer_contact"]) raw[k] = formData.get(k)?.toString() ?? "";

  let result;
  try {
    result = await submitReferral({
      code,
      token,
      raw,
      ipHash: ipHashForReferral(ip),
      stamp: formData.get("__started")?.toString() ?? "",
      honeypot: formData.get("__website")?.toString() ?? "",
      captchaOk: await verifyCaptcha(formData.get("captcha_token")?.toString(), ip),
      notify: tellOrgOnce,
    });
  } catch (err) {
    console.error("[referrals] submit failed", err instanceof Error ? err.message : err);
    redirect(`${base}?error=busy`);
  }
  if (result.ok) {
    // Business webhooks go out right after the response when possible (the 5-minute job is the backup).
    after(() => sendReferralWebhooks({ limit: 5 }).then(() => undefined));
    redirect(`${base}?sent=1`);
  }
  if (result.reason === "invalid") {
    const field = Object.keys(result.errors ?? {})[0] ?? "first_name";
    redirect(`${base}?error=${field}`);
  }
  redirect(`${base}?error=${result.reason}`);
}
