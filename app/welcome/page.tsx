import type { Metadata } from "next";
import { PlanCards } from "@/components/marketing/landing/PlanCards";
import { LandingShell } from "@/components/marketing/landing/Shell";
import { TrackedLink } from "@/components/marketing/landing/Track";
import { Aurora } from "@/components/marketing/v2/Decor";
import { AppFold } from "@/components/marketing/v2/AppFold";
import { InsightsShowcase } from "@/components/marketing/v2/InsightsShowcase";
import { ProductHero } from "@/components/marketing/v2/ProductHero";
import { PrivacyStrip } from "@/components/marketing/v2/PrivacyStrip";
import { TeamChat } from "@/components/marketing/v2/TeamChat";
import { StickyCta } from "@/components/marketing/v2/StickyCta";
import { TryIt } from "@/components/marketing/v2/TryIt";
import { SmartShowcase } from "@/components/marketing/v2/SmartShowcase";
import { Testimonials } from "@/components/marketing/landing/Testimonials";
import { talkHref } from "@/lib/talk";
import { landingHref } from "@/lib/landing";
import { SITE_DESCRIPTION, SITE_URL } from "@/lib/site";
import { INDIVIDUAL_CENTS, ORG_BASE_CENTS, SEAT_CENTS } from "@/lib/pricing";

/**
 * The homepage (Nov 23, 2026). Signed-out visitors to "/" are shown this page (middleware
 * rewrites to it), so "/" is the canonical address. Full-width sections alternate sand, white,
 * dark and a surf-blue close. Short on purpose (Dec 3, 2026, owner: say what it is at once): one-line
 * promise + the product, five apps folding into one, a working "try it now" command box (lib/try-it.ts),
 * three things it does for you, the Insights charts, team chat, quotes, pricing, close. Examples stay neutral
 * (any business or person, never one trade).
 */
export const metadata: Metadata = {
  title: { absolute: "Surfdesk | Tasks, Notes, Clients & Teams in One App" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: "Surfdesk", description: SITE_DESCRIPTION, url: "/", siteName: "Surfdesk", type: "website" },
  twitter: { card: "summary_large_image", title: "Surfdesk", description: SITE_DESCRIPTION },
};

/** Structured data for search engines: the app, its plans (from lib/pricing.ts), and who makes it. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: "Surfdesk",
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "Productivity / CRM",
      operatingSystem: "Web, iOS, Android",
      image: `${SITE_URL}/opengraph-image.png`,
      publisher: { "@id": "https://www.sonderproject.co/#organization" },
      offers: [
        { name: "Individual", price: INDIVIDUAL_CENTS / 100, description: "Per month. 7-day free trial, no card needed." },
        { name: "Business", price: SEAT_CENTS / 100, description: "Per user per month, 1-18 people. 14-day free trial, no card needed." },
        { name: "Organization", price: ORG_BASE_CENTS / 100, description: "Per month, 20 seats included. 14-day free trial, no card needed." },
      ].map((o) => ({ "@type": "Offer", priceCurrency: "USD", url: SITE_URL, ...o })),
    },
    {
      "@type": "Organization",
      "@id": "https://www.sonderproject.co/#organization",
      name: "Sonder Project",
      url: "https://www.sonderproject.co/",
      sameAs: ["https://www.instagram.com/sonderproject.co/"],
    },
  ],
};

/** The calendar in the hero shows today; refresh the page hourly. */
export const revalidate = 3600;

const PAGE = "home" as const;
const START = landingHref("/get-started", PAGE);
const SOLO = landingHref("/get-started/solo", PAGE);
const TEAM = landingHref("/get-started/org", PAGE);
const SALES = talkHref("home");

const WRAP = "relative mx-auto max-w-6xl px-4 sm:px-8";
const PRIMARY =
  "rounded-full bg-accent px-7 py-3.5 text-sm font-semibold text-bg shadow-sm ring-1 ring-inset ring-white/15 transition-colors hover:bg-accent-dim";
const SECONDARY = "rounded-full border border-border bg-bg-raised px-7 py-3.5 text-sm font-semibold text-text transition-colors hover:bg-bg-hover";

