/**
 * Monthly / Yearly picker (Dec 3, 2026: yearly = 2 months free, picked by default). Plain radios named
 * "interval", so a form submits the choice; text marked .if-month / .if-year inside the surrounding
 * .interval-scope follows it (CSS in app/globals.css).
 */
export function IntervalToggle({ initial = "year" }: { initial?: "month" | "year" }) {
  const opt = "interval-opt cursor-pointer rounded-full px-4 py-2 text-sm text-text-muted transition-colors";
  return (
    <div role="radiogroup" aria-label="Billing" className="inline-flex gap-1 rounded-full border border-border bg-bg-raised p-1">
      <label className={opt}>
        <input type="radio" name="interval" value="month" defaultChecked={initial === "month"} className="sr-only" />
        Monthly
      </label>
      <label className={opt}>
        <input type="radio" name="interval" value="year" defaultChecked={initial === "year"} className="sr-only" />
        Yearly <span className="text-xs opacity-80">· 2 months free</span>
      </label>
    </div>
  );
}
