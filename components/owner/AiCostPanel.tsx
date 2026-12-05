import type { AiCostStats, CostGroup } from "@/lib/ai/cost-stats";

const usd = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const GROUP_LABEL: Record<CostGroup, string> = { paid: "Paid users", trial: "Trial users (not paid yet)", free: "Free for life and you" };
const KIND_LABEL: Record<string, string> = {
  "ai.command": "Command box and voice plans",
  "ai.note": "Reading notes for follow-ups",
  "ai.summary": "Person summaries",
  "ai.writeup": "Write a note drafts",
  transcribe: "Voice transcription",
};

/** Owner command center → Health: estimated AI spend (lib/ai/cost-stats.ts). Counts and dollars only. */
export function AiCostPanel({ stats: s }: { stats: AiCostStats }) {
  const tiles = [
    { label: "Today", value: usd(s.today.cost), sub: `${s.today.requests} requests${s.today.errors ? ` · ${s.today.errors} failed` : ""}` },
    { label: "This month", value: usd(s.month.cost), sub: `${s.month.requests} requests${s.month.errors ? ` · ${s.month.errors} failed` : ""}` },
  ];
  return (
    <section className="space-y-3">
      <h2 className="section-label">AI costs (estimated)</h2>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="card p-4">
            <p className="eyebrow">{t.label}</p>
            <p className="font-display text-3xl font-light tabular-nums text-text">{t.value}</p>
            <p className="text-xs text-text-muted">{t.sub}</p>
          </div>
        ))}
      </div>

      <div className="card divide-y divide-border">
        <p className="p-4 text-sm font-semibold text-text">Average per user this month</p>
        {(["paid", "trial", "free"] as const).map((g) => {
          const row = s.groups.find((x) => x.grp === g);
          return (
            <div key={g} className="flex items-center justify-between gap-3 p-4 text-sm">
              <span className="text-text">{GROUP_LABEL[g]}</span>
              <span className="tabular-nums text-text-muted">
                {row && row.users
                  ? `${usd(row.cost / row.users)} each · ${row.users} ${row.users === 1 ? "user" : "users"} · ${usd(row.cost)} total`
                  : "No use yet"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="card divide-y divide-border">
        <p className="p-4 text-sm font-semibold text-text">Heaviest accounts this month</p>
        {s.heaviest.length === 0 ? (
          <p className="p-4 text-sm text-text-muted">No AI requests yet this month.</p>
        ) : (
          s.heaviest.map((h, i) => (
            <div key={i} className="flex items-center justify-between gap-3 p-4 text-sm">
              <span className="min-w-0 truncate text-text">
                {h.email ?? "No account (background job)"}
                {h.org ? <span className="text-text-muted"> · {h.org}</span> : null}
                <span className={`ml-2 tag ${h.grp === "paid" ? "tag-v" : "tag-u"}`}>{h.grp}</span>
              </span>
              <span className="shrink-0 tabular-nums text-text-muted">
                {usd(h.cost)} · {h.requests}
              </span>
            </div>
          ))
        )}
      </div>

      {s.kinds.length > 0 && (
        <div className="card divide-y divide-border">
          <p className="p-4 text-sm font-semibold text-text">By feature this month</p>
          {s.kinds.map((k) => (
            <div key={k.kind} className="flex items-center justify-between gap-3 p-4 text-sm">
              <span className="text-text">{KIND_LABEL[k.kind] ?? k.kind}</span>
              <span className="tabular-nums text-text-muted">
                {usd(k.cost)} · {k.requests}
              </span>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-text-faint">
        Estimates from each request&apos;s token counts and list prices (lib/ai/costs.ts); your OpenAI and Anthropic bills are
        the real numbers. Logging started Dec 5, 2026, and never includes what anyone wrote or said.
        {s.month.unpriced ? ` ${s.month.unpriced} requests this month used a model with no price in the table.` : ""}
      </p>
    </section>
  );
}
