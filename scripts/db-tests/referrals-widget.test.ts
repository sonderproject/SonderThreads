/**
 * Database test for Surfdesk Referrals (lib/referrals-program.ts, lib/referral-webhook.ts, the referrals
 * block in lib/db/schema.ts): cross-organization isolation, the free tier's 10-a-month cap, webhook
 * addresses that point inside a network, no personal details on public pages, and the reward earned
 * automatically when a referred friend's first visit is logged.
 * Runs against a THROWAWAY local Postgres only, never production:
 *   1. Start Postgres, create an empty database, run scripts/db-tests/supabase-stub.sql in it.
 *   2. POSTGRES_URL=postgresql://postgres@localhost:54329/st CRON_SECRET=test npx tsx --tsconfig tsconfig.json scripts/db-tests/referrals-widget.test.ts
 */
import { query, queryOne } from "@/lib/db/client";
import { asUser } from "@/lib/db/as-user";
import { orgPlan } from "@/lib/org-plan";
import {
  REFERRAL_LIMITS,
  convertReferral,
  ensureProgram,
  hashKey,
  ipHashForReferral,
  newAdvocateToken,
  publicProgram,
  referralStamp,
  submitReferral,
} from "@/lib/referrals-program";
import { deliver, normalizeWebhookUrl, sendReferralWebhooks, signature } from "@/lib/referral-webhook";
import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { mock } from "node:test";

