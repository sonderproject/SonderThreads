import Link from "next/link";
import QRCode from "qrcode";
import { notFound } from "next/navigation";
import { query } from "@/lib/db/client";
import { getMembership } from "@/lib/org";
import { orgPlan } from "@/lib/org-plan";
import { appUrl } from "@/lib/email";
import { getTimeZone } from "@/lib/timezone";
import { shortDate } from "@/lib/team";
import { getTerms } from "@/lib/terms-server";
import { countNewReferrals } from "@/lib/referrals";
import { REFERRAL_LIMITS, REFERRAL_STATUSES, ensureProgram, monthCount, type ReferralStatus } from "@/lib/referrals-program";
import { acceptFriendReferral, declineFriendReferral, markRewardEarned, markRewardRedeemed, saveReferralProgram } from "@/lib/actions/friend-referrals";
import { ReferralsTabs } from "@/components/referrals/ReferralsTabs";
import { CrmSync } from "@/components/referrals/CrmSync";
import { CopyText } from "@/components/org/CopyText";
import { OfferFromLanding } from "@/components/referrals/OfferFromLanding";

export const dynamic = "force-dynamic";

const SAVED: Record<string, string> = {
  accepted: "Accepted and in People.",
  declined: "Declined. It stays in the list.",
  earned: "Reward earned.",
  redeemed: "Reward marked redeemed.",
  program: "Saved.",
};
const ERRORS: Record<string, string> = {
  gone: "That referral was already handled.",
  role: "Only Admins and Managers can change the program.",
  code: "Use 3–40 lowercase letters, numbers or dashes for the link name.",
  "code-taken": "That link name is taken. Try another.",
  "people-limit": "Your free trial's 25-person limit is reached. Add a card in Billing to add more people.",
};

const btn = "rounded-full border border-border px-3 py-1.5 text-sm font-medium text-text hover:bg-bg-hover";
const primary = "rounded-full bg-accent px-3 py-1.5 text-sm font-semibold text-bg hover:bg-accent-dim";

type Row = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  note: string | null;
  status: ReferralStatus;
  source: string;
  referrer_name: string | null;
  referrer_contact: string | null;
  advocate_id: string | null;
  advocate_name: string | null;
  referred_person_id: string | null;
  created_at: string;
  reward_earned_at: string | null;
  reward_redeemed_at: string | null;
};

/**
 * Surfdesk Referrals: friends sent by clients (Pipeline & rewards, Program & share, CRM sync), and
 * partner referrals on their own tab. Admins and Managers. Works on the free tier too.
 */
