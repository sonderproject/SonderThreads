import Link from "next/link";
import { closePaidWelcome } from "@/lib/actions/billing";
import { PAID_WELCOME_MESSAGE } from "@/lib/billing-messages";

/** One time, after Stripe confirms the first payment: imports and backup restores are now open. */
export function PaidWelcome() {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-accent-soft px-4 py-2.5 text-sm">
      <span className="text-text">{PAID_WELCOME_MESSAGE}</span>
      <span className="flex items-center gap-3">
        <Link href="/settings/data" className="font-semibold text-accent hover:underline">
          Import now →
        </Link>
        <form action={closePaidWelcome}>
          <button type="submit" className="text-text-muted hover:text-text">
            Got it
          </button>
        </form>
      </span>
    </div>
  );
}
