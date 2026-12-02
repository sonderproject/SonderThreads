/**
 * California's auto-renewal law asks for an active yes to the renewal terms before checkout
 * (not just "by continuing you agree"). Required; startCheckout checks it on the server too.
 */
export function RenewalConsent() {
  return (
    <label className="flex items-start gap-2 text-xs text-text-muted">
      <input type="checkbox" name="renewal_consent" required className="mt-0.5" />
      <span>I understand my plan renews automatically every month and I&apos;m charged until I cancel.</span>
    </label>
  );
}
