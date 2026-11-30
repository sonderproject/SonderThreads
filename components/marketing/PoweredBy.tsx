/**
 * "Powered by Surfdesk" under public pages our customers share: booking links, smart forms and
 * referral pages. Quiet on purpose: it sits below the organization's own card, in muted text,
 * and opens in a new tab so a half-filled form is never lost. `?ref=` becomes the sign-up's
 * campaign tags on the homepage (components/landing/CampaignLinks.tsx), so the owner's Growth
 * page shows sign-ups from each kind of shared page.
 */
export type PoweredBySource = "booking" | "form" | "referral" | "referral_widget";

export function PoweredBy({ source, children }: { source: PoweredBySource; children?: React.ReactNode }) {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs text-text-faint">
      <a
        href={source === "referral_widget" ? "/referral-program?ref=referral_widget" : `/?ref=${source}`}
        target="_blank"
        rel="noopener"
        className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 transition-colors hover:text-text"
      >
        <span className="brand-mark h-3 w-4 opacity-70" aria-hidden />
        Powered by Surfdesk
      </a>
      {children}
    </p>
  );
}
