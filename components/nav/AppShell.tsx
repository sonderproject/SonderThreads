"use client";

import { useTerms } from "@/components/TermsProvider";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/nav/ThemeToggle";
import { logout } from "@/app/login/actions";
import { MobileNav, OPEN_MORE_EVENT } from "@/components/nav/MobileNav";
import { Menu } from "lucide-react";
import { WakeOnReturn } from "@/components/nav/WakeOnReturn";
import { IdleSignOut } from "@/components/nav/IdleSignOut";
import { UndoProvider } from "@/components/ui/UndoToast";
import { SearchPalette, OPEN_SEARCH_EVENT } from "@/components/search/SearchPalette";
import type { Person } from "@/lib/types";
import { DirectoryProvider } from "@/components/command/Directory";
import { TeamProvider } from "@/components/messages/TeamContext";
import { BellIcon, DownloadIcon, SignOutIcon, UserIcon } from "@/components/ui/icons";
import { NavMenu } from "@/components/nav/NavMenu";
import { VoiceCapture } from "@/components/voice/VoiceCapture";
import { isActive, navModel, type NavTools } from "@/lib/nav";
import { NavIcon } from "@/components/nav/nav-icons";



export function AppShell({
  children,
  people = [],
  lists = [],
  notificationCount = 0,
  idleMinutes = 30,
  showTeam = false,
  showImpact = true,
  referralCount = null,
  messageCount = null,
  showOwner = false,
  business = false,
  canExport = true,
  tools,
}: {
  /** Business: which optional Workspace tools show (lib/workspace-tools.ts). */
  tools?: NavTools;
  /** Organization Members can't download data unless an Admin allows it (lib/member-policy.ts). */
  canExport?: boolean;
  /** Organization accounts (Business): Workspace menu with forms, automations and team tools (lib/plan.ts). */
  business?: boolean;
  /** Members of an organization get a Messages tab; the unread count (null = no tab). */
  messageCount?: number | null;
  /** The owner's master account gets a Command center tab (/owner). */
  showOwner?: boolean;
  /** Admins get a Referrals tab; the number waiting (null = no tab). */
  referralCount?: number | null;
  /** Case managers in an organization don't get reports. */
  showImpact?: boolean;
  /** Organization admins and supervisors get a Team tab. */
  showTeam?: boolean;
  children: React.ReactNode;
  /** Auto sign-out after this many idle minutes; null = stay signed in (Settings → Privacy & security). */
  idleMinutes?: number | null;
  notificationCount?: number;
  people?: Pick<Person, "id" | "display_name">[];
  lists?: { id: string; name: string }[];
}) {
  const terms = useTerms();
  const pathname = usePathname();
  const nav = navModel({ business, showImpact, showTeam, messageCount, referralCount, showOwner, tools, terms: { checkIns: terms.checkIns, impact: terms.impact } });

  return (
    <DirectoryProvider value={{ people, lists }}>
      <TeamProvider inOrg={messageCount !== null}>
      <UndoProvider>
        <WakeOnReturn />
        <IdleSignOut minutes={idleMinutes} />
        <div className="min-h-screen bg-bg">
          <header className="glass pt-safe sticky top-0 z-20 border-b">
            <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-6">
              <Link href="/" aria-label="Surfdesk home" title="Surfdesk" className="-ml-1 mr-6 flex shrink-0 items-center py-1 sm:-ml-2">
                <span className="brand-mark h-7 w-[37px]" aria-hidden />
              </Link>
              <div className="flex items-center">
                <div className="hidden items-center gap-2 sm:flex">
                  <nav className="flex items-center gap-0.5" aria-label="Main">
                    {nav.primary.map((item) => {
                      const on = isActive(pathname, item);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={on ? "page" : undefined}
                          title={item.label}
                          aria-label={item.label}
                          className={`flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm transition-colors lg:px-2 ${
                            on ? "bg-accent-soft font-medium text-accent" : "text-text-muted hover:bg-bg-hover hover:text-text"
                          }`}
                        >
                          <NavIcon href={item.href} />
                          <span className="hidden lg:inline">{item.label}</span>
                        </Link>
                      );
                    })}
                    <NavMenu label={nav.menu.label} items={nav.menu.items} badge={nav.menu.badge} />
                  </nav>
                  <VoiceCapture variant="header" />
                  <button
                    onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
                    title="Search (⌘K / Ctrl+K)"
                    className="ml-1 rounded-full border border-border px-2.5 py-1 tabular-nums text-xs text-text-muted transition-colors hover:border-accent hover:text-text"
                  >
                    ⌘K
                  </button>
                  {canExport && (
                    <a
                      href="/api/export"
                      title="Download a full backup of your data (JSON)"
                      aria-label="Download backup"
                      className="rounded-full p-2 text-text-muted transition-colors hover:bg-bg-hover hover:text-text"
                    >
                      <DownloadIcon />
                    </a>
                  )}
                  <ThemeToggle />
                  <Link
                    href="/settings"
                    title="Settings"
                    aria-label="Settings"
                    className="rounded-full p-2 text-text-muted transition-colors hover:bg-bg-hover hover:text-text"
                  >
                    <UserIcon />
                  </Link>
                  <form action={logout}>
                    <button
                      type="submit"
                      title="Sign out"
                      aria-label="Sign out"
                      className="rounded-full p-2 text-text-muted transition-colors hover:bg-bg-hover hover:text-text"
                    >
                      <SignOutIcon />
                    </button>
                  </form>
                </div>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event(OPEN_MORE_EVENT))}
                  aria-label="Menu"
                  title="Menu"
                  className="rounded-full p-2 text-text-muted transition-colors hover:bg-bg-hover hover:text-text sm:hidden"
                >
                  <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden />
                </button>
                {messageCount !== null && (
                  <Link
                    href="/messages"
                    title="Messages"
                    aria-label={messageCount ? `Messages (${messageCount} unread)` : "Messages"}
                    aria-current={pathname.startsWith("/messages") ? "page" : undefined}
                    className={`relative rounded-full p-2 transition-colors hover:bg-bg-hover sm:ml-1 ${
                      pathname.startsWith("/messages") ? "text-accent" : "text-text-muted hover:text-text"
                    }`}
                  >
                    <NavIcon href="/messages" className="h-[18px] w-[18px]" />
                    {messageCount > 0 && (
                      <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-urgent px-1 tabular-nums text-[10px] font-semibold leading-none text-bg-raised">
                        {messageCount > 99 ? "99+" : messageCount}
                      </span>
                    )}
                  </Link>
                )}
                <Link
                  href="/notifications"
                  title="Notifications"
                  aria-label={notificationCount ? `Notifications (${notificationCount})` : "Notifications"}
                  aria-current={pathname.startsWith("/notifications") ? "page" : undefined}
                  className={`relative -mr-1 rounded-full p-2 transition-colors hover:bg-bg-hover sm:ml-1 ${
                    pathname.startsWith("/notifications") ? "text-accent" : "text-text-muted hover:text-text"
                  }`}
                >
                  <BellIcon />
                  {notificationCount > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-urgent px-1 tabular-nums text-[10px] font-semibold leading-none text-bg-raised">
                      {notificationCount > 99 ? "99+" : notificationCount}
                    </span>
                  )}
                </Link>
              </div>
            </div>
            <div className="nav-glow" aria-hidden />
            <div className="nav-glow-line" aria-hidden />
          </header>
          <main className="pb-tabbar mx-auto max-w-4xl px-4 pt-5 sm:px-6 sm:py-6">{children}</main>
          <MobileNav people={people} showTeam={showTeam} showImpact={showImpact} referralCount={referralCount} messageCount={messageCount} showOwner={showOwner} business={business} canExport={canExport} tools={tools} />
          <SearchPalette />
        </div>
      </UndoProvider>
      </TeamProvider>
    </DirectoryProvider>
  );
}
