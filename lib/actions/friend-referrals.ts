"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { query, queryOne } from "@/lib/db/client";
import { actorQuery } from "@/lib/db/scope";
import { requireUserId } from "@/lib/current-user";
import { getMembership } from "@/lib/org";
import { orgPlan } from "@/lib/org-plan";
import { logEvent } from "@/lib/events";
import {
  ORG_CODE_RE,
  ensureProgram,
  hashKey,
  newAdvocateToken,
  newSecret,
  programForOrg,
} from "@/lib/referrals-program";
import { WebhookUrlError, normalizeWebhookUrl, sendReferralWebhooks } from "@/lib/referral-webhook";
import { isTrialLimitError } from "@/lib/trial-limits";
import { toActionResult, type ActionResult } from "@/lib/validation";

/*
 * Surfdesk Referrals in the app (lib/referrals-program.ts). Admins and Managers run the program and
 * the pipeline; CRM sync is Admins only and Business only. These keep working on the free tier
 * (after a trial, without a card), so they don't use the app-wide view-only check: the free tier's
 * limits are the monthly cap and the people limit the database already enforces.
 */
const BACK = "/referrals";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function manager() {
  const userId = await requireUserId();
  const m = await getMembership();
  if (!m?.active || (m.role !== "admin" && m.role !== "supervisor")) throw new Error("Only Admins and Managers can manage referrals.");
  return { userId, orgId: m.orgId, orgName: m.orgName, kind: m.orgKind, isAdmin: m.role === "admin" };
}

async function adminOnBusiness() {
  const s = await manager();
  if (!s.isAdmin) throw new Error("Only Admins can change CRM sync.");
  if ((await orgPlan(s.orgId)) !== "business") throw new Error("CRM sync is part of Surfdesk Business.");
  return s;
}

