"use client";

import { FirstRun } from "@/components/ui/FirstRun";
import { usePageAdd } from "@/components/nav/page-add";
import type { Service } from "@/lib/services";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PersonCard } from "@/components/people/PersonCard";
import { Avatar } from "@/components/ui/Avatar";
import { ImportPeopleButton } from "@/components/lists/ImportPeopleButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { createPersonRecordSafe, deletePeople, restorePeople } from "@/lib/actions/people";
import { useUndo } from "@/components/ui/UndoToast";
import type { Person } from "@/lib/types";
import { Dictate } from "@/components/voice/Dictate";
import { NAME_INPUT, SEARCH_INPUT } from "@/lib/input-props";
import { fuzzyFilter } from "@/lib/fuzzy";
import { useTerms } from "@/components/TermsProvider";

export function PeopleBrowser({
  people,
  orgName = null,
  services = [],
  serviceUse = {},
  canExport = true,
  canKeepPrivate = true,
}: {
  people: Person[];
  orgName?: string | null;
  /** Organization Members: downloads and "Keep private" only if an Admin allows them (lib/member-policy.ts). */
  canExport?: boolean;
  canKeepPrivate?: boolean;
  /** Services anyone here has had, for the "Had service" filter. */
  services?: Service[];
  serviceUse?: Record<string, string[]>;
}) {
  const [query, setQuery] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const terms = useTerms();
  const anyExited = people.some((p) => p.exited_on);
  /** Exited people stay in Surfdesk but are hidden from the list unless asked for. */
  const [show, setShow] = useState<"active" | "exited" | "all">("active");
  const [modalOpen, setModalOpen] = useState(false);
  usePageAdd(() => setModalOpen(true));
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
  const undo = useUndo();

  const filtered = useMemo(
    () =>
      fuzzyFilter(
        people.filter(
          (p) =>
            (!serviceFilter || serviceUse[p.id]?.includes(serviceFilter)) &&
            (show === "all" || (show === "exited" ? Boolean(p.exited_on) : !p.exited_on)),
        ),
        query,
        (c) => [
        { text: c.display_name, weight: 1 },
        { text: c.current_status, weight: 0.8 },
        { text: c.next_action, weight: 0.8 },
        { text: c.summary, weight: 0.7 },
      ]),
    [people, query, serviceFilter, serviceUse, show],
  );

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  const allFilteredSelected = filtered.length > 0 && filtered.every((p) => selected.has(p.id));

  async function handleDeleteSelected() {
    const ids = [...selected];
    const label = ids.length === 1 ? "1 person" : `${ids.length} people`;
    if (!confirm(`Delete ${label}? Their notes and tasks stay, unlinked.`)) return;
    setDeleting(true);
    const count = await deletePeople(ids);
    setDeleting(false);
    stopSelecting();
    router.refresh();
    if (count < ids.length) {
      alert(
        count === 0
          ? `Only ${orgName ?? "your organization"}'s admins can delete agency clients.`
          : `Deleted ${count} of ${ids.length}. Only admins can delete agency clients.`,
      );
      if (count === 0) return;
    }
    undo.show(`Deleted ${count === 1 ? "1 person" : `${count} people`}`, async () => {
      await restorePeople(ids);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {/* Phones: search gets its own full row, filters and buttons wrap below it. */}
      <div className="flex flex-wrap gap-2 sm:flex-nowrap">
        <Dictate value={query} onChange={setQuery} className="basis-full sm:basis-auto">
          <input
            {...SEARCH_INPUT}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people..."
            className="input tabular-nums"
          />
        </Dictate>
        {services.length > 0 && (
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="input w-auto max-w-[11rem] shrink-0"
            aria-label="Filter by service"
          >
            <option value="">All services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        {anyExited && (
          <select
            value={show}
            onChange={(e) => setShow(e.target.value as typeof show)}
            className="input w-auto max-w-[11rem] shrink-0"
            aria-label="Show active or exited"
          >
            <option value="active">Active</option>
            <option value="exited">{terms.exitedLabel}</option>
            <option value="all">Everyone</option>
          </select>
        )}
        <div className="ml-auto flex shrink-0 gap-2">
          <ImportPeopleButton />
        </div>
        <Button onClick={() => setModalOpen(true)} className="shrink-0">
          + New
        </Button>
      </div>

      <div className="flex items-center justify-between gap-2">
        {canExport && (
        <details className="relative">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-border bg-bg-raised px-3 py-1.5 text-sm font-medium text-text transition-colors hover:bg-bg-hover [&::-webkit-details-marker]:hidden">
            Export{query.trim() ? " results" : ""} ▾
          </summary>
          <div className="absolute left-0 z-20 mt-1 w-36 overflow-hidden rounded border border-border bg-bg-raised shadow-lg">
            {[
              ["pdf", "PDF"],
              ["xlsx", "Excel (.xlsx)"],
              ["csv", "CSV"],
            ].map(([format, label]) => (
              <a
                key={format}
                href={`/api/people/export?${new URLSearchParams(
                  query.trim() ? { format, q: query.trim() } : { format },
                )}`}
                download
                onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")}
                className="block px-3 py-2 text-sm text-text hover:bg-bg-hover"
              >
                {label}
              </a>
            ))}
          </div>
        </details>
        )}
        {people.length > 0 && !selecting && (
          <button onClick={() => setSelecting(true)} className="text-xs text-text-muted hover:text-accent">
            Select
          </button>
        )}
      </div>

      {selecting && (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded border border-border bg-bg-raised p-2">
          <span className="tabular-nums text-xs text-text-muted">{selected.size} selected</span>
          <button
            onClick={() =>
              setSelected((prev) => {
                const next = new Set(prev);
                for (const p of filtered) {
                  if (allFilteredSelected) next.delete(p.id);
                  else next.add(p.id);
                }
                return next;
              })
            }
            className="text-xs text-text-muted hover:text-accent"
          >
            {allFilteredSelected ? "Select none" : "Select all"}
          </button>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={stopSelecting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDeleteSelected} disabled={selected.size === 0 || deleting}>
              {deleting ? "Deleting…" : `Delete${selected.size ? ` ${selected.size}` : ""}`}
            </Button>
          </div>
        </div>
      )}

      {people.length === 0 ? (
        <FirstRun
          avatars
          rows={[
            { title: "Maria Lopez", note: "Follow up about Friday", meta: "2h ago" },
            { title: "James Carter", note: "Visit logged", meta: "yesterday" },
            { title: "Aisha Khan", note: "Birthday next week", meta: "3d ago" },
          ]}
          title="Everyone you work with, in one place"
          body="Clients, customers and contacts, each with their notes, visits and follow-ups."
          action="Add your first person"
          onAction={() => setModalOpen(true)}
        />
      ) : filtered.length === 0 ? (
        <EmptyState message={show === "exited" && !query ? `No ${terms.exitedLabel.toLowerCase()} people.` : "No one matches that. Try a shorter search."} />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {filtered.map((person) =>
            selecting ? (
              <label
                key={person.id}
                className={`flex cursor-pointer items-center gap-3 rounded border p-4 transition-colors ${
                  selected.has(person.id) ? "border-danger/60 bg-danger/5" : "border-border bg-bg-raised"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected.has(person.id)}
                  onChange={() => toggle(person.id)}
                  className="h-4 w-4"
                />
                <Avatar name={person.display_name} id={person.id} />
                <span className="font-medium text-text">{person.display_name}</span>
              </label>
            ) : (
              <PersonCard key={person.id} person={person} exitedWord={terms.audience === "nonprofit" ? "exited" : "former"} />
            ),
          )}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New person">
        <NewPersonForm orgName={orgName} canKeepPrivate={canKeepPrivate} onDone={() => setModalOpen(false)} />
      </Modal>
    </div>
  );
}

function NewPersonForm({ onDone, orgName, canKeepPrivate }: { onDone: () => void; orgName: string | null; canKeepPrivate: boolean }) {
  const [fullName, setFullName] = useState("");
  const [keepPrivate, setKeepPrivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return;
    setSaving(true);
    setError(null);
    startTransition(async () => {
      const result = await createPersonRecordSafe({
        fullName,
        personal: orgName && canKeepPrivate ? keepPrivate : undefined,
      });
      setSaving(false);
      if (result.ok) {
        onDone();
        router.push(`/people/${result.data.id}`);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div>
        <label className="mb-1 block text-xs text-text-muted">Name</label>
        <Dictate value={fullName} onChange={setFullName}>
          <input
            {...NAME_INPUT}
            autoFocus
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="input"
            placeholder="Marcus Johnson"
          />
        </Dictate>
      </div>
      {orgName && canKeepPrivate && (
        <label className="flex items-start gap-2 text-sm text-text">
          <input type="checkbox" checked={keepPrivate} onChange={(e) => setKeepPrivate(e.target.checked)} className="mt-1" />
          <span>
            Keep private
            <span className="block text-xs text-text-muted">
              Not a client: {orgName} won&apos;t see this person or anything about them.
            </span>
          </span>
        </label>
      )}
      <Button type="submit" disabled={saving || pending || !fullName.trim()} className="w-full">
        {saving || pending ? "Saving..." : "Add person"}
      </Button>
    </form>
  );
}
