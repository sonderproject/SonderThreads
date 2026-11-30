"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { useTerms } from "@/components/TermsProvider";
import { addProgram, setProgramArchived, updateProgram } from "@/lib/actions/programs";
import type { Program } from "@/lib/programs";

type Run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => void;

/** Settings → Programs: the organization's programs, grants or service lines (lib/programs.ts). */
export function ProgramsSettings({ programs, canManage }: { programs: Program[]; canManage: boolean }) {
  const terms = useTerms();
  const router = useRouter();
  const active = programs.filter((p) => !p.archived);
  const archived = programs.filter((p) => p.archived);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const nonprofit = terms.audience === "nonprofit";

  const run: Run = (fn, after) => {
    setError(null);
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "Something went wrong.");
      after?.();
      router.refresh();
    });
  };

  return (
    <>
      <div className="card space-y-3 p-4">
        <div>
          <h3 className="text-sm font-semibold text-text">{terms.programs}</h3>
          <p className="text-xs text-text-muted">
            {nonprofit
              ? `Tag people and ${terms.checkInsLower} with the program or grant they belong to, then split ${terms.impact}, the PDF report and scheduled reports by funder.`
              : `Tag people and ${terms.checkInsLower} with a service line or location, then split ${terms.impact}, the PDF report and scheduled reports by each one.`}{" "}
            A {terms.checkInLower} takes the person&apos;s program automatically when they&apos;re in just one.
            {!canManage ? " Only Admins and Managers can change this list." : ""}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}

        {active.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-center text-sm text-text-faint">
            No programs yet. {canManage ? "Add your first one below." : ""}
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle rounded-xl border border-border">
            {active.map((p) => (
              <ProgramRow key={p.id} program={p} canManage={canManage} labelHint={terms.programLabel} pending={pending} run={run} />
            ))}
          </ul>
        )}

        {canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => addProgram({ name, label }),
                () => {
                  setName("");
                  setLabel("");
                },
              );
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input min-w-0 flex-[2_1_12rem]"
              placeholder={nonprofit ? "Program, e.g. Housing First" : "Service line, e.g. Hair or Downtown"}
              maxLength={80}
              aria-label="New program name"
            />
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="input min-w-0 flex-[1_1_9rem]"
              placeholder={`${terms.programLabel} (optional)`}
              maxLength={80}
              aria-label={`${terms.programLabel} (optional)`}
            />
            <Button type="submit" disabled={pending || !name.trim()}>
              Add
            </Button>
          </form>
        )}
      </div>

      {archived.length > 0 && (
        <details className="card p-4 text-sm">
          <summary className="cursor-pointer font-medium text-text">Archived programs ({archived.length})</summary>
          <p className="mt-1 text-xs text-text-muted">Kept on past {terms.checkInsLower} and in past reports. They can&apos;t be picked anymore.</p>
          <ul className="mt-2 divide-y divide-border-subtle">
            {archived.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-muted">{p.name}</span>
                {canManage && (
                  <button type="button" disabled={pending} onClick={() => run(() => setProgramArchived(p.id, false))} className="text-xs font-medium text-accent hover:underline">
                    Bring back
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function ProgramRow({ program, canManage, labelHint, pending, run }: { program: Program; canManage: boolean; labelHint: string; pending: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(program.name);
  const [label, setLabel] = useState(program.label ?? "");

  if (editing) {
    return (
      <li className="flex flex-wrap gap-2 p-3">
        <input value={name} onChange={(e) => setName(e.target.value)} className="input min-w-0 flex-[2_1_12rem]" maxLength={80} aria-label="Program name" />
        <input value={label} onChange={(e) => setLabel(e.target.value)} className="input min-w-0 flex-[1_1_9rem]" maxLength={80} placeholder={`${labelHint} (optional)`} aria-label={labelHint} />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={pending || !name.trim()} onClick={() => run(() => updateProgram(program.id, { name, label }), () => setEditing(false))}>
            Save
          </Button>
        </div>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-3 px-3 py-2.5">
      <span className="min-w-0">
        <span className="block truncate text-sm text-text">{program.name}</span>
        {program.label && <span className="block truncate text-xs text-text-muted">{program.label}</span>}
      </span>
      {canManage && (
        <span className="flex shrink-0 gap-3 text-xs">
          <button type="button" onClick={() => setEditing(true)} className="font-medium text-accent hover:underline">
            Edit
          </button>
          <button type="button" disabled={pending} onClick={() => run(() => setProgramArchived(program.id, true))} className="text-text-muted hover:text-text">
            Archive
          </button>
        </span>
      )}
    </li>
  );
}
