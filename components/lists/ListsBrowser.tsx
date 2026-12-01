"use client";

import { FirstRun } from "@/components/ui/FirstRun";
import { List as ListIcon } from "lucide-react";
import { usePageAdd } from "@/components/nav/page-add";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ListCard } from "@/components/lists/ListCard";
import { ImportPeopleButton } from "@/components/lists/ImportPeopleButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { createListSafe } from "@/lib/actions/lists";
import type { List } from "@/lib/types";
import { Dictate } from "@/components/voice/Dictate";
import { PROSE_INPUT, SEARCH_INPUT } from "@/lib/input-props";
import { fuzzyFilter } from "@/lib/fuzzy";

export function ListsBrowser({
  lists,
  itemCounts,
}: {
  lists: List[];
  itemCounts: Record<string, number>;
}) {
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  usePageAdd(() => setModalOpen(true));

  const filtered = useMemo(
    () => fuzzyFilter(lists, query, (l) => [{ text: l.name, weight: 1 }, { text: l.description, weight: 0.8 }]),
    [lists, query],
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Dictate value={query} onChange={setQuery}>
          <input
            {...SEARCH_INPUT}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search lists..."
            className="input tabular-nums"
          />
        </Dictate>
        <ImportPeopleButton />
        <Button onClick={() => setModalOpen(true)} className="shrink-0">
          + New
        </Button>
      </div>

      {lists.length === 0 ? (
        <FirstRun
          icon={ListIcon}
          rows={[
            { title: "Spring launch", note: "4 of 9 done", meta: "Today" },
            { title: "Clients to call back", note: "6 people", meta: "Mon" },
            { title: "Errands", note: "Printer ink, post office", meta: "Last week" },
          ]}
          title="Lists for anything"
          body="A project checklist, an errand run, or a group of clients to reach out to."
          action="Make your first list"
          onAction={() => setModalOpen(true)}
        />
      ) : filtered.length === 0 ? (
        <EmptyState message="No matches." />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {filtered.map((list) => (
            <ListCard key={list.id} list={list} itemCount={itemCounts[list.id] ?? 0} />
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New list">
        <NewListForm onDone={() => setModalOpen(false)} />
      </Modal>
    </div>
  );
}

function NewListForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [isGroup, setIsGroup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    startTransition(async () => {
      const result = await createListSafe({ name, isGroup });
      setSaving(false);
      if (result.ok) {
        onDone();
        router.push(`/lists/${result.data.id}`);
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {error && <p className="text-xs text-red-400">{error}</p>}
      <Dictate value={name} onChange={setName}>
        <input
          {...PROSE_INPUT}
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="input"
          placeholder="Group 8"
        />
      </Dictate>
      <label className="flex items-center gap-2 text-sm text-text-muted">
        <input type="checkbox" checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} />
        This is a group (roster of people)
      </label>
      <Button type="submit" disabled={saving || pending || !name.trim()} className="w-full">
        {saving || pending ? "Creating..." : "Create list"}
      </Button>
    </form>
  );
}