const clean = (v: FormDataEntryValue | null, max: number) => (v?.toString() ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function refresh() {
  revalidatePath("/referrals");
  revalidatePath("/people", "layout");
}

// ---- Program & share ----

/** Program & share: the offer, the page's words, the link name, on/off and (Business) the badge. */
export async function saveReferralProgram(formData: FormData): Promise<void> {
  let s;
  try {
    s = await manager();
  } catch {
    redirect(`${BACK}?tab=program&error=role`);
  }
  const program = await ensureProgram(s.orgId, s.orgName, s.kind);
  const business = (await orgPlan(s.orgId)) === "business";
  const code = clean(formData.get("org_code"), 40).toLowerCase();
  if (!ORG_CODE_RE.test(code)) redirect(`${BACK}?tab=program&error=code`);
  if (code !== program.orgCode && (await queryOne(`select 1 from referral_programs where org_code = $1`, [code]))) redirect(`${BACK}?tab=program&error=code-taken`);
  const headline = clean(formData.get("headline"), 120) || "Refer a friend";
  await actorQuery(
    s.userId,
    `update referral_programs set org_code = $2, enabled = $3, headline = $4, description = $5, referrer_reward_label = $6,
            referred_offer_label = $7, milestone_type = $8, show_branding = $9, updated_at = now()
      where org_id = $1`,
    [
      s.orgId,
      code,
      formData.get("enabled") === "on",
      headline,
      (formData.get("description")?.toString() ?? "").trim().slice(0, 600) || null,
      clean(formData.get("referrer_reward"), 80) || null,
      clean(formData.get("referred_offer"), 80) || null,
      formData.get("milestone") === "manual" ? "manual" : "first_visit",
      // The free tier always shows "Powered by Surfdesk".
      business ? formData.get("show_branding") === "on" : true,
    ],
  );
  refresh();
  redirect(`${BACK}?tab=program&saved=program`);
}

// ---- Pipeline & rewards ----

type Ref = { id: string; org_id: string; first_name: string; last_name: string | null; email: string | null; phone: string | null; note: string | null; status: string };

async function referralIn(orgId: string, id: string): Promise<Ref | null> {
  if (!UUID.test(id)) return null;
  return queryOne<Ref>(`select id, org_id, first_name, last_name, email, phone, note, status from customer_referrals where id = $1 and org_id = $2`, [id, orgId]);
}

/** Someone already in People with the same email or phone (the organization's own clients only). */
async function existingMatch(orgId: string, r: Ref): Promise<{ id: string; display_name: string } | null> {
  const digits = (r.phone ?? "").replace(/\D/g, "").slice(-10);
  return queryOne<{ id: string; display_name: string }>(
    `select id, display_name from people
      where org_id = $1 and deleted_at is null
        and (($2::text is not null and lower(email) = lower($2)) or ($3::text <> '' and length($3) >= 7 and right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = $3))
      order by last_activity_at desc limit 1`,
    [orgId, r.email, digits],
  );
}

/** Accept: links the friend to someone already in People (same email or phone), or adds them. */
export async function acceptFriendReferral(formData: FormData): Promise<void> {
  const s = await manager().catch(() => redirect(BACK));
  const r = await referralIn(s.orgId, formData.get("id")?.toString() ?? "");
  if (!r || r.status !== "submitted") redirect(`${BACK}?error=gone`);
  let personId = (await existingMatch(s.orgId, r))?.id ?? null;
  if (!personId) {
    try {
      const name = [r.first_name, r.last_name].filter(Boolean).join(" ");
      const p = await actorQuery<{ id: string }>(
        s.userId,
        `insert into people (user_id, first_name, last_name, display_name, email, phone, current_status)
         values ($1, $2, $3, $4, $5, $6, 'Referred by a client') returning id`,
        [s.userId, r.first_name, r.last_name, name, r.email, r.phone],
      );
      personId = p[0].id;
      if (r.note) {
        await query(`insert into notes (user_id, person_id, content, category) values ($1, $2, $3, 'referral')`, [s.userId, personId, `Referral note: ${r.note}`]);
      }
    } catch (err) {
      if (isTrialLimitError(err)) redirect(`${BACK}?error=people-limit`);
      throw err;
    }
  }
  await actorQuery(
    s.userId,
    `update customer_referrals set status = 'accepted', accepted_at = now(), referred_person_id = $3, handled_by = $2 where id = $1 and status = 'submitted'`,
    [r.id, s.userId, personId],
  );
  refresh();
  redirect(`${BACK}?saved=accepted&person=${personId}`);
}

export async function declineFriendReferral(formData: FormData): Promise<void> {
  const s = await manager().catch(() => redirect(BACK));
  const r = await referralIn(s.orgId, formData.get("id")?.toString() ?? "");
  if (!r || (r.status !== "submitted" && r.status !== "accepted")) redirect(`${BACK}?error=gone`);
  await actorQuery(s.userId, `update customer_referrals set status = 'declined', handled_by = $2 where id = $1`, [r.id, s.userId]);
  refresh();
  redirect(`${BACK}?saved=declined`);
}

/** For programs counted by hand (or before the first visit): reward earned now. Runs automations and the webhook. */
export async function markRewardEarned(formData: FormData): Promise<void> {
  const s = await manager().catch(() => redirect(BACK));
  const r = await referralIn(s.orgId, formData.get("id")?.toString() ?? "");
  if (!r || r.status !== "accepted") redirect(`${BACK}?error=gone`);
  const rows = await actorQuery<{ referred_person_id: string | null }>(
    s.userId,
    `update customer_referrals set status = 'reward_earned', reward_earned_at = now() where id = $1 and status = 'accepted' returning referred_person_id`,
    [r.id],
  );
  if (rows.length) {
    await query(`select queue_automation_event('referral_converted', $1, $2, $3, $4)`, [s.userId, s.orgId, rows[0].referred_person_id, r.id]);
    await query(
      `insert into referral_webhook_events (org_id, referral_id, event)
       select $1, $2, 'referral.reward_earned' where exists (select 1 from referral_programs where org_id = $1 and webhook_url is not null)`,
      [s.orgId, r.id],
    );
    await sendReferralWebhooks({ orgId: s.orgId, limit: 5 });
  }
  refresh();
  redirect(`${BACK}?saved=earned`);
}

/** The client got their reward. Written to the activity log (as a change to the referral). */
export async function markRewardRedeemed(formData: FormData): Promise<void> {
  const s = await manager().catch(() => redirect(BACK));
  const r = await referralIn(s.orgId, formData.get("id")?.toString() ?? "");
  if (!r || r.status !== "reward_earned") redirect(`${BACK}?error=gone`);
  await actorQuery(s.userId, `update customer_referrals set status = 'reward_redeemed', reward_redeemed_at = now() where id = $1 and status = 'reward_earned'`, [r.id]);
  refresh();
  const back = formData.get("back")?.toString();
  redirect(back && back.startsWith("/people/") ? back : `${BACK}?saved=redeemed`);
}

// ---- Personal advocate links (Business) ----

/** A client's personal link (/r/<code>/<token>). Admins and Managers for anyone; Members for clients they own. */
export async function advocateLink(personId: string): Promise<ActionResult<{ url: string }>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
    const m = await getMembership();
    if (!m?.active) throw new Error("Referral links are for organizations.");
    if ((await orgPlan(m.orgId)) !== "business") throw new Error("Personal referral links are part of Surfdesk Business.");
    const person = UUID.test(personId)
      ? await queryOne<{ user_id: string; org_id: string | null }>(`select user_id, org_id from people where id = $1 and deleted_at is null`, [personId])
      : null;
    if (!person || person.org_id !== m.orgId) throw new Error("That person isn't one of your organization's clients.");
    if (m.role === "case_manager" && person.user_id !== userId) throw new Error("Only the client's owner, a Manager or an Admin can make their link.");
    const program = await ensureProgram(m.orgId, m.orgName, m.orgKind);
    let row = await queryOne<{ advocate_token: string }>(`select advocate_token from referral_advocates where person_id = $1 and org_id = $2`, [personId, m.orgId]);
    if (!row) {
      const created = await actorQuery<{ advocate_token: string }>(
        userId,
        `insert into referral_advocates (org_id, person_id, advocate_token, created_by) values ($1, $2, $3, $4)
         on conflict (person_id) do nothing returning advocate_token`,
        [m.orgId, personId, newAdvocateToken(), userId],
      );
      row = created[0] ?? (await queryOne<{ advocate_token: string }>(`select advocate_token from referral_advocates where person_id = $1`, [personId]));
    }
    const base = process.env.APP_URL || "https://thesurfdesk.app";
    revalidatePath(`/people/${personId}`);
    return { url: `${base}/r/${program.orgCode}/${row!.advocate_token}` };
  });
}

