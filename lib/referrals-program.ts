import { createHash, randomBytes } from "node:crypto";
import { query, queryOne, transaction } from "@/lib/db/client";
import { orgPlan, type OrgPlan } from "@/lib/org-plan";
import { secondsSince, startStamp } from "@/lib/forms-intake";

/**
 * Surfdesk Referrals (Nov 30, 2026): an organization's customers send friends through a public
 * link (/r/<orgCode>) or a personal advocate link (/r/<orgCode>/<token>). Separate from partner
 * referrals (other agencies referring clients: the referrals table, /refer/<code>).
 *
 * Free tier (any organization, no card, even after its trial): 1 program, 10 referrals a calendar
 * month, link + QR, manual accept/redeem, badge always on. Business (paid, or the 14-day trial):
 * unlimited, advocate links, CRM webhooks, the conversion API, automations, optional badge.
 *
 * Plain server module (no request or React imports): public pages, the webhook job and tests use it.
 */
export const REFERRAL_LIMITS = {
  freePerMonth: 10,
  perNetworkPerHour: 5,
  perOrgPerDay: 300,
  minSeconds: 3,
} as const;

export type ReferralStatus = "submitted" | "accepted" | "reward_earned" | "reward_redeemed" | "declined";
export const REFERRAL_STATUSES: { value: ReferralStatus; label: string; tone: string }[] = [
  { value: "submitted", label: "Submitted", tone: "tag-e" },
  { value: "accepted", label: "Accepted", tone: "tag-n" },
  { value: "reward_earned", label: "Reward earned", tone: "tag-v" },
  { value: "reward_redeemed", label: "Reward redeemed", tone: "" },
  { value: "declined", label: "Declined", tone: "tag-u" },
];

export type Program = {
  id: string;
  orgId: string;
  orgCode: string;
  enabled: boolean;
  headline: string;
  description: string | null;
  referrerReward: string | null;
  referredOffer: string | null;
  milestone: "first_visit" | "manual";
  showBranding: boolean;
  webhookUrl: string | null;
  webhookContacts: boolean;
  hasWebhookSecret: boolean;
  apiKeyHint: string | null;
};

type ProgramRow = {
  id: string;
  org_id: string;
  org_code: string;
  enabled: boolean;
  headline: string;
  description: string | null;
  referrer_reward_label: string | null;
  referred_offer_label: string | null;
  milestone_type: "first_visit" | "manual";
  show_branding: boolean;
  webhook_url: string | null;
  webhook_contacts: boolean;
  webhook_secret: string | null;
  api_key_hint: string | null;
};

const PROGRAM_COLS = `id, org_id, org_code, enabled, headline, description, referrer_reward_label, referred_offer_label, milestone_type,
  show_branding, webhook_url, webhook_contacts, webhook_secret, api_key_hint`;

const toProgram = (r: ProgramRow): Program => ({
  id: r.id,
  orgId: r.org_id,
  orgCode: r.org_code,
  enabled: r.enabled,
  headline: r.headline,
  description: r.description,
  referrerReward: r.referrer_reward_label,
  referredOffer: r.referred_offer_label,
  milestone: r.milestone_type,
  showBranding: r.show_branding,
  webhookUrl: r.webhook_url,
  webhookContacts: r.webhook_contacts,
  hasWebhookSecret: Boolean(r.webhook_secret),
  apiKeyHint: r.api_key_hint,
});

export const ORG_CODE_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;
export const ADVOCATE_TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

/** "Ana's Salon & Spa" → "anas-salon-spa". */
export function slugFor(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return s.length >= 3 ? s : `team-${s || "x"}`.slice(0, 32);
}

export const newAdvocateToken = () => randomBytes(18).toString("base64url");
export const newSecret = (prefix: string) => `${prefix}${randomBytes(24).toString("base64url")}`;
export const hashKey = (key: string) => createHash("sha256").update(`referral-api:${key}`).digest("hex");
export const ipHashForReferral = (ip: string) => createHash("sha256").update(`referral:${ip}`).digest("hex");

export async function programForOrg(orgId: string): Promise<Program | null> {
  const r = await queryOne<ProgramRow>(`select ${PROGRAM_COLS} from referral_programs where org_id = $1`, [orgId]);
  return r ? toProgram(r) : null;
}

/** The organization's program, made on first use with a free link name based on its name. */
export async function ensureProgram(orgId: string, orgName: string, kind: "nonprofit" | "business"): Promise<Program> {
  const existing = await programForOrg(orgId);
  if (existing) return existing;
  const base = slugFor(orgName);
  for (let i = 0; i < 8; i++) {
    const code = i === 0 ? base : `${base.slice(0, 32)}-${randomBytes(2).toString("hex")}`;
    const row = await queryOne<ProgramRow>(
      `insert into referral_programs (org_id, org_code, headline, referrer_reward_label, referred_offer_label)
       values ($1, $2, $3, $4, $5) on conflict do nothing returning ${PROGRAM_COLS}`,
      [
        orgId,
        code,
        kind === "nonprofit" ? "Know someone we could help?" : "Give a friend a great first visit",
        kind === "nonprofit" ? null : "$20 off your next visit",
        kind === "nonprofit" ? null : "$20 off your first visit",
      ],
    );
    if (row) return toProgram(row);
    const again = await programForOrg(orgId); // made at the same moment by another request
    if (again) return again;
  }
  throw new Error("Couldn't make a referral link. Try again.");
}

