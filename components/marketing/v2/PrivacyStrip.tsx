import Link from "next/link";
import { ArrowRight, EyeOff, Lock, SlidersHorizontal, Users, type LucideIcon } from "lucide-react";

/**
 * Compact privacy band for the homepage (owner, Dec 11, 2026: the full SecurityPromise card made the page
 * feel long). Four icon tiles joined by a line, one short sentence each. Every point must stay true in the
 * code (see /security); never claim HIPAA, SOC 2 or "certified". Lightly aimed at organizations like nonprofits.
 */
/** Key words: bold and in the text colour so they stand out from the muted line. */
function B({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-text">{children}</strong>;
}

const TILES: { icon: LucideIcon; title: string; line: React.ReactNode }[] = [
  { icon: Lock, title: "Encrypted", line: <>Every <B>connection</B> and every <B>record</B>.</> },
  { icon: Users, title: "Walled off", line: <>Your records <B>never mix</B> with anyone else&apos;s.</> },
  { icon: SlidersHorizontal, title: "You decide", line: <><B>Limit downloads</B>, turn <B>smart features off</B>, see an <B>activity log</B>.</> },
  { icon: EyeOff, title: "Never sold", line: <><B>No ads.</B> <B>Export</B> or <B>delete</B> any time.</> },
];

export function PrivacyStrip() {
  return (
    <div className="space-y-6">
      <div className="relative">
        {/* The line that links the tiles on wide screens. */}
        <div className="absolute left-[12.5%] right-[12.5%] top-7 hidden border-t border-dashed border-accent/40 lg:block" aria-hidden />
        <ul className="relative grid grid-cols-2 gap-x-4 gap-y-7 lg:grid-cols-4">
          {TILES.map(({ icon: Icon, title, line }) => (
            <li key={title} className="flex flex-col items-center gap-2 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-bg text-accent shadow-sm ring-1 ring-accent/30">
                <Icon className="h-6 w-6" strokeWidth={1.6} aria-hidden />
              </span>
              <p className="text-lg font-semibold text-accent">{title}</p>
              <p className="max-w-[16rem] text-sm leading-snug text-text-muted">{line}</p>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-center text-sm text-text-muted">
        <Link href="/security" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
          How we protect your data <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </Link>
        <span className="mx-2 hidden sm:inline" aria-hidden>
          ·
        </span>
        <span className="mt-1 block sm:mt-0 sm:inline">
          Need details for your board or funder?{" "}
          <a href="mailto:support@thesurfdesk.app" className="text-accent hover:underline">
            Email us
          </a>
        </span>
      </p>
    </div>
  );
}
