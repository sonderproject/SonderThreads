"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { createTaskSafe } from "@/lib/actions/tasks";
import { readQuickAdd } from "@/lib/actions/quick-add";
import { quickDueAt } from "@/lib/quick-add";
import { RecurrenceSelect } from "@/components/tasks/RecurrenceSelect";
import type { Person, TaskRecurrence } from "@/lib/types";
import { Dictate } from "@/components/voice/Dictate";
import { PROSE_INPUT } from "@/lib/input-props";
import { usePageAdd } from "@/components/nav/page-add";

export function NewTaskButton({ people }: { people: Pick<Person, "id" | "display_name">[] }) {
  const [open, setOpen] = useState(false);
  usePageAdd(() => setOpen(true));

  return (
    <>
      <Button onClick={() => setOpen(true)}>+ New</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="New task">
        <NewTaskForm people={people} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function NewTaskForm({
  people,
  onDone,
}: {
  people: Pick<Person, "id" | "display_name">[];
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [personId, setPersonId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [recurrence, setRecurrence] = useState<TaskRecurrence | "">("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    startTransition(async () => {
      // Read like the command box: "Call Sam Friday at 3" → Friday 3 PM, titled "Call Sam".
      const read = await readQuickAdd({
        text: title,
        pickedDay: dueAt || null,
        tzOffset: new Date().getTimezoneOffset(),
        hasPerson: Boolean(personId),
      }).catch(() => null);
      const result = await createTaskSafe({
        title: read?.title || title.trim(),
        personId: personId || read?.personId || null,
        dueAt: quickDueAt(read ?? { day: null, time: null }, dueAt || null),
        recurrence: recurrence || read?.recurrence || null,
      });
      setSaving(false);
      if (result.ok) {
        onDone();
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div>
        <label className="mb-1 block text-xs text-text-muted">Task</label>
        <Dictate value={title} onChange={setTitle}>
          <input
            {...PROSE_INPUT}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input"
            placeholder="Call Marcus about interview"
          />
        </Dictate>
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted">Person (optional)</label>
        <select value={personId} onChange={(e) => setPersonId(e.target.value)} className="input">
          <option value="">None</option>
          {people.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted">Due date (optional)</label>
        <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className="input" />
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted">Repeat</label>
        <RecurrenceSelect value={recurrence} onChange={setRecurrence} />
      </div>
      <Button type="submit" disabled={saving || pending || !title.trim()} className="w-full">
        {saving || pending ? "Saving..." : "Create task"}
      </Button>
    </form>
  );
}
