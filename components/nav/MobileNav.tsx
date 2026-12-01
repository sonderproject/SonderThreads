"use client";

import { isActive as navActive, navModel, type NavTools } from "@/lib/nav";

import { useTerms } from "@/components/TermsProvider";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { CommandBar } from "@/components/command/CommandBar";
import { QuickActions } from "@/components/command/QuickActions";
import { ThemeToggle } from "@/components/nav/ThemeToggle";
import { logout } from "@/app/login/actions";
import { OPEN_SEARCH_EVENT } from "@/components/search/SearchPalette";
import { OPEN_COMMAND_EVENT, type OpenCommandDetail } from "@/components/command/Directory";
import { VoiceCapture } from "@/components/voice/VoiceCapture";
import { CalendarIcon, HomeIcon, PeopleIcon, TasksIcon } from "@/components/ui/icons";
import type { Person } from "@/lib/types";
import { NavIcon } from "@/components/nav/nav-icons";

/** Phone tab bar (Dec 1, 2026): two tabs, the voice circle in the middle, two tabs. "More" is in the top bar. */
const LEFT = [
  { href: "/", label: "Home", Icon: HomeIcon },
  { href: "/tasks", label: "Tasks", Icon: TasksIcon },
];
const RIGHT = [
  { href: "/calendar", label: "Calendar", Icon: CalendarIcon },
  { href: "/people", label: "People", Icon: PeopleIcon },
];
const ON_BAR = ["/", "/tasks", "/calendar", "/people"];

/** The top bar's menu button on phones opens the "More" sheet. */
export const OPEN_MORE_EVENT = "sonderthreads:open-more";



function isActive(pathname: string, href: string) {
  return navActive(pathname, { href });
}

/**
 * Phone-only navigation: a bottom tab bar with the voice circle in the middle, in the thumb zone.
 * Hidden from the sm breakpoint up, where the header nav is shown instead.
 */
export function MobileNav({
  people,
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
  business?: boolean;
  canExport?: boolean;
  messageCount?: number | null;
  showOwner?: boolean;
  referralCount?: number | null;
  people: Pick<Person, "id" | "display_name">[];
  showTeam?: boolean;
  showImpact?: boolean;
}) {
  const terms = useTerms();
  const pathname = usePathname();
  const [sheet, setSheet] = useState<"command" | "more" | null>(null);
  const [commandOpts, setCommandOpts] = useState<OpenCommandDetail & { key: number }>({ key: 0 });
  // Everything not on the bottom bar (Home, Tasks, Calendar, People), from the same model as the top bar.
  const nav = navModel({ business, showImpact, showTeam, messageCount, referralCount, showOwner, tools, terms: { checkIns: terms.checkIns, impact: terms.impact } });
  const moreLinks = [...nav.primary, ...nav.menu.items]
    .filter((l) => !ON_BAR.includes(l.href))
    .map((l) => ({ href: l.href, label: l.badge ? `${l.label} (${l.badge > 99 ? "99+" : l.badge})` : l.label }))
    .concat({ href: "/settings", label: "Settings" });
  const moreActive = moreLinks.some((l) => isActive(pathname, l.href));

  function openCommand(opts: OpenCommandDetail = {}) {
    setCommandOpts({ ...opts, key: Date.now() });
    setSheet("command");
  }

  // Navigating away closes whatever sheet is open.
  useEffect(() => setSheet(null), [pathname]);

  useEffect(() => {
    const onOpen = (e: Event) => openCommand((e as CustomEvent<OpenCommandDetail>).detail ?? {});
    // "/" anywhere (outside a text field) opens the command bar.
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openCommand();
      }
    };
    const onMore = () => setSheet("more");
    window.addEventListener(OPEN_COMMAND_EVENT, onOpen);
    window.addEventListener(OPEN_MORE_EVENT, onMore);
    window.addEventListener("keydown", onKey);

    // Entry points from the installed app: icon shortcuts (?voice=1, ?new=task)
    // and Android's share sheet (?compose=…, via /share).
    const params = new URLSearchParams(window.location.search);
    const newKind = params.get("new");
    const compose = params.get("compose");
    if (params.get("voice") || newKind || compose) {
      openCommand({
        voice: params.get("voice") === "1",
        compose: compose ?? undefined,
        followUp: newKind === "task" || newKind === "note" || newKind === "list" || newKind === "person" ? newKind : undefined,
      });
      window.history.replaceState(null, "", window.location.pathname);
    }

    return () => {
      window.removeEventListener(OPEN_COMMAND_EVENT, onOpen);
      window.removeEventListener(OPEN_MORE_EVENT, onMore);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      <nav
        className="glass pb-safe fixed inset-x-0 bottom-0 z-30 border-t sm:hidden"
        aria-label="Main"
      >
        <div className="grid grid-cols-5">
          {LEFT.map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex h-16 flex-col items-center justify-center gap-0.5 tabular-nums text-[11px] ${
                  isActive(pathname, href) ? "font-medium text-accent" : "text-text-muted"
                }`}
                aria-current={isActive(pathname, href) ? "page" : undefined}
              >
                <Icon />
                {label}
              </Link>
          ))}
          <VoiceCapture />
          {RIGHT.map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex h-16 flex-col items-center justify-center gap-0.5 tabular-nums text-[11px] ${
                  isActive(pathname, href) ? "font-medium text-accent" : "text-text-muted"
                }`}
                aria-current={isActive(pathname, href) ? "page" : undefined}
              >
                <Icon />
                {label}
              </Link>
          ))}
        </div>
      </nav>

      <Modal open={sheet === "command"} onClose={() => setSheet(null)} title="New">
        <CommandBar
          key={commandOpts.key}
          autoFocus
          autoVoice={commandOpts.voice}
          holdToTalk={commandOpts.hold}
          initialValue={commandOpts.compose}
          initialFollowUp={commandOpts.followUp ? { kind: commandOpts.followUp } : null}
        />
        <QuickActions people={people} />
        <p className="mt-3 hidden tabular-nums text-xs text-text-faint sm:block">
          Tip: press / anywhere to open this · @ for people · # for lists
        </p>
      </Modal>

      <Modal open={sheet === "more"} onClose={() => setSheet(null)} title="More">
        <div className="divide-y divide-border-subtle card">
          <button
            onClick={() => {
              setSheet(null);
              window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
            }}
            className="flex h-12 w-full items-center gap-3 px-4 text-left text-base text-text"
          >
            <NavIcon href="/search" className="h-5 w-5 text-text-muted" />
            Search
          </button>
          {moreLinks.map((l) => (
            <Link key={l.href} href={l.href} className="flex h-12 items-center gap-3 px-4 text-base text-text">
              <NavIcon href={l.href} className="h-5 w-5 text-text-muted" />
              {l.label}
            </Link>
          ))}
          {canExport && (
            <a href="/api/export" className="flex h-12 items-center px-4 text-base text-text">
              Download backup
            </a>
          )}
          <div className="flex h-12 items-center justify-between px-4 text-base text-text">
            Theme
            <ThemeToggle />
          </div>
          <form action={logout}>
            <button type="submit" className="flex h-12 w-full items-center px-4 text-base text-danger">
              Sign out
            </button>
          </form>
        </div>
      </Modal>
    </>
  );
}