/** What a public referral page may show: the program and the organization's public name, never secrets. */
export type PublicProgram = {
  id: string;
  orgId: string;
  orgName: string;
  hasLogo: boolean;
  headline: string;
  description: string | null;
  referrerReward: string | null;
  referredOffer: string | null;
  showBranding: boolean;
  plan: OrgPlan;
  /** Advocate link: only that the friend was sent by "one of our clients", plus their first name's initial at most. */
  advocate: { personId: string; firstInitial: string | null } | null;
};

export async function publicProgram(code: string, token?: string | null): Promise<PublicProgram | null> {
  if (!ORG_CODE_RE.test(code)) return null;
  const r = await queryOne<ProgramRow & { org_name: string; has_logo: boolean; suspended: boolean }>(
    `select g.id, g.org_id, g.org_code, g.enabled, g.headline, g.description, g.referrer_reward_label, g.referred_offer_label, g.milestone_type,
            g.show_branding, null::text as webhook_url, false as webhook_contacts, null::text as webhook_secret, null::text as api_key_hint,
            o.name as org_name, o.logo is not null as has_logo, o.suspended_at is not null as suspended
       from referral_programs g join organizations o on o.id = g.org_id
      where g.org_code = $1`,
    [code],
  );
  if (!r || !r.enabled || r.suspended) return null;
  const plan = await orgPlan(r.org_id);
  let advocate: PublicProgram["advocate"] = null;
  if (token) {
    // Advocate links are a Business feature; on the free tier the link still works, unattributed.
    if (ADVOCATE_TOKEN_RE.test(token) && plan === "business") {
      const a = await queryOne<{ person_id: string; first: string | null }>(
        `select a.person_id, left(p.first_name, 1) as first from referral_advocates a join people p on p.id = a.person_id and p.deleted_at is null
          where a.advocate_token = $1 and a.org_id = $2`,
        [token, r.org_id],
      );
      if (a) advocate = { personId: a.person_id, firstInitial: a.first ? a.first.toUpperCase() : null };
    }
  }
  return {
    id: r.id,
    orgId: r.org_id,
    orgName: r.org_name,
    hasLogo: r.has_logo,
    headline: r.headline,
    description: r.description,
    referrerReward: r.referrer_reward_label,
    referredOffer: r.referred_offer_label,
    // The free tier always shows the badge.
    showBranding: plan === "business" ? r.show_branding : true,
    plan,
    advocate,
  };
}

export async function monthCount(orgId: string): Promise<number> {
  const r = await queryOne<{ n: number }>(
    `select count(*)::int as n from customer_referrals where org_id = $1 and created_at >= date_trunc('month', now())`,
    [orgId],
  );
  return r?.n ?? 0;
}

export type SubmitInput = {
  code: string;
  token?: string | null;
  raw: Record<string, unknown>;
  ipHash: string;
  stamp: string;
  honeypot: string;
  /** False when the CAPTCHA check ran and failed (null when it isn't configured). */
  captchaOk: boolean | null;
  now?: number;
  notify?: (orgId: string) => Promise<void>;
};

export type SubmitResult =
  | { ok: true; referralId: string | null }
  | { ok: false; reason: "gone" | "full" | "busy" | "invalid" | "captcha"; errors?: Record<string, string> };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}$/i;

/** Checks a public referral's fields. The friend's first name and one way to reach them are required. */
export function validateReferral(raw: Record<string, unknown>) {
  const errors: Record<string, string> = {};
  const first = text(raw.first_name, 80);
  const last = text(raw.last_name, 80);
  const email = text(raw.email, 254).toLowerCase();
  const phone = text(raw.phone, 40);
  const referrer = text(raw.referrer_name, 120);
  const referrerContact = text(raw.referrer_contact, 200);
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 1000) : "";
  if (!first) errors.first_name = "Your friend's first name, please.";
  if (email && !EMAIL.test(email)) errors.email = "Enter a valid email.";
  const digits = phone.replace(/\D/g, "");
  if (phone && (digits.length < 7 || digits.length > 15)) errors.phone = "Enter a valid phone number.";
  if (!email && !phone) errors.email = "Add your friend's email or phone so they can be reached.";
  return {
    errors,
    values: { first, last: last || null, email: email || null, phone: phone || null, referrer: referrer || null, referrerContact: referrerContact || null, note: note || null },
  };
}

/**
 * A public referral: open check, bot trap, timing, rate limits, the free tier's monthly cap,
 * then the row. The limit checks and insert are serialized per network and program.
 * Bots get the normal thank-you and nothing is saved.
 */