function H2({ children, accent }: { children: React.ReactNode; accent: string }) {
  return (
    <h2 className="max-w-3xl font-display text-4xl font-light leading-[1.08] tracking-[-0.02em] sm:text-5xl">
      {children} <span className="text-accent">{accent}</span>
    </h2>
  );
}

export default function WelcomePage() {
  return (
    <LandingShell
      page={PAGE}
      wide
      title="Surfdesk | Tasks, Notes, Clients & Teams in One App"
      description="Organize your tasks, notes, reminders, calendar, clients, and team in one simple workspace."
      primary={{ href: START, label: "Get Started Free", short: "Get started" }}
      after={<StickyCta page={PAGE} href={START} always />}
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }} />
      {/* 1. Hero (Dec 3, 2026): say what it is in one line, then show it. On phones the only button is
          the bar fixed at the bottom of the screen (StickyCta always), where the thumb already is. */}
      <section className="relative overflow-hidden">
        <Aurora />
        <div className="dots pointer-events-none absolute inset-0" aria-hidden />
        <div className={`${WRAP} space-y-8 pb-10 pt-8 text-center sm:space-y-10 sm:pb-12 sm:pt-16`}>
          <div className="mx-auto max-w-3xl space-y-4 sm:space-y-6">
            <h1 className="font-display text-[2.5rem] font-light leading-[1.05] tracking-[-0.03em] sm:text-7xl">
              The app that <span className="text-accent">runs your day.</span>
            </h1>
            <p className="mx-auto max-w-xl text-lg leading-relaxed text-text-muted sm:text-xl">
              Tasks, notes, calendar and clients in one place. Say it or type it, and it&apos;s organized.
            </p>
            <div className="hidden justify-center gap-3 sm:flex">
              <TrackedLink page={PAGE} cta="hero_primary" href={START} className={PRIMARY}>
                Start free
              </TrackedLink>
              <TrackedLink page={PAGE} cta="hero_try" href="#try" className={SECONDARY}>
                Try it now ↓
              </TrackedLink>
            </div>
            <p className="text-sm text-text-muted">Free trial · No card needed · Encrypted, never sold</p>
          </div>
          <ProductHero />
        </div>
      </section>

      {/* 1a. Five apps fold into one: what it replaces, at a glance. */}
      <AppFold />

      {/* 2. Try it now: the visitor uses the real command box before signing up. */}
      <section id="try" className="band relative scroll-mt-16 overflow-hidden">
        <Aurora tones={["var(--band-accent)", "var(--band-accent)", "var(--new)"]} strength={1.1} />
        <div className={`${WRAP} grid gap-8 py-12 sm:py-16 lg:grid-cols-[0.9fr_1.1fr] lg:items-start`}>
          <div className="space-y-4">
            <h2 className="font-display text-4xl font-light leading-tight tracking-[-0.02em] sm:text-5xl">
              Try it. <span style={{ color: "var(--band-accent)" }}>No sign-up.</span>
            </h2>
            <p className="max-w-md text-lg leading-relaxed" style={{ color: "var(--band-muted)" }}>
              Type it the way you&apos;d say it. Watch where it goes.
            </p>
          </div>
          <TryIt page={PAGE} signupHref={START} />
        </div>
      </section>

      {/* 3. It does the busywork: notes that make their own reminders, learned shortcuts, appointments that log themselves. */}
      <section className="relative overflow-hidden">
        <div className={`${WRAP} space-y-6 py-12 sm:py-16`}>
          <H2 accent="so you don't have to.">It remembers the details</H2>
          <SmartShowcase audience="home" />
        </div>
      </section>

      {/* 3a. The app's real Insights/Impact charts with sample data. */}
      <section className="relative overflow-hidden">
        <Aurora tones={["var(--accent)", "var(--new)", "var(--warn)"]} strength={0.8} />
        <div className={`${WRAP} space-y-8 py-12 sm:py-16`}>
          <div className="space-y-4">
            <H2 accent="At a glance.">See how you&apos;re doing.</H2>
            <p className="max-w-2xl text-lg leading-relaxed text-text-muted">What you log turns into clear numbers. No spreadsheets.</p>
          </div>
          <InsightsShowcase page={PAGE} />
        </div>
      </section>

      {/* 3b. Team chat, for teams. */}
      <section className="relative overflow-hidden bg-accent-soft">
        <div className={`${WRAP} grid gap-8 py-12 sm:py-16 lg:grid-cols-[0.85fr_1.15fr] lg:items-center`}>
          <div className="space-y-4">
            <H2 accent="right next to the work.">Talk as a team,</H2>
            <p className="max-w-md text-lg leading-relaxed text-text-muted">Chats linked to the clients they&apos;re about. Private chats stay private.</p>
            <TrackedLink page={PAGE} cta="chat_team_trial" href={TEAM} className="hidden text-sm font-semibold text-accent hover:underline sm:inline-block">
              Start a free team trial →
            </TrackedLink>
          </div>
          <TeamChat />
        </div>
      </section>

      {/* 4. Proof: real quotes (lib/testimonials.ts). */}
      <section className="bg-bg-raised">
        <div className={`${WRAP} py-12 sm:py-16`}>
          <Testimonials />
        </div>
      </section>

      {/* 4a. Privacy (owner asked for it back, Dec 11, 2026; condensed the same day), lightly aimed at organizations; full story on /security. */}
      <section id="privacy" className="relative scroll-mt-20 overflow-hidden bg-accent-soft">
        <div className={`${WRAP} space-y-7 py-10 sm:py-12`}>
          <div className="space-y-2 text-center">
            <h2 className="font-display text-3xl font-light leading-tight tracking-[-0.02em] sm:text-4xl">
              Private by design. <span className="text-accent">Built for sensitive details.</span>
            </h2>
            <p className="mx-auto max-w-xl text-base text-text-muted">For your own notes, or the people your organization serves.</p>
          </div>
          <PrivacyStrip />
        </div>
      </section>

      {/* 5. Pricing. Full security story on /security. */}
      <section id="pricing" className="relative scroll-mt-20 overflow-hidden">
        <div className="dots pointer-events-none absolute inset-0" aria-hidden />
        <div className={`${WRAP} space-y-8 py-12 sm:py-16`}>
          <H2 accent="Try it free first.">Simple pricing.</H2>
          <PlanCards
            page={PAGE}
            plans={["individual", "team", "organization", "enterprise"]}
            featured="team"
            swipe
            hrefs={{
              individual: { href: SOLO, label: "Start your free trial" },
              team: { href: TEAM, label: "Start your team trial" },
              organization: { href: TEAM, label: "Start your team trial" },
              enterprise: { href: SALES, label: "Talk to us" },
            }}
          />
        </div>
      </section>

      {/* 6. Close: deep surf-blue band, one line and one button. */}
      <section className="cta-band relative overflow-hidden">
        <Aurora tones={["var(--cta-fg)", "var(--band-accent)", "var(--new)"]} strength={0.9} />
        <div className={`${WRAP} space-y-6 py-16 text-center sm:py-20`}>
          <h2 className="mx-auto max-w-3xl font-display text-5xl font-light leading-tight tracking-[-0.02em] sm:text-6xl">
            Make space for what matters.
          </h2>
          <div className="flex justify-center">
            <TrackedLink
              page={PAGE}
              cta="final_primary"
              href={START}
              className="cta-button block w-full max-w-xs rounded-full px-8 py-4 text-center text-base font-semibold shadow-lg transition-transform hover:-translate-y-0.5"
            >
              Start free
            </TrackedLink>
          </div>
          <p className="cta-muted text-sm">Free trial · No card needed · Cancel any time</p>
          <p className="cta-muted text-sm">
            Bringing Surfdesk to your organization?{" "}
            <TrackedLink page={PAGE} cta="final_talk" href={SALES} className="font-medium underline">
              Talk to us
            </TrackedLink>
          </p>
        </div>
      </section>
    </LandingShell>
  );
}
