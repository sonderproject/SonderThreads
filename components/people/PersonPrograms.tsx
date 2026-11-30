"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTerms } from "@/components/TermsProvider";
import { setPersonPrograms } from "@/lib/actions/programs";
import type { Program } from "@/lib/programs";

/**
 * A person's programs, grants or service lines (lib/programs.ts), on their profile. Tap to add
 * or remove; saved at once. Read-only for people who can't change them (Members on a colleague's client).
 */
export function PersonPrograms({ personId, programs, selected, canEdit }: { personId: string; programs: Program[]; selected: string[]; canEdit: boolean }) {
  const terms = useTerms();
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(selected);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = canEdit ? programs : programs.filter((p) => chosen.includes(p.id));

  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    setChosen(next);
    setError(null);
    start(async () => {
      const r = await setPersonPrograms(personId, next);
      if (!r.ok) {
        setChosen(chosen);
        setError(r.error ?? "Couldn't save.");
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="space-y-1.5">
      <p className="text-xs text-text-muted">{terms.programs}</p>
      {shown.length === 0 ? (
        <p className="text-sm text-text-faint">None</p>
      ) : (
        <div className="flex flex-wrap gap-1.5" role={canEdit ? "group" : undefined} aria-label={terms.programs}>
          {shown.map((p) => {
            const on = chosen.includes(p.id);
            return canEdit ? (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                disabled={pending}
                onClick={() => toggle(p.id)}
                title={p.label ?? undefined}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  on ? "border-accent bg-accent-soft text-accent" : "border-border text-text-muted hover:bg-bg-hover hover:text-text"
                }`}
              >
                {on ? "✓ " : ""}
                {p.name}
              </button>
            ) : (
              <span key={p.id} className="tag" title={p.label ?? undefined}>
                {p.name}
              </span>
            );
          })}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
