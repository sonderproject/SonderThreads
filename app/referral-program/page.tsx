import type { Metadata } from "next";
import { Faq, FinalCta, Hero, Section } from "@/components/marketing/landing/Kit";
import { LandingShell } from "@/components/marketing/landing/Shell";
import { ReferralPreview } from "@/components/marketing/referrals/ReferralPreview";
import { landingHref } from "@/lib/landing";
import { REFERRAL_LIMITS } from "@/lib/referrals-program";

const PAGE = "referral-program" as const;
const TITLE = "Surfdesk Referrals | Free Referral Link & QR Code for Your Business";
const DESCRIPTION =
  "Launch a two-sided referral offer with a link and QR code in two minutes. Referred friends land in your client list or sync to your CRM. Free up to 10 referrals a month, no card needed.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/referral-program" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/referral-program", siteName: "Surfdesk", type: "website" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

// Organizations run referral programs: straight into the organization set-up, tagged with this page.
const START = landingHref("/get-started/org?ref=referral-program", PAGE);

const FAQS = [
  {
    q: "Is it really free?",
    a: `Yes. One referral program with up to ${REFERRAL_LIMITS.freePerMonth} referrals a month, your link and QR code, and tracking rewards by hand, free with no card. Every new account also gets 14 days of Business, so you can try the rest first.`,
  },
  {
    q: "What does Business add?",
    a: "Unlimited referrals, a personal referral link for each client (so rewards credit themselves), webhooks and an API for your CRM, automations when a referral converts, and the option to hide the Surfdesk badge. $19 per person per month.",
  },
  {
    q: "Do I have to move my clients into Surfdesk?",
    a: "No. Use Surfdesk as your client list, or keep the CRM you have: each referral can go to Zapier, Make or your own system the moment it arrives, and your CRM can tell Surfdesk when a referral turned into a sale.",
  },
  {
    q: "How do rewards get tracked?",
    a: "When you accept a referral, the friend is added to your client list. When their first visit is logged, the client who sent them earns their reward automatically, and you mark it redeemed when you hand it over.",
  },
  {
    q: "Can nonprofits use it?",
    a: "Yes. Programs use referrals to reach people who need them: a participant shares a link, the person they referred is added for follow-up, and nothing about the referrer is shown on the public page.",
  },
  {
    q: "Are there rules about referral rewards?",
    a: "Some industries limit them, especially health and medical practices (for example anti-kickback and fee-splitting rules). Rewards are between you and your clients; check what applies to you before offering one.",
  },
];

