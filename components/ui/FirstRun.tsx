"use client";

import type { LucideIcon } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";

export type FirstRunRow = { title: string; meta: string; note?: string };

/**
 * A page's first-day state: a faded example of what the page will hold, then one clear
 * first step. Shown only while the account has none of these yet (docs/DESIGN.md
 * "First-day pages"). The example is decorative and hidden from screen readers.
 */
export function FirstRun({
  rows,
  avatars = false,
  icon: Icon,
  title,
  body,
  action,
  onAction,
}: {
  rows: FirstRunRow[];
  /** People-like rows get an avatar; everything else gets `icon`. */
  avatars?: boolean;
  icon?: LucideIcon;
  title: string;
  body: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="space-y-5">
      <div
        aria-hidden
        className="pointer-events-none select-none space-y-2 opacity-60 [mask-image:linear-gradient(to_bottom,black_30%,transparent)]"
      >
        {rows.map((r) => (
          <div key={r.title} className="card flex items-center gap-3 px-4 py-3">
            {avatars ? (
              <Avatar name={r.title} id={r.title} />
            ) : Icon ? (
              <Icon className="h-4 w-4 shrink-0 text-text-faint" strokeWidth={1.5} />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-text">{r.title}</p>
              {r.note && <p className="truncate text-xs text-text-muted">{r.note}</p>}
            </div>
            <span className="shrink-0 text-[11px] text-text-faint">{r.meta}</span>
          </div>
        ))}
      </div>
      <div className="-mt-10 flex flex-col items-center gap-2 text-center">
        <p className="font-display text-lg text-text">{title}</p>
        <p className="max-w-sm text-sm text-text-muted">{body}</p>
        <Button onClick={onAction} className="mt-1">
          {action}
        </Button>
      </div>
    </div>
  );
}
