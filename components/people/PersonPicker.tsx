"use client";

import { useEffect, useState } from "react";
import { findPeopleNames } from "@/lib/actions/people";

type PersonName = { id: string; display_name: string };

/**
 * Pick a person without loading everyone (Dec 2, 2026): the user's recent people are listed straight away,
 * and typing searches all of them on the server. Used where a plain <select> of every person used to be.
 */
export function PersonPicker({
  recent,
  value,
  onChange,
  emptyLabel,
}: {
  recent: PersonName[];
  value: string;
  onChange: (id: string) => void;
  emptyLabel: string;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<PersonName[] | null>(null);
  const [chosen, setChosen] = useState<PersonName | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setFound(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      findPeopleNames(q).then((rows) => live && setFound(rows)).catch(() => live && setFound([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const options = found ?? recent;
  const picked = value ? (chosen?.id === value ? chosen : recent.find((p) => p.id === value) ?? null) : null;

  if (picked) {
    return (
      <div className="input flex items-center justify-between gap-2">
        <span className="truncate text-text">{picked.display_name}</span>
        <button
          type="button"
          onClick={() => {
            onChange("");
            setChosen(null);
          }}
          className="shrink-0 text-xs text-accent hover:underline"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="input"
        placeholder="Search people"
        aria-label="Search people"
      />
      <ul className="max-h-44 overflow-y-auto rounded-xl border border-border-subtle" role="listbox">
        {options.length === 0 ? (
          <li className="px-3 py-2 text-sm text-text-muted">{query.trim() ? "Nobody by that name." : "No people yet."}</li>
        ) : (
          options.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  setChosen(p);
                  onChange(p.id);
                  setQuery("");
                }}
                className="block w-full truncate px-3 py-2 text-left text-sm text-text hover:bg-bg-hover"
              >
                {p.display_name}
              </button>
            </li>
          ))
        )}
      </ul>
      {!query.trim() && <p className="text-xs text-text-faint">{recent.length > 0 ? "Recent people. Type to search everyone." : ""} Leave it empty for {emptyLabel.toLowerCase()}.</p>}
    </div>
  );
}
