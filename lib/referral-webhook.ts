import https from "node:https";
import net from "node:net";
import { createHmac } from "node:crypto";
import { query, queryOne } from "@/lib/db/client";
import { logEvent } from "@/lib/events";
import { orgPlan } from "@/lib/org-plan";
import { safeLookup } from "@/lib/calendar-fetch";

/**
 * Surfdesk Referrals → the organization's own CRM (Business, set by an Admin). JSON events signed
 * with HMAC-SHA256 in `X-Surfdesk-Signature: t=<unix>,v1=<hex of "t.body">`. Same safety rules as
 * outside calendar links (lib/calendar-fetch.ts): public HTTPS only, every resolved address checked
 * at connect time (no private networks or localhost), no redirects followed, 5-second timeout,
 * one retry. The friend's contact details are included only if the Admin opted in.
 */
const TIMEOUT_MS = 5000;

export class WebhookUrlError extends Error {}

/** A usable webhook address, or a WebhookUrlError saying why not. Checked again at connect time. */
export function normalizeWebhookUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new WebhookUrlError("Use a full https:// address.");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new WebhookUrlError("Use an https:// address without a user name or password.");
  if (url.port && url.port !== "443") throw new WebhookUrlError("Use the standard https port.");
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    throw new WebhookUrlError("That address isn't on the public internet.");
  }
  if (net.isIP(host.replace(/^\[|\]$/g, ""))) throw new WebhookUrlError("Use a host name, not a raw IP address.");
  if (url.toString().length > 500) throw new WebhookUrlError("That address is too long.");
  return url.toString();
}

export function signature(secret: string, body: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

function postOnce(url: string, body: string, sig: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        lookup: safeLookup,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "user-agent": "SurfdeskWebhooks/1.0",
          "x-surfdesk-signature": sig,
        },
      },
      (res) => {
        res.resume(); // the reply body is ignored; redirects are not followed
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** Sends one payload: up to 2 tries. Returns null when delivered, or why it failed. */
export async function deliver(rawUrl: string, secret: string, payload: unknown): Promise<string | null> {
  let url: string;
  try {
    url = normalizeWebhookUrl(rawUrl);
  } catch (err) {
    return err instanceof Error ? err.message : "Bad address";
  }
  const body = JSON.stringify(payload);
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const status = await postOnce(url, body, signature(secret, body));
      if (status >= 200 && status < 300) return null;
      last = `HTTP ${status}`;
    } catch (err) {
      last = err instanceof Error ? err.message.slice(0, 200) : "failed";
    }
  }
  return last;
}

type EventRow = { id: string; org_id: string; referral_id: string | null; event: string; attempts: number; claim_token: string };

/** The JSON for one event. Contact details only when the Admin chose to send them. */
async function payloadFor(ev: EventRow, includeContacts: boolean) {
  const r = ev.referral_id
    ? await queryOne<{
        id: string;
        status: string;
        source: string;
        first_name: string;
        last_name: string | null;
        email: string | null;
        phone: string | null;
        referrer_name: string | null;
        created_at: Date;
        reward_earned_at: Date | null;
      }>(
        `select id, status, source, first_name, last_name, email, phone, referrer_name, created_at, reward_earned_at
           from customer_referrals where id = $1 and org_id = $2`,
        [ev.referral_id, ev.org_id],
      )
    : null;
  const referral = r
    ? {
        id: r.id,
        status: r.status,
        source: r.source,
        created_at: new Date(r.created_at).toISOString(),
        reward_earned_at: r.reward_earned_at ? new Date(r.reward_earned_at).toISOString() : null,
        ...(includeContacts
          ? { friend: { first_name: r.first_name, last_name: r.last_name, email: r.email, phone: r.phone }, referred_by: r.referrer_name }
          : {}),
      }
    : ev.event === "referral.test"
      ? { id: "test", status: "submitted", source: "link", created_at: new Date().toISOString(), reward_earned_at: null }
      : null;
  return { id: ev.id, type: ev.event, created: Math.floor(Date.now() / 1000), data: { referral } };
}

/** Sends waiting webhook events (the 5-minute job, and right after a referral when possible). Never throws. */
export async function sendReferralWebhooks(opts: { orgId?: string; limit?: number } = {}): Promise<number> {
  let sent = 0;
  try {
    await query(
      `update referral_webhook_events
          set failed_at = now(), claim_token = null, last_error = coalesce(last_error, 'Delivery lease expired')
        where sent_at is null and failed_at is null and attempts >= 2 and available_at <= now()`,
    );
    for (let i = 0; i < (opts.limit ?? 50); i++) {
      // Claim immediately before sending so time spent on other events cannot
      // expire this lease. The token fences off writes from an expired worker.
      const ev = await queryOne<EventRow>(
        `update referral_webhook_events
            set attempts = attempts + 1, claim_token = gen_random_uuid(), available_at = now() + interval '2 minutes'
          where id = (select id from referral_webhook_events
                       where sent_at is null and failed_at is null and attempts < 2 and available_at <= now()
                         ${opts.orgId ? "and org_id = $1" : ""}
                       order by created_at, id limit 1 for update skip locked)
          returning id, org_id, referral_id, event, attempts, claim_token`,
        opts.orgId ? [opts.orgId] : [],
      );
      if (!ev) break;
      const p = await queryOne<{ webhook_url: string | null; webhook_secret: string | null; webhook_contacts: boolean }>(
        `select webhook_url, webhook_secret, webhook_contacts from referral_programs where org_id = $1`,
        [ev.org_id],
      );
      // Webhooks are a Business feature; a lapsed plan or a removed address drops the event.
      if (!p?.webhook_url || !p.webhook_secret || (await orgPlan(ev.org_id)) !== "business") {
        await query(
          `update referral_webhook_events set failed_at = now(), claim_token = null, last_error = 'webhook off'
            where id = $1 and claim_token = $2`,
          [ev.id, ev.claim_token],
        );
        continue;
      }
      const error = await deliver(p.webhook_url, p.webhook_secret, await payloadFor(ev, p.webhook_contacts));
      if (!error) {
        const completed = await queryOne(
          `update referral_webhook_events set sent_at = now(), claim_token = null, last_error = null
            where id = $1 and claim_token = $2 returning id`,
          [ev.id, ev.claim_token],
        );
        if (completed) sent++;
      } else {
        const completed = await queryOne(
          `update referral_webhook_events
              set last_error = $3, claim_token = null, available_at = now() + interval '1 minute',
                  failed_at = case when attempts >= 2 then now() end
            where id = $1 and claim_token = $2 returning id`,
          [ev.id, ev.claim_token, error],
        );
        if (completed && ev.attempts >= 2) await logEvent("referrals.webhook_failed", "A referral webhook couldn't be delivered", { level: "warn", meta: { org: ev.org_id, error } });
      }
    }
    // Keep the outbox small.
    await query(`delete from referral_webhook_events where created_at < now() - interval '30 days'`);
  } catch (err) {
    console.error("[referral webhooks]", err instanceof Error ? err.message : err);
  }
  return sent;
}
