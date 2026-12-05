import Link from "next/link";
import { IMPORT_LOCKED_MESSAGE } from "@/lib/billing-messages";

/**
 * Shown in place of a file picker while bulk imports and backup restores are locked (no paid
 * subscription yet; lib/billing.ts importsUnlockedFor). The server refuses them anyway.
 */
export function ImportLocked({ canManage }: { canManage: boolean }) {
  return (
    <div className="space-y-2 rounded-xl bg-accent-soft p-3">
      <p className="text-sm text-text">{IMPORT_LOCKED_MESSAGE}</p>
      <p className="text-xs text-text-muted">Adding people one at a time works on every plan.</p>
      {canManage ? (
        <Link href="/billing" className="inline-block rounded-full bg-accent px-4 py-2 text-sm font-semibold text-bg hover:bg-accent-dim">
          See plans
        </Link>
      ) : (
        <p className="text-xs text-text-muted">Ask your organization admin to turn on the plan in Billing.</p>
      )}
    </div>
  );
}