export async function submitReferral(input: SubmitInput): Promise<SubmitResult> {
  const program = await publicProgram(input.code, input.token);
  if (!program) return { ok: false, reason: "gone" };
  const secs = secondsSince(`referral:${program.id}`, input.stamp, input.now);
  if (input.honeypot.trim() || secs === null || secs < REFERRAL_LIMITS.minSeconds) return { ok: true, referralId: null };
  if (input.captchaOk === false) return { ok: false, reason: "captcha" };

  const { errors, values } = validateReferral(input.raw);
  if (Object.keys(errors).length) return { ok: false, reason: "invalid", errors };

  const free = program.plan === "free";
  const result = await transaction<SubmitResult>(async (sql) => {
    // Acquire locks in the same order so submissions sharing either quota see
    // earlier committed rows before counting.
    await sql(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [`referral-network:${input.ipHash}`]);
    const locked = (await sql(
      `select id from referral_programs where id = $1 and enabled for update`,
      [program.id],
    )) as { rows: { id: string }[] };
    if (!locked.rows.length) return { ok: false, reason: "gone" };

    const counts = (await sql(
      `select (select count(*) from customer_referrals where ip_hash = $1 and created_at > now() - interval '1 hour')::int as ip,
              (select count(*) from customer_referrals where org_id = $2 and created_at > now() - interval '1 day')::int as day`,
      [input.ipHash, program.orgId],
    )) as { rows: { ip: number; day: number }[] };
    const [{ ip, day }] = counts.rows;
    if (ip >= REFERRAL_LIMITS.perNetworkPerHour || day >= REFERRAL_LIMITS.perOrgPerDay) return { ok: false, reason: "busy" };

    const inserted = (await sql(
      `insert into customer_referrals (org_id, program_id, advocate_person_id, referrer_name, referrer_contact, first_name, last_name, email, phone, note, source, ip_hash)
       select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
        where not $13 or (select count(*) from customer_referrals where org_id = $1 and created_at >= date_trunc('month', now())) < $14
       returning id`,
      [
        program.orgId,
        program.id,
        program.advocate?.personId ?? null,
        values.referrer,
        values.referrerContact,
        values.first,
        values.last,
        values.email,
        values.phone,
        values.note,
        program.advocate ? "advocate" : "link",
        input.ipHash,
        free,
        REFERRAL_LIMITS.freePerMonth,
      ],
    )) as { rows: { id: string }[] };
    const [row] = inserted.rows;
    if (!row) return { ok: false, reason: "full" };
    if (!free) {
      await sql(
        `insert into referral_webhook_events (org_id, referral_id, event)
         select $1, $2, 'referral.submitted' where exists (select 1 from referral_programs where org_id = $1 and webhook_url is not null)`,
        [program.orgId, row.id],
      );
    }
    return { ok: true, referralId: row.id };
  });

  if (!result.ok && result.reason === "full") await input.notify?.(program.orgId).catch(() => undefined);
  return result;
}

/** The signed start time for a referral page (same scheme as smart forms). */
export function referralStamp(programId: string, now = Date.now()): string {
  return startStamp(`referral:${programId}`, now);
}

/**
 * Marks a referral's reward earned from outside (the conversion API): by referral id, or the
 * friend's email or phone. Only that organization's accepted referrals change. Queues automations.
 */
export async function convertReferral(orgId: string, by: { referralId?: string | null; email?: string | null; phone?: string | null }): Promise<string[]> {
  const conds: string[] = [];
  const params: unknown[] = [orgId];
  if (by.referralId && /^[0-9a-f-]{36}$/i.test(by.referralId)) {
    params.push(by.referralId);
    conds.push(`c.id = $${params.length}`);
  }
  if (by.email) {
    params.push(by.email.trim().toLowerCase().slice(0, 254));
    conds.push(`lower(c.email) = $${params.length}`);
  }
  if (by.phone) {
    const digits = by.phone.replace(/\D/g, "").slice(-10);
    if (digits.length >= 7) {
      params.push(digits);
      conds.push(`right(regexp_replace(coalesce(c.phone, ''), '\\D', '', 'g'), 10) = $${params.length}`);
    }
  }
  if (!conds.length) return [];
  const rows = await query<{ id: string; referred_person_id: string | null; handled_by: string | null }>(
    `update customer_referrals c set status = 'reward_earned', reward_earned_at = now()
      where c.org_id = $1 and c.status in ('submitted', 'accepted') and (${conds.join(" or ")})
      returning c.id, c.referred_person_id, c.handled_by`,
    params,
  );
  for (const r of rows) {
    await query(`select queue_automation_event('referral_converted', coalesce($2::uuid, (select user_id from memberships where org_id = $1 and active and role = 'admin' limit 1)), $1, $3, $4)`, [
      orgId,
      r.handled_by,
      r.referred_person_id,
      r.id,
    ]).catch(() => undefined);
  }
  return rows.map((r) => r.id);
}
