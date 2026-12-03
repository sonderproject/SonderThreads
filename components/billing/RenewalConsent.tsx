/**
 * California's auto-renewal law asks for an active yes to the renewal terms before checkout
 * (not just "by continuing you agree"). Required; startCheckout checks it on the server too.
 * Without `interval`, the wording follows the form's Monthly / Yearly choice (IntervalToggle).
 */
export function RenewalConsent({ interval }: { interval?: "month" | "year" }) {
  const month = "I understand my plan renews automatically every month and I'm charged until I cancel.";
  const year =
    "I understand my plan renews automatically every year and I'm charged until I cancel. Yearly payments aren't refunded; cancelling stops the next renewal.";
  return (
    <label className="flex items-start gap-2 text-xs text-text-muted">
      <input type="checkbox" name="renewal_consent" required className="mt-0.5" />
      {interval ? (
        <span>{interval === "year" ? year : month}</span>
      ) : (
        <span>
          <span className="if-month">{month}</span>
          <span className="if-year">{year}</span>
        </span>
      )}
    </label>
  );
}