/** Surfdesk Referrals: the public page for the free referral link, QR code and CRM sync. */
export default function ReferralProgramPage() {
  return (
    <LandingShell
      page={PAGE}
      title={TITLE}
      description={DESCRIPTION}
      crumb="Surfdesk Referrals"
      primary={{ href: START, label: "Create your free referral link", short: "Start free" }}
      faqs={FAQS}
    >
      <Hero
        page={PAGE}
        eyebrow="Surfdesk Referrals"
        lead="Turn happy clients into"
        accent="your best marketing channel."
        sub="Launch a “Give $20, Get $20” referral link and QR code in two minutes. Every friend they send lands straight in your client list, or syncs to the CRM you already use."
        primary={{ href: START, label: "Create your free referral link", cta: "hero_primary" }}
        secondary={{ href: "#preview", label: "Design your offer", cta: "hero_secondary" }}
        fine={`Free up to ${REFERRAL_LIMITS.freePerMonth} referrals a month. No card needed.`}
        aside={
          <div className="card space-y-3 p-5 sm:p-6">
            <p className="section-label">What your clients see</p>
            <ul className="space-y-2 text-sm text-text-muted">
              <li>
                <strong className="text-text">A page with your offer.</strong> Your name, logo and “Give X, Get Y”.
              </li>
              <li>
                <strong className="text-text">A two-field form.</strong> Their friend&apos;s name and email or phone. Spam-protected.
              </li>
              <li>
                <strong className="text-text">A QR code for the counter.</strong> Print it on receipts, cards or the front desk.
              </li>
            </ul>
          </div>
        }
      />

      <section id="preview" className="band -mx-4 scroll-mt-20 rounded-none px-4 py-14 sm:-mx-8 sm:rounded-3xl sm:px-10 sm:py-16">
        <div className="mb-8 space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.25em]" style={{ color: "var(--band-accent)" }}>
            Customize &amp; preview
          </p>
          <h2 className="font-display text-3xl font-light leading-tight tracking-[-0.02em] sm:text-4xl">
            Type your offer. <span style={{ color: "var(--band-accent)" }}>Watch your page appear.</span>
          </h2>
        </div>
        <ReferralPreview page={PAGE} />
      </section>

      <Section n="02" marker="How it works" title="Three steps," accent="then it runs itself.">
        <ol className="grid gap-4 sm:grid-cols-3">
          {[
            { t: "Set your offer in 60 seconds", b: "What the friend gets, what your client gets, and your headline. Change it any time." },
            { t: "Share a link or print a QR code", b: "Text it, post it, put it on your website with one line of code, or tape the QR code to the counter." },
            { t: "Rewards track themselves", b: "Accept a referral and the friend is in your client list. Their first visit marks the reward earned; you mark it redeemed." },
          ].map((s, i) => (
            <li key={s.t} className="card space-y-2 p-5">
              <p className="font-display text-2xl text-accent tabular-nums">0{i + 1}</p>
              <p className="font-semibold text-text">{s.t}</p>
              <p className="text-sm leading-relaxed text-text-muted">{s.b}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section n="03" marker="Your tools" title="Use Surfdesk," accent="or connect the CRM you already use.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="card space-y-2 p-5">
            <p className="font-semibold text-text">All in one place</p>
            <p className="text-sm leading-relaxed text-text-muted">
              Referred friends become clients with their history, follow-ups, visits and reports, next to your tasks, calendar and notes. Nothing to
              stitch together.
            </p>
          </div>
          <div className="card space-y-2 p-5">
            <p className="font-semibold text-text">Or keep your CRM</p>
            <p className="text-sm leading-relaxed text-text-muted">
              Send each referral to HubSpot, Pipedrive, Jobber or Google Sheets through Zapier or Make, or straight to your own system with a signed
              webhook. Your CRM can mark a referral converted, and the reward follows. (Business plan.)
            </p>
          </div>
        </div>
      </Section>

      <Section n="04" marker="Price" title="Referral software," accent="without the referral-software bill.">
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-left text-xs text-text-muted">
                <th className="px-4 py-3 font-medium"> </th>
                <th className="px-4 py-3 font-medium">Surfdesk free</th>
                <th className="px-4 py-3 font-medium">Surfdesk Business</th>
                <th className="px-4 py-3 font-medium">Typical referral software</th>
              </tr>
            </thead>
            <tbody className="[&_td]:px-4 [&_td]:py-3 [&_tr]:border-b [&_tr]:border-border-subtle [&_tr:last-child]:border-0">
              <tr>
                <td className="text-text-muted">Price</td>
                <td className="font-medium text-text">$0</td>
                <td className="font-medium text-text">$19 per person / month</td>
                <td className="text-text-muted">Often $175–$250 a month to start</td>
              </tr>
              <tr>
                <td className="text-text-muted">Referrals</td>
                <td>{REFERRAL_LIMITS.freePerMonth} a month</td>
                <td>Unlimited</td>
                <td className="text-text-muted">Priced by participants</td>
              </tr>
              <tr>
                <td className="text-text-muted">Link, QR code, website button</td>
                <td>✓</td>
                <td>✓</td>
                <td className="text-text-muted">✓</td>
              </tr>
              <tr>
                <td className="text-text-muted">Personal link for each client</td>
                <td className="text-text-faint">–</td>
                <td>✓</td>
                <td className="text-text-muted">✓</td>
              </tr>
              <tr>
                <td className="text-text-muted">Client list, visits, follow-ups, reports</td>
                <td>✓</td>
                <td>✓</td>
                <td className="text-text-muted">Separate tools</td>
              </tr>
              <tr>
                <td className="text-text-muted">Webhooks and CRM API</td>
                <td className="text-text-faint">–</td>
                <td>✓</td>
                <td className="text-text-muted">✓ (often higher plans)</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-text-muted">
          For salons, gyms, coaches, trades, clinics and agencies, and for nonprofits growing a program by word of mouth. “Typical” prices are published
          starting prices of dedicated referral tools, November 2026.
        </p>
      </Section>

      <Section n="05" marker="Questions" title="Good to" accent="know.">
        <Faq items={FAQS} />
      </Section>

      <FinalCta
        page={PAGE}
        title="Your next client is"
        accent="one happy client away."
        body={["Set your offer, share your link, and let the rewards track themselves."]}
        primary={{ href: START, label: "Create your free referral link", cta: "final" }}
        fine={`Free up to ${REFERRAL_LIMITS.freePerMonth} referrals a month. No card needed.`}
      />
    </LandingShell>
  );
}
