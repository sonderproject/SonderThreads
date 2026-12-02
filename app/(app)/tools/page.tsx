import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserId } from "@/lib/current-user";
import { getMembership } from "@/lib/org";
import { getTerms } from "@/lib/terms-server";
import { paymentsEnabled } from "@/lib/payments";
import { toolShown, type ToolKey } from "@/lib/workspace-tools";
import { workspaceTools } from "@/lib/workspace-tools-server";
import { setToolShown } from "@/lib/actions/workspace-tools";

type Tool = { key: ToolKey; href: string; title: string; hint: string };
type Extra = { href: string; title: string; hint: string };

/**
 * All tools (Business): everything Surfdesk can do, in one place, so the Workspace menu can stay
 * short. Optional tools show in the menu once they're in use, or when turned on here.
 */
export default async function ToolsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const [userId, membership, terms, q] = await Promise.all([requireUserId(), getMembership(), getTerms(), searchParams]);
  if (!membership?.active) notFound();
  const manager = membership.role !== "case_manager";
  const { prefs, use } = await workspaceTools(userId, membership.orgId);

  const tools: Tool[] = [
    { key: "forms", href: "/forms", title: "Forms", hint: "Intake, sign-up and feedback forms with a link and QR code; new people can land in People for you." },
    { key: "automations", href: "/automations", title: "Automations", hint: "When something happens, Surfdesk makes the task, note or alert for you." },
    { key: "messages", href: "/messages", title: "Messages", hint: "Channels and private chats with your team, with clients tagged by name." },
    ...(membership.role === "admin"
      ? [{ key: "referrals" as const, href: "/referrals", title: "Referrals", hint: "Other agencies and partners send you clients through your referral link; you accept them in one tap." }]
      : []),
  ];
  const extras: Extra[] = manager
    ? [
        { href: "/settings/services", title: "Services", hint: "What you offer, with prices, for one-tap logging and revenue." },
        { href: "/settings/booking", title: "Booking link", hint: "Let people book a time with you." },
        { href: "/settings/programs", title: terms.programs, hint: "Group people and visits for reports." },
        { href: "/settings/fields", title: "Custom fields", hint: "Extra details you track on each person." },
        { href: "/settings/outcomes", title: "Outcomes & exits", hint: "Results people reach and why they leave." },
        ...(paymentsEnabled() ? [{ href: "/settings/payments", title: "Payments", hint: "Send a Stripe payment link for a visit." }] : []),
        { href: "/settings/calendar", title: "Calendar sync", hint: "See Surfdesk in Google, Apple or Outlook." },
      ]
    : [{ href: "/settings/calendar", title: "Calendar sync", hint: "See Surfdesk in Google, Apple or Outlook." }];

  return (
    <div className="max-w-2xl space-y-8">
      <div className="space-y-1">
        <h1 className="page-title">All tools</h1>
        <p className="text-sm text-text-muted">
          Everything Surfdesk can do. Your Workspace menu only shows what you use, so turn on what you need and the rest stays out of
          your way. Hiding a tool never deletes anything.
        </p>
      </div>

      <section className="space-y-3">
        <p className="eyebrow">Workspace menu</p>
        <ul className="space-y-2">
          {tools.map((t) => {
            const shown = toolShown(t.key, prefs, use);
            return (
              <li key={t.key} id={t.key} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex items-center gap-2 text-base text-text">
                    {t.title}
                    {use[t.key] && <span className="tag">In use</span>}
                    {q.saved === t.key && <span className="text-xs text-text-muted">{shown ? "Added to your menu" : "Hidden from your menu"}</span>}
                  </p>
                  <p className="text-sm text-text-muted">{t.hint}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Link href={t.href} className="rounded-full border border-border px-4 py-2 text-sm text-text hover:bg-bg-hover">
                    Open
                  </Link>
                  <form action={setToolShown}>
                    <input type="hidden" name="tool" value={t.key} />
                    <input type="hidden" name="shown" value={shown ? "0" : "1"} />
                    <button type="submit" className={shown ? "rounded-full border border-border px-4 py-2 text-sm text-text hover:bg-bg-hover" : "rounded-full bg-accent px-4 py-2 text-sm font-semibold text-bg hover:bg-accent-dim"}>
                      {shown ? "Hide from menu" : "Add to menu"}
                    </button>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3">
        <p className="eyebrow">Set up once, in Settings</p>
        <nav aria-label="Setup" className="card divide-y divide-border-subtle overflow-hidden">
          {extras.map((x) => (
            <Link key={x.href} href={x.href} className="flex items-center justify-between gap-3 p-4 hover:bg-bg-hover">
              <span className="min-w-0">
                <span className="block text-base text-text">{x.title}</span>
                <span className="block text-xs text-text-muted">{x.hint}</span>
              </span>
              <span className="text-lg text-text-faint" aria-hidden>
                ›
              </span>
            </Link>
          ))}
        </nav>
      </section>
    </div>
  );
}
