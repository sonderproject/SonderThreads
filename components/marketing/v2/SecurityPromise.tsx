import Link from "next/link";
import { ArrowRight, Download, EyeOff, History, KeyRound, Lock, ShieldCheck, SlidersHorizontal, Users, type LucideIcon } from "lucide-react";

/**
 * Security as a selling point (owner's decision, Dec 2, 2026): one band per landing page, just before pricing,
 * with wording for each audience. Every point must be true in the code today (see /security and CLAUDE.md
 * "Security page and sign-in protection"); never claim HIPAA, SOC 2 or "certified".
 */
export type SecurityAudience = "home" | "business" | "nonprofit" | "individual";

type Point = { icon: LucideIcon; title: string; body: string };

const COPY: Record<SecurityAudience, { lead: string; accent: string; sub: string; points: Point[]; orgs: boolean }> = {
  home: {
    lead: "Private by design.",
    accent: "Built for people who hold sensitive details.",
    sub: "Your own notes, or the stories of the people your organization serves: Surfdesk protects all of it like it's ours, and never treats it as a product. Nonprofits get the extra controls their clients and funders expect.",
    orgs: true,
    points: [
      { icon: Lock, title: "Encrypted, always", body: "Every connection and every stored record is encrypted." },
      { icon: Users, title: "Sealed off from everyone else", body: "The database itself keeps each account's records apart. Your tasks stay private, even on a team." },
      { icon: KeyRound, title: "Only the right people get in", body: "Sign-in codes for the whole team, and an email whenever an account is used on a new device." },
      { icon: SlidersHorizontal, title: "You decide what leaves", body: "Switch smart features off and nothing goes to outside services. Members can't download client data unless you allow it." },
      { icon: History, title: "Activity log", body: "See who viewed, changed or downloaded a client record, and when." },
      { icon: EyeOff, title: "Never sold, never locked in", body: "No ads, no selling data. Export everything for your board or funder, or delete your account, any time." },
    ],
  },
  business: {
    lead: "Your customers' details",
    accent: "stay yours.",
    sub: "Customers trust you with their numbers, history and preferences. Surfdesk keeps that trust intact, with protection that's on from the first day.",
    orgs: true,
    points: [
      { icon: Lock, title: "Encrypted, always", body: "Every connection and every stored record is encrypted." },
      { icon: Users, title: "Your business, walled off", body: "The database itself keeps your records apart from every other business." },
      { icon: KeyRound, title: "Sign-in codes for the team", body: "Require a code for every staff member, with alerts when an account signs in somewhere new." },
      { icon: SlidersHorizontal, title: "You decide who sees what", body: "Roles for Admins, Managers and Members. Members can't download customer data unless you allow it." },
      { icon: History, title: "Activity log", body: "See who viewed, changed or downloaded customer records, and when." },
      { icon: EyeOff, title: "Never sold, never locked in", body: "No ads, no selling data. Export everything any time." },
    ],
  },
  nonprofit: {
    lead: "Your clients trust you with their stories.",
    accent: "We keep them safe.",
    sub: "The people you serve share things they don't share with anyone else. Surfdesk is built so that trust is never misplaced.",
    orgs: true,
    points: [
      { icon: Lock, title: "Encrypted, always", body: "Every connection and every stored record is encrypted." },
      { icon: Users, title: "Your organization, walled off", body: "The database itself keeps your clients' records apart from every other organization." },
      { icon: KeyRound, title: "Sign-in codes for the team", body: "Require a code for every staff member, with alerts when an account signs in somewhere new." },
      { icon: SlidersHorizontal, title: "You decide what leaves", body: "Switch smart features off and nothing goes to outside services. Members can't download client data unless you allow it." },
      { icon: History, title: "Activity log", body: "See who viewed, changed, downloaded or tagged a client record, and when." },
      { icon: EyeOff, title: "Never sold, never locked in", body: "No ads, no selling data. Export everything for your board or funder any time." },
    ],
  },
  individual: {
    lead: "Your notes are private.",
    accent: "Full stop.",
    sub: "What you write in Surfdesk is for you. It's protected from the moment you sign up, and it's never a product.",
    orgs: false,
    points: [
      { icon: EyeOff, title: "Never sold or used for ads", body: "We're paid by subscriptions, not by your data." },
      { icon: Lock, title: "Encrypted, always", body: "Every connection and every stored record is encrypted." },
      { icon: KeyRound, title: "Only you get in", body: "Add a sign-in code, and get an email whenever your account is used on a new device." },
      { icon: Download, title: "Yours to keep or delete", body: "Download everything any time, or delete your account and your data goes with it." },
    ],
  },
};

export function SecurityPromise({ audience, withHeading = true }: { audience: SecurityAudience; withHeading?: boolean }) {
  const c = COPY[audience];
  return (
    <div className="card relative overflow-hidden p-6 sm:p-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
        <div className="space-y-5">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <ShieldCheck className="h-6 w-6" strokeWidth={1.5} aria-hidden />
          </span>
          {withHeading && (
            <h3 className="font-display text-3xl font-light leading-[1.1] tracking-[-0.02em] sm:text-4xl">
              {c.lead} <span className="text-accent">{c.accent}</span>
            </h3>
          )}
          <p className="text-base leading-relaxed text-text-muted">{c.sub}</p>
          <Link href="/security" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
            See how we protect your data <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          </Link>
          {c.orgs && (
            <p className="text-xs leading-relaxed text-text-muted">
              Need our security details for your board, funder or IT team? Email{" "}
              <a href="mailto:support@thesurfdesk.app" className="text-accent hover:underline">
                support@thesurfdesk.app
              </a>
              .
            </p>
          )}
        </div>
        <ul className="grid gap-5 sm:grid-cols-2">
          {c.points.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              </span>
              <div className="space-y-1">
                <p className="font-semibold text-text">{title}</p>
                <p className="text-sm leading-relaxed text-text-muted">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