export default async function ReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; status?: string; saved?: string; error?: string; person?: string }>;
}) {
  const m = await getMembership();
  if (!m?.active || m.role === "case_manager") notFound();
  const isAdmin = m.role === "admin";
  const sp = await searchParams;
  const tab = sp.tab === "program" ? "program" : sp.tab === "crm" && isAdmin ? "crm" : "pipeline";
  const [program, plan, used, tz, terms, partners] = await Promise.all([
    ensureProgram(m.orgId, m.orgName, m.orgKind),
    orgPlan(m.orgId),
    monthCount(m.orgId),
    getTimeZone(),
    getTerms(),
    isAdmin ? countNewReferrals(m.orgId).catch(() => 0) : Promise.resolve(0),
  ]);
  const business = plan === "business";
  const link = `${appUrl()}/r/${program.orgCode}`;
  const status = REFERRAL_STATUSES.some((s) => s.value === sp.status) ? (sp.status as ReferralStatus) : null;
  const rows =
    tab === "pipeline"
      ? await query<Row>(
          `select c.id, c.first_name, c.last_name, c.email, c.phone, c.note, c.status, c.source, c.referrer_name, c.referrer_contact,
                  c.advocate_person_id as advocate_id, a.display_name as advocate_name, c.referred_person_id,
                  c.created_at, c.reward_earned_at, c.reward_redeemed_at
             from customer_referrals c left join people a on a.id = c.advocate_person_id and a.deleted_at is null
            where c.org_id = $1 ${status ? "and c.status = $2" : ""}
            order by c.created_at desc limit 300`,
          status ? [m.orgId, status] : [m.orgId],
        )
      : [];
  const submittedCount = tab === "pipeline" ? rows.filter((r) => r.status === "submitted").length : 0;
  const [qrSvg, qrPng] =
    tab === "program"
      ? await Promise.all([
          QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }),
          QRCode.toDataURL(link, { margin: 2, width: 1200, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }),
        ])
      : ["", ""];
  const embed = `<a href="${link}" data-surfdesk-referral>Refer a friend</a>\n<script src="${appUrl()}/embed/referral.js" async></script>`;

  return (
    <div className="space-y-6">
      <ReferralsTabs current={tab} orgName={m.orgName} isAdmin={isAdmin} counts={{ pipeline: submittedCount || undefined, partners: partners || undefined }} />

      {!business && (
        <p className="flag text-sm">
          Free plan: {Math.min(used, REFERRAL_LIMITS.freePerMonth)} of {REFERRAL_LIMITS.freePerMonth} referrals this month
          {used >= REFERRAL_LIMITS.freePerMonth ? ". New referrals are paused until next month" : ""}.{" "}
          {isAdmin ? (
            <Link href="/billing" className="underline">
              Upgrade to Business
            </Link>
          ) : (
            "Business"
          )}{" "}
          for unlimited referrals, personal client links and CRM sync.
        </p>
      )}
      {sp.saved && SAVED[sp.saved] && (
        <p role="status" className="rounded-xl bg-accent-soft p-3 text-sm text-accent">
          {SAVED[sp.saved]}{" "}
          {sp.person && (
            <Link href={`/people/${sp.person}`} className="underline">
              Open their profile
            </Link>
          )}
        </p>
      )}
      {sp.error && ERRORS[sp.error] && <p className="flag text-sm">{ERRORS[sp.error]}</p>}

      {tab === "pipeline" && (
        <div className="space-y-4">
          <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5 text-sm">
            <Link href="/referrals" aria-current={!status ? "page" : undefined} className={`rounded-full border px-3 py-1 ${!status ? "border-accent bg-accent-soft text-accent" : "border-border text-text-muted hover:text-text"}`}>
              All
            </Link>
            {REFERRAL_STATUSES.map((s) => (
              <Link
                key={s.value}
                href={`/referrals?status=${s.value}`}
                aria-current={status === s.value ? "page" : undefined}
                className={`rounded-full border px-3 py-1 ${status === s.value ? "border-accent bg-accent-soft text-accent" : "border-border text-text-muted hover:text-text"}`}
              >
                {s.label}
              </Link>
            ))}
          </nav>
          {rows.length === 0 ? (
            <div className="card space-y-2 p-6 text-center">
              <p className="text-sm text-text-muted">{status ? "Nothing here." : "No referrals yet. Share your link to get the first one."}</p>
              {!status && (
                <Link href="/referrals?tab=program" className="text-sm text-accent hover:underline">
                  Get your link and QR code →
                </Link>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle card">
              {rows.map((r) => {
                const st = REFERRAL_STATUSES.find((s) => s.value === r.status)!;
                const by = r.advocate_name ?? r.referrer_name;
                return (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-text">
                        {r.referred_person_id ? (
                          <Link href={`/people/${r.referred_person_id}`} className="hover:text-accent">
                            {[r.first_name, r.last_name].filter(Boolean).join(" ")}
                          </Link>
                        ) : (
                          [r.first_name, r.last_name].filter(Boolean).join(" ")
                        )}{" "}
                        <span className={`tag ml-1 ${st.tone}`}>{st.label}</span>
                      </p>
                      <p className="text-sm text-text-muted">{[r.email, r.phone].filter(Boolean).join(" · ")}</p>
                      <p className="text-xs text-text-faint">
                        {shortDate(r.created_at, tz)}
                        {by ? (
                          <>
                            {" "}
                            · referred by{" "}
                            {r.advocate_id ? (
                              <Link href={`/people/${r.advocate_id}`} className="hover:text-accent">
                                {by}
                              </Link>
                            ) : (
                              by
                            )}
                            {r.referrer_contact && !r.advocate_id ? ` (${r.referrer_contact})` : ""}
                          </>
                        ) : null}
                        {r.reward_earned_at ? ` · reward earned ${shortDate(r.reward_earned_at, tz)}` : ""}
                        {r.reward_redeemed_at ? ` · redeemed ${shortDate(r.reward_redeemed_at, tz)}` : ""}
                      </p>
                      {r.note && <p className="whitespace-pre-line text-sm text-text-muted">“{r.note}”</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {r.status === "submitted" && (
                        <>
                          <form action={acceptFriendReferral}>
                            <input type="hidden" name="id" value={r.id} />
                            <button className={primary}>Accept into People</button>
                          </form>
                          <form action={declineFriendReferral}>
                            <input type="hidden" name="id" value={r.id} />
                            <button className={btn}>Decline</button>
                          </form>
                        </>
                      )}
                      {r.status === "accepted" && (
                        <form action={markRewardEarned}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className={btn}>Mark reward earned</button>
                        </form>
                      )}
                      {r.status === "reward_earned" && (
                        <form action={markRewardRedeemed}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className={primary}>Mark reward redeemed</button>
                        </form>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {program.milestone === "first_visit" && (
            <p className="text-xs text-text-muted">
              Rewards are earned automatically when an accepted friend&apos;s first {terms.checkInLower} is logged.
            </p>
          )}
        </div>
      )}

      {tab === "program" && <OfferFromLanding />}
      {tab === "program" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <form action={saveReferralProgram} className="card space-y-4 p-5">
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" name="enabled" defaultChecked={program.enabled} />
              Referral link is on
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-text-muted">Headline</span>
              <input name="headline" defaultValue={program.headline} maxLength={120} className="input" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-text-muted">A few words about you (optional)</span>
              <textarea name="description" defaultValue={program.description ?? ""} maxLength={600} rows={3} className="input" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs text-text-muted">Your friend gets</span>
                <input name="referred_offer" defaultValue={program.referredOffer ?? ""} maxLength={80} placeholder="$20 off your first visit" className="input" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-text-muted">The client who referred them gets</span>
                <input name="referrer_reward" defaultValue={program.referrerReward ?? ""} maxLength={80} placeholder="$20 off your next visit" className="input" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-text-muted">The reward is earned</span>
              <select name="milestone" defaultValue={program.milestone} className="input">
                <option value="first_visit">Automatically, at the friend&apos;s first {terms.checkInLower}</option>
                <option value="manual">When I mark it</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-text-muted">Link name</span>
              <span className="flex items-center gap-1 text-sm text-text-muted">
                <span className="shrink-0">{appUrl().replace(/^https?:\/\//, "")}/r/</span>
                <input name="org_code" defaultValue={program.orgCode} maxLength={40} pattern="[a-z0-9][a-z0-9-]{2,39}" className="input font-mono text-xs" />
              </span>
              <span className="block text-xs text-text-faint">Changing it stops the old link and QR code.</span>
            </label>
            <label className={`flex items-start gap-2 text-sm ${business ? "text-text" : "text-text-faint"}`}>
              <input type="checkbox" name="show_branding" defaultChecked={program.showBranding || !business} disabled={!business} className="mt-1" />
              <span>
                Show &quot;Powered by Surfdesk&quot; on the page
                {!business && <span className="block text-xs">Always on with the free plan.</span>}
              </span>
            </label>
            {terms.audience !== "nonprofit" && (
              <p className="text-xs text-text-muted">
                Health and medical practices: rewards for patient referrals can be restricted (for example anti-kickback and fee-splitting rules).
                Check before offering one. Rewards are between you and your clients.
              </p>
            )}
            <button className={primary}>Save</button>
          </form>

          <aside className="space-y-4">
            <div className="card space-y-3 p-4">
              <p className="section-label">Your link</p>
              <CopyText value={link} />
              <a href={link} target="_blank" rel="noopener" className="text-sm text-accent hover:underline">
                Open the page →
              </a>
            </div>
            <div className="card space-y-3 p-4 text-center">
              <p className="section-label text-left">QR code</p>
              <div
                className="mx-auto w-48 rounded-xl bg-white p-2 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
                role="img"
                aria-label="QR code for your referral link"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
              <div className="flex flex-wrap justify-center gap-2">
                <a href={qrPng} download={`${program.orgCode}-referral-qr.png`} className={btn}>
                  PNG
                </a>
                <a href={`data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`} download={`${program.orgCode}-referral-qr.svg`} className={btn}>
                  SVG
                </a>
              </div>
              <p className="text-xs text-text-muted">Print it for your front desk, receipts or business cards.</p>
            </div>
            <div className="card space-y-2 p-4">
              <p className="section-label">Button for your website</p>
              <p className="text-xs text-text-muted">Paste this where you want a &quot;Refer a friend&quot; button. It opens your page in a new window.</p>
              <textarea readOnly value={embed} rows={3} className="input font-mono text-xs" aria-label="Website button code" />
            </div>
            {business ? (
              <p className="text-xs text-text-muted">Personal links for each client: open their profile and use &quot;Referral link &amp; rewards&quot;.</p>
            ) : null}
          </aside>
        </div>
      )}

      {tab === "crm" &&
        (business ? (
          <>
            <CrmSync
              webhookUrl={program.webhookUrl}
              includeContacts={program.webhookContacts}
              hasSecret={program.hasWebhookSecret}
              apiKeyHint={program.apiKeyHint}
              appUrl={appUrl()}
            />
            <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="text-sm text-text-muted">Every referral, with status and dates, as a spreadsheet.</p>
              <a href="/api/referrals/customers/export" className={btn}>
                Download CSV
              </a>
            </div>
          </>
        ) : (
          <div className="card space-y-2 p-6 text-center">
            <p className="font-display text-lg">Connect the CRM you already use</p>
            <p className="text-sm text-text-muted">Webhooks, the conversion API and CSV export come with Surfdesk Business.</p>
            <Link href="/billing" className={`${primary} inline-block`}>
              Upgrade to Business
            </Link>
          </div>
        ))}
    </div>
  );
}