// ---- CRM sync (Admins, Business) ----

/** Saves the webhook address (checked: public https only) and whether to include the friend's contact details. */
export async function saveReferralWebhook(params: { url: string; includeContacts: boolean }): Promise<ActionResult<{ secret: string | null }>> {
  return toActionResult(async () => {
    const s = await adminOnBusiness();
    await ensureProgram(s.orgId, s.orgName, s.kind);
    let url: string | null = null;
    if (params.url.trim()) {
      try {
        url = normalizeWebhookUrl(params.url);
      } catch (err) {
        throw new Error(err instanceof WebhookUrlError ? err.message : "That address can't be used.");
      }
    }
    const existing = await queryOne<{ webhook_secret: string | null }>(`select webhook_secret from referral_programs where org_id = $1`, [s.orgId]);
    const secret = url && !existing?.webhook_secret ? newSecret("whsec_") : null;
    await actorQuery(
      s.userId,
      `update referral_programs set webhook_url = $2, webhook_contacts = $3, webhook_secret = coalesce($4, webhook_secret), updated_at = now() where org_id = $1`,
      [s.orgId, url, url ? params.includeContacts : false, secret],
    );
    await logEvent("referrals.webhook_saved", url ? "Referral webhook set" : "Referral webhook removed", { meta: { org: s.orgId } });
    refresh();
    // A new signing secret is shown once.
    return { secret };
  });
}

/** A new signing secret (the old one stops working). Shown once. */
export async function rotateWebhookSecret(): Promise<ActionResult<{ secret: string }>> {
  return toActionResult(async () => {
    const s = await adminOnBusiness();
    const secret = newSecret("whsec_");
    await actorQuery(s.userId, `update referral_programs set webhook_secret = $2, updated_at = now() where org_id = $1`, [s.orgId, secret]);
    refresh();
    return { secret };
  });
}

/** Sends a test event right now and reports what happened. */
export async function sendTestWebhook(): Promise<ActionResult<{ delivered: boolean; error: string | null }>> {
  return toActionResult(async () => {
    const s = await adminOnBusiness();
    const p = await programForOrg(s.orgId);
    if (!p?.webhookUrl) throw new Error("Add a webhook address first.");
    const [ev] = await query<{ id: string }>(`insert into referral_webhook_events (org_id, event) values ($1, 'referral.test') returning id`, [s.orgId]);
    await sendReferralWebhooks({ orgId: s.orgId, limit: 5 });
    const r = await queryOne<{ sent_at: string | null; last_error: string | null }>(`select sent_at, last_error from referral_webhook_events where id = $1`, [ev.id]);
    return { delivered: Boolean(r?.sent_at), error: r?.sent_at ? null : (r?.last_error ?? "Not delivered") };
  });
}

/** A new API key for the conversion API. Only its hash is stored; it's shown once. */
export async function rotateReferralApiKey(): Promise<ActionResult<{ key: string }>> {
  return toActionResult(async () => {
    const s = await adminOnBusiness();
    await ensureProgram(s.orgId, s.orgName, s.kind);
    const key = newSecret("sdk_");
    await actorQuery(s.userId, `update referral_programs set api_key_hash = $2, api_key_hint = $3, updated_at = now() where org_id = $1`, [
      s.orgId,
      hashKey(key),
      `…${key.slice(-4)}`,
    ]);
    await logEvent("referrals.api_key", "Referral API key created or rotated", { meta: { org: s.orgId } });
    refresh();
    return { key };
  });
}

/** The offer a visitor designed on /referral-program (kept in their browser), applied after sign-up. */
export async function applyLandingOffer(params: { reward: string; offer: string }): Promise<ActionResult<null>> {
  return toActionResult(async () => {
    const s = await manager();
    await ensureProgram(s.orgId, s.orgName, s.kind);
    const reward = params.reward.replace(/\s+/g, " ").trim().slice(0, 80) || null;
    const offer = params.offer.replace(/\s+/g, " ").trim().slice(0, 80) || null;
    await actorQuery(s.userId, `update referral_programs set referrer_reward_label = $2, referred_offer_label = $3, updated_at = now() where org_id = $1`, [
      s.orgId,
      reward,
      offer,
    ]);
    refresh();
    return null;
  });
}
