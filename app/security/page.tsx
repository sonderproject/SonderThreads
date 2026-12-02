import Link from "next/link";
import type { Metadata } from "next";
import { Download, EyeOff, KeyRound, Lock, ShieldCheck, Users } from "lucide-react";
import { Faq, FinalCta, Hero, Section, Trust } from "@/components/marketing/landing/Kit";
import { LandingShell } from "@/components/marketing/landing/Shell";
import { landingHref } from "@/lib/landing";

/**
 * "Your data is safe" (Dec 2, 2026): the plain-English security page, linked from the landing navbar.
 * Every line here must be true in the code today. Never claim certifications we don't hold
 * (HIPAA compliant, SOC 2, "bank-level"). The legal detail stays on /privacy.
 */
const PAGE = "security" as const;
const TITLE = "Security & Privacy | Surfdesk";
const DESCRIPTION =
  "How Surfdesk keeps your information and your clients' information safe: encrypted, private by default, never sold, and always yours to download or delete.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/security" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/security", siteName: "Surfdesk", type: "website" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const START = landingHref("/get-started", PAGE);

const AT_A_GLANCE = [
  { icon: Lock, text: "Encrypted on the way and at rest" },
  { icon: EyeOff, text: "Never sold, never used for ads" },
  { icon: Users, text: "Each account sealed off from every other" },
  { icon: Download, text: "Download or delete everything, any time" },
];

const FAQS = [
  {
    q: "Who can see my information?",
    a: "You, and the people you choose. In a team, Admins decide what Members can see and download. Your own tasks stay private to you, even inside an organization. Our staff don't browse accounts.",
  },
  {
    q: "Do you sell my data or show ads?",
    a: "No. We don't sell or rent personal information, share it for advertising, or build ad profiles. Surfdesk is paid for by subscriptions, not by your data.",
  },
  {
    q: "What happens to my notes when the smart features read them?",
    a: "To turn notes into reminders and understand what you say, your words are sent to our AI providers (OpenAI and Anthropic). They don't train on it and delete it within 30 days. An organization's Admin can switch these features off, and then nothing leaves Surfdesk for them.",
  },
  {
    q: "Is Surfdesk HIPAA compliant?",
    a: "No. Surfdesk isn't set up for medical records, so please don't store diagnoses or treatment details in it. Teams with strict client-privacy rules (for example under VAWA or a grant agreement) can turn smart features off and require a sign-in code for everyone.",
  },
  {
    q: "What if I want to leave?",
    a: "Download everything as a backup file or spreadsheets from Settings, then delete your account there or on our public account-deletion page. Your data is yours.",
  },
];

export default function SecurityPage() {
  return (
    <LandingShell
      page={PAGE}
      title={TITLE}
      description={DESCRIPTION}
      crumb="Security"
      primary={{ href: START, label: "Get Started Free", short: "Get started" }}
      faqs={FAQS}
    >
      <Hero
        page={PAGE}
        eyebrow="Security & privacy"
        lead="Your information is safe here."
        accent="And it stays yours."
        sub="Surfdesk holds the details of your day and your clients' lives. We protect them like it: encrypted, private by default, and never sold."
        primary={{ href: START, label: "Get Started Free", cta: "hero_primary" }}
        secondary={{ href: "#protected", label: "How it's protected", cta: "hero_secondary" }}
        fine="Questions? support@thesurfdesk.app"
        aside={
          <div className="card space-y-4 p-5 sm:p-6">
            <p className="section-label">At a glance</p>
            <ul className="space-y-3">
              {AT_A_GLANCE.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm text-text">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                    <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>
        }
      />

      <Section id="protected" n="02" marker="How it's protected" title="Locked down" accent="by default.">
        <Trust
          items={[
            { title: "Encrypted everywhere", body: "Every connection uses HTTPS, and everything we store is encrypted at rest and backed up daily." },
            { title: "Sealed-off accounts", body: "The database itself checks who owns every record, so one account can never read another's." },
            { title: "Private tasks", body: "Your tasks are yours alone, even inside an organization. Team reports can only count them." },
            { title: "Passwords we never see", body: "Passwords are stored only as a one-way scrambled code, and wrong guesses are limited." },
            { title: "No tracking inside the app", body: "No advertising or third-party tracking cookies. Visitor analytics run on our public pages only." },
            { title: "Least access", body: "Payment details go straight to Stripe. We never see or store card numbers." },
          ]}
        />
      </Section>

      <Section n="03" marker="Signing in" title="Only you get in." accent="Even if a password leaks.">
        <Trust
          items={[
            { title: "Sign-in code", body: "Add a code from an authenticator app, so a password alone isn't enough." },
            { title: "New sign-in alerts", body: "We email you when your account is used on a new device, with one tap to sign out everywhere." },
            { title: "Auto-lock for teams", body: "Team accounts lock after 30 minutes of inactivity, so an open laptop isn't an open door." },
            { title: "Bot checks", body: "Sign-up, sign-in and password resets are protected against automated attacks." },
            { title: "Sign out everywhere", body: "Lost a phone? One button signs you out on every device." },
            { title: "Team-wide sign-in codes", body: "Admins can require a sign-in code for everyone on the team." },
          ]}
        />
      </Section>

      <Section n="04" marker="You're in control" title="Your rules," accent="your data.">
        <Trust
          items={[
            { title: "Admins set the limits", body: "Choose whether Members can download data or keep private contacts. Both start off." },
            { title: "Activity log", body: "Admins can see who exported, changed or tagged client records, and when." },
            { title: "Smart features switch", body: "Keep your team's notes and voice entirely inside Surfdesk with one switch." },
            { title: "Download everything", body: "Take a full backup or spreadsheets of your data whenever you like. Never locked in." },
            { title: "Delete for good", body: "Delete your account from Settings or our public account-deletion page." },
            { title: "Client data stays put", body: "Forms never put answers in links or notifications, and reports emailed out hold counts only." },
          ]}
        />
      </Section>

      <Section n="05" marker="Questions" title="Common questions." id="faq">
        <Faq items={FAQS} />
        <p className="text-sm text-text-muted">
          The full details are in our{" "}
          <Link href="/privacy" className="text-accent hover:underline">
            Privacy policy
          </Link>{" "}
          and{" "}
          <Link href="/terms" className="text-accent hover:underline">
            Terms of service
          </Link>
          . Found a security problem? Email support@thesurfdesk.app and we&apos;ll respond quickly.
        </p>
      </Section>

      <FinalCta
        page={PAGE}
        title="Organized and safe."
        accent="Try it free."
        body={["Start free, no card needed. Your data stays yours the whole time."]}
        primary={{ href: START, label: "Get Started Free", cta: "final_primary" }}
        fine="Works on any phone or computer"
        extra={<ShieldCheck className="mx-auto h-6 w-6 text-accent" strokeWidth={1.5} aria-hidden />}
      />
    </LandingShell>
  );
}