let failures = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(detail)}`);
  if (!ok) failures++;
};
const u = (n: number) => `00000000-0000-0000-0000-0000000008${String(n).padStart(2, "0")}`;
const [SALON_ADMIN, SALON_MEMBER, OTHER_ADMIN, FREE_ADMIN] = [1, 2, 3, 4].map(u);
const fails = (p: Promise<unknown>) => p.then(() => null, (e) => e as Error);

let ip = 0;
const send = (code: string, programId: string, raw: Record<string, unknown>, extra: { token?: string; honeypot?: string; secondsAgo?: number; ipHash?: string } = {}) =>
  submitReferral({
    code,
    token: extra.token ?? null,
    raw,
    ipHash: extra.ipHash ?? ipHashForReferral(`10.9.0.${++ip}`),
    stamp: referralStamp(programId, Date.now() - (extra.secondsAgo ?? 20) * 1000),
    honeypot: extra.honeypot ?? "",
    captchaOk: null,
  });

async function main() {
  await query(`select 1`); // builds the schema
  for (const [i, id] of [SALON_ADMIN, SALON_MEMBER, OTHER_ADMIN, FREE_ADMIN].entries())
    await query(`insert into users (id, email, name) values ($1, $2, $3)`, [id, `rw${i}@t.dev`, `Staff ${i}`]);
  // A paying business, another paying business, and a free one (trial long over, no card).
  const [salon] = await query<{ id: string }>(`insert into organizations (name, kind) values ('Ana Salon', 'business') returning id`);
  const [other] = await query<{ id: string }>(`insert into organizations (name, kind) values ('Other Gym', 'business') returning id`);
  const [free] = await query<{ id: string }>(`insert into organizations (name, kind, created_at) values ('Free Barber', 'business', now() - interval '60 days') returning id`);
  await query(
    `insert into memberships (org_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'case_manager'), ($4, $5, 'admin'), ($6, $7, 'admin')`,
    [salon.id, SALON_ADMIN, SALON_MEMBER, other.id, OTHER_ADMIN, free.id, FREE_ADMIN],
  );
  for (const [o, i] of [[salon.id, 1], [other.id, 2]] as const)
    await query(`insert into billing_accounts (org_id, plan, status, stripe_customer_id, stripe_subscription_id) values ($1, 'org', 'active', $2, $3)`, [o, `cus_r${i}`, `sub_r${i}`]);

  check("a paying organization is on Business", (await orgPlan(salon.id)) === "business");
  check("an organization past its trial without a card is on the free tier", (await orgPlan(free.id)) === "free");

  const salonP = await ensureProgram(salon.id, "Ana Salon", "business");
  const otherP = await ensureProgram(other.id, "Other Gym", "business");
  const freeP = await ensureProgram(free.id, "Free Barber", "business");
  check("each organization gets its own link name", salonP.orgCode === "ana-salon" && otherP.orgCode === "other-gym" && freeP.orgCode === "free-barber", [salonP.orgCode, otherP.orgCode]);
  check("asking again returns the same program", (await ensureProgram(salon.id, "Ana Salon", "business")).id === salonP.id);

  // ---- Public page: no personal details ----
  const [jo] = await query<{ id: string }>(`insert into people (user_id, first_name, last_name, display_name, email, phone) values ($1, 'Jo', 'Rivera', 'Jo Rivera', 'jo@x.dev', '555-0101') returning id`, [SALON_MEMBER]);
  const token = newAdvocateToken();
  await query(`insert into referral_advocates (org_id, person_id, advocate_token) values ($1, $2, $3)`, [salon.id, jo.id, token]);
  const pub = await publicProgram(salonP.orgCode, token);
  const serialized = JSON.stringify(pub);
  check("an advocate link is recognized", pub?.advocate?.personId === jo.id, pub);
  check("the public page never carries the advocate's name, email or phone", !/Rivera|jo@x\.dev|555-0101|"Jo"/.test(serialized), serialized);
  check("…nor any secret", !/webhook|whsec|api_key|sdk_/i.test(serialized.replace(/"webhook[A-Za-z]*":null/g, "")), serialized);
  check("a token from another organization is ignored", (await publicProgram(otherP.orgCode, token))?.advocate === null);
  check("a made-up link shows nothing", (await publicProgram("no-such-place")) === null);
  check("a malformed code is rejected before any query", (await publicProgram("../../etc")) === null);

  // ---- Submissions and spam ----
  const good = { first_name: "Mia", last_name: "Lopez", email: "mia@x.dev", referrer_name: "Sam", referrer_contact: "sam@x.dev" };
  const viaAdvocate = await send(salonP.orgCode, salonP.id, good, { token });
  check("a referral through an advocate link is saved", viaAdvocate.ok && Boolean(viaAdvocate.referralId), viaAdvocate);
  const saved = await queryOne<{ advocate_person_id: string; source: string; org_id: string }>(`select advocate_person_id, source, org_id from customer_referrals where id = $1`, [
    viaAdvocate.ok ? viaAdvocate.referralId : null,
  ]);
  check("…credited to the advocate, in their organization", saved?.advocate_person_id === jo.id && saved.source === "advocate" && saved.org_id === salon.id, saved);
  const bot = await send(salonP.orgCode, salonP.id, good, { honeypot: "http://spam" });
  check("the bot trap shows thanks but saves nothing", bot.ok && bot.referralId === null);
  const fast = await send(salonP.orgCode, salonP.id, good, { secondsAgo: 1 });
  check("a too-fast submission saves nothing", fast.ok && fast.referralId === null);
  const noContact = await send(salonP.orgCode, salonP.id, { first_name: "Al" });
  check("a friend needs an email or phone", !noContact.ok && noContact.reason === "invalid");
  const sameIp = ipHashForReferral("10.9.9.9");
  let lastIp: Awaited<ReturnType<typeof send>> | null = null;
  for (let i = 0; i <= REFERRAL_LIMITS.perNetworkPerHour; i++) lastIp = await send(salonP.orgCode, salonP.id, { ...good, email: `n${i}@x.dev` }, { ipHash: sameIp });
  check(`one network is limited to ${REFERRAL_LIMITS.perNetworkPerHour} an hour`, lastIp !== null && !lastIp.ok && lastIp.reason === "busy", lastIp);
  const networkBurst = await Promise.all(Array.from({ length: 8 }, (_, i) => {
    const p = i % 2 ? salonP : otherP;
    return send(p.orgCode, p.id, good, { ipHash: "shared-network-burst" });
  }));
  check("concurrent requests across programs share the network quota",
    networkBurst.filter((r) => r.ok).length === REFERRAL_LIMITS.perNetworkPerHour);

  // ---- Free tier: 10 a month ----
  let freeLast: Awaited<ReturnType<typeof send>> | null = null;
  for (let i = 0; i < REFERRAL_LIMITS.freePerMonth - 1; i++) {
    freeLast = await send(freeP.orgCode, freeP.id, { first_name: `F${i}`, email: `f${i}@x.dev` });
    if (!freeLast.ok) break;
  }
  const monthlyBurst = await Promise.all(Array.from({ length: 6 }, () => send(freeP.orgCode, freeP.id, good)));
  check(`a free program accepts only ${REFERRAL_LIMITS.freePerMonth} referrals during a burst`,
    freeLast?.ok === true && monthlyBurst.filter((r) => r.ok).length === 1
      && monthlyBurst.filter((r) => !r.ok && r.reason === "full").length === 5);
  let told = 0;
  const over = await submitReferral({
    code: freeP.orgCode,
    raw: { first_name: "Eleven", email: "e11@x.dev" },
    ipHash: ipHashForReferral("10.8.8.8"),
    stamp: referralStamp(freeP.id, Date.now() - 20_000),
    honeypot: "",
    captchaOk: null,
    notify: async () => {
      told++;
    },
  });
  check("the 11th is refused politely (no crash)", !over.ok && over.reason === "full", over);
  check("…and the organization is told", told === 1);
  check("the free tier always shows the badge", (await publicProgram(freeP.orgCode))?.showBranding === true);
  check("advocate links don't credit anyone on the free tier", (await publicProgram(freeP.orgCode, token))?.advocate === null);
  check("a Business organization has no monthly cap", (await send(salonP.orgCode, salonP.id, { first_name: "Zed", email: "zed@x.dev" })).ok);
  const captchaFail = await submitReferral({ code: salonP.orgCode, raw: good, ipHash: "x", stamp: referralStamp(salonP.id, Date.now() - 20_000), honeypot: "", captchaOk: false });
  check("a failed CAPTCHA is refused", !captchaFail.ok && captchaFail.reason === "captcha");

  // ---- Isolation ----
  const otherRef = await send(otherP.orgCode, otherP.id, { first_name: "Theirs", email: "t@x.dev" });
  check("the other gym's referral is saved", otherRef.ok);
  const salonSees = await asUser(SALON_ADMIN, (q) => q<{ first_name: string }>(`select first_name from customer_referrals`));
  check("Admins read only their own organization's referrals", salonSees.length > 0 && !salonSees.some((r) => r.first_name === "Theirs"), salonSees.map((r) => r.first_name));
  check("Members can't read the referral pipeline through the API", (await asUser(SALON_MEMBER, (q) => q(`select id from customer_referrals`))).length === 0);
  check("programs (with secrets) are never readable through the API", (await asUser(SALON_ADMIN, (q) => q(`select * from referral_programs`))).length === 0);
  check("another organization can't see our advocate links", (await asUser(OTHER_ADMIN, (q) => q(`select id from referral_advocates where org_id = $1`, [salon.id]))).length === 0);
  const [stranger] = await query<{ id: string }>(`insert into people (user_id, first_name, display_name) values ($1, 'Stranger', 'Stranger') returning id`, [OTHER_ADMIN]);
  check("an advocate link can't point at another organization's client", (await fails(query(`insert into referral_advocates (org_id, person_id, advocate_token) values ($1, $2, $3)`, [salon.id, stranger.id, newAdvocateToken()]))) !== null);
  check("a referral can't be linked to another organization's person", (await fails(query(`update customer_referrals set referred_person_id = $2 where id = $1`, [saved ? viaAdvocate.ok && viaAdvocate.referralId : null, stranger.id]))) !== null);

  // ---- First visit → reward earned ----
  const referralId = viaAdvocate.ok ? viaAdvocate.referralId! : "";
  const [mia] = await query<{ id: string }>(`insert into people (user_id, first_name, display_name, email) values ($1, 'Mia', 'Mia Lopez', 'mia@x.dev') returning id`, [SALON_ADMIN]);
  await query(`update customer_referrals set status = 'accepted', accepted_at = now(), referred_person_id = $2, handled_by = $3 where id = $1`, [referralId, mia.id, SALON_ADMIN]);
  // Webhook and an automation listening, so the visit queues both.
  await query(`update referral_programs set webhook_url = 'https://hooks.example.com/x', webhook_secret = 'whsec_test' where id = $1`, [salonP.id]);
  await query(
    `insert into workflows (user_id, org_id, name, trigger, conditions, actions, enabled, enabled_at) values ($1, $2, 'Thank them', '{"type":"referral_converted"}', '[]', '[]', true, now() - interval '1 minute')`,
    [SALON_ADMIN, salon.id],
  ).catch((e) => console.log("(workflow insert skipped:", e.message, ")"));
  await query(`insert into check_ins (user_id, person_id, reason) values ($1, $2, 'Haircut')`, [SALON_ADMIN, mia.id]);
  const after = await queryOne<{ status: string; reward_earned_at: string | null }>(`select status, reward_earned_at from customer_referrals where id = $1`, [referralId]);
  check("logging the friend's first visit earns the reward", after?.status === "reward_earned" && after.reward_earned_at !== null, after);
  check("…queues the referral_converted automation", Boolean(await queryOne(`select 1 from automation_events where kind = 'referral_converted' and ref_id = $1`, [referralId])));
  check("…and the webhook", Boolean(await queryOne(`select 1 from referral_webhook_events where referral_id = $1 and event = 'referral.reward_earned'`, [referralId])));
  await query(`insert into check_ins (user_id, person_id, reason) values ($1, $2, 'Color')`, [SALON_ADMIN, mia.id]);
  check("a second visit changes nothing", (await queryOne<{ n: number }>(`select count(*)::int as n from referral_webhook_events where referral_id = $1`, [referralId]))?.n === 1);
  await query(`update referral_programs set milestone_type = 'manual' where id = $1`, [salonP.id]);
  const manualRef = await send(salonP.orgCode, salonP.id, { first_name: "Kai", email: "kai@x.dev" });
  const [kai] = await query<{ id: string }>(`insert into people (user_id, first_name, display_name) values ($1, 'Kai', 'Kai') returning id`, [SALON_ADMIN]);
  await query(`update customer_referrals set status = 'accepted', referred_person_id = $2 where id = $1`, [manualRef.ok ? manualRef.referralId : null, kai.id]);
  await query(`insert into check_ins (user_id, person_id) values ($1, $2)`, [SALON_ADMIN, kai.id]);
  check("with a manual program, a visit doesn't earn the reward", (await queryOne<{ status: string }>(`select status from customer_referrals where referred_person_id = $1`, [kai.id]))?.status === "accepted");

  // ---- Conversion API (by email), only within the key's organization ----
  await query(`update referral_programs set api_key_hash = $2 where id = $1`, [otherP.id, hashKey("sdk_other_key_000000000000")]);
  const crossed = await convertReferral(other.id, { email: "kai@x.dev" });
  check("the conversion API can't touch another organization's referral", crossed.length === 0);
  const converted = await convertReferral(salon.id, { email: "kai@x.dev" });
  check("…and converts its own", converted.length === 1);

  // ---- Webhook addresses: public https only ----
  for (const bad of ["http://hooks.example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://[::1]/x", "https://printer.local/x", "https://user:pw@hooks.example.com/x", "https://hooks.example.com:8443/x"]) {
    let refused = false;
    try {
      normalizeWebhookUrl(bad);
    } catch {
      refused = true;
    }
    check(`webhook address refused: ${bad}`, refused);
  }
  check("a normal https address is fine", normalizeWebhookUrl("https://hooks.zapier.com/hooks/catch/1/abc") === "https://hooks.zapier.com/hooks/catch/1/abc");
  const dnsTrick = await deliver("https://localtest.me/hook", "whsec_x", { a: 1 });
  check("a public name that resolves to a private address is refused at connect time", dnsTrick !== null, dnsTrick);
  const sig = signature("whsec_x", '{"a":1}', 1_700_000_000);
  check("signatures are HMAC-SHA256 of timestamp.body", sig === `t=1700000000,v1=${createHmac("sha256", "whsec_x").update('1700000000.{"a":1}').digest("hex")}`);

  await query(`update referral_programs set webhook_url = 'https://hooks.example.com/test', webhook_secret = 'test-secret' where id = $1`, [otherP.id]);
  await query(`insert into referral_webhook_events (org_id, event) values ($1, 'referral.test')`, [other.id]);
  let requests = 0;
  let started!: () => void;
  let release!: () => void;
  const sending = new Promise<void>((resolve) => { started = resolve; });
  const firstResponse = new Promise<void>((resolve) => { release = resolve; });
  const httpsRequest = mock.method(https, "request", ((_url: unknown, _options: unknown, onResponse: (response: unknown) => void) => {
    const request = Object.assign(new EventEmitter(), {
      end() {
        const respond = () => onResponse({ statusCode: 200, resume() {} });
        if (++requests === 1) {
          started();
          void firstResponse.then(respond);
        } else {
          respond();
        }
      },
    });
    return request;
  }) as typeof https.request);
  try {
    const first = sendReferralWebhooks({ orgId: other.id, limit: 1 });
    const actuallySending = await Promise.race([sending.then(() => true), first.then(() => false)]);
    const overlapping = await sendReferralWebhooks({ orgId: other.id, limit: 1 });
    release();
    check("overlapping workers deliver a claimed webhook once",
      actuallySending && (await first) === 1 && overlapping === 0 && requests === 1);
  } finally {
    release();
    httpsRequest.mock.restore();
  }

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
