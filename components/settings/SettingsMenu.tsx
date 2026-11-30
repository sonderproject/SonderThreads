"use client";

import Link from "next/link";
import { useState } from "react";
import { SETTINGS_GROUPS, type SettingsGroup } from "@/lib/settings-sections";

type Item = { slug: string; title: string; hint: string; group: SettingsGroup };

function Row({ s }: { s: Item }) {
  return (
    <Link href={`/settings/${s.slug}`} className="flex items-center justify-between gap-3 p-4 hover:bg-bg-hover">
      <span className="min-w-0">
        <span className="block text-base text-text">{s.title}</span>
        <span className="block text-xs text-text-muted">{s.hint}</span>
      </span>
      <span className="text-lg text-text-faint" aria-hidden>
        ›
      </span>
    </Link>
  );
}

/**
 * The Settings menu, in a few short groups with the rarely used sections folded under Advanced,
 * and a search box that finds any section by what it holds (e.g. "password", "card", "import").
 */
export function SettingsMenu({ sections }: { sections: Item[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const hits = needle ? sections.filter((s) => `${s.title} ${s.hint}`.toLowerCase().includes(needle)) : null;

  return (
    <div className="space-y-5">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search settings (password, card, import…)"
        aria-label="Search settings"
        className="w-full rounded-xl border border-border bg-bg-raised px-3 py-2 text-sm text-text outline-none focus:border-accent"
      />
      {hits ? (
        hits.length ? (
          <nav aria-label="Matching settings" className="card divide-y divide-border-subtle overflow-hidden">
            {hits.map((s) => (
              <Row key={s.slug} s={s} />
            ))}
          </nav>
        ) : (
          <p className="text-sm text-text-muted">Nothing matches &ldquo;{q.trim()}&rdquo;.</p>
        )
      ) : (
        SETTINGS_GROUPS.map((g) => {
          const items = sections.filter((s) => s.group === g.key);
          if (!items.length) return null;
          const list = (
            <nav aria-label={g.title} className="card divide-y divide-border-subtle overflow-hidden">
              {items.map((s) => (
                <Row key={s.slug} s={s} />
              ))}
            </nav>
          );
          if (g.key === "advanced") {
            return (
              <details key={g.key} className="group space-y-2">
                <summary className="eyebrow cursor-pointer list-none select-none">
                  {g.title} <span className="normal-case tracking-normal text-text-faint">({items.map((i) => i.title).join(", ")})</span>{" "}
                  <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
                </summary>
                <div className="pt-2">{list}</div>
              </details>
            );
          }
          return (
            <section key={g.key} className="space-y-2">
              <p className="eyebrow">{g.title}</p>
              {list}
            </section>
          );
        })
      )}
    </div>
  );
}
