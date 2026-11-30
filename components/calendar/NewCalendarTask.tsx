"use client";

import { Modal } from "@/components/ui/Modal";
import { QuickAddTaskForm } from "@/components/calendar/QuickAddTaskForm";
import { longDayLabel, parseKey } from "@/lib/calendar-items";
import type { Person } from "@/lib/types";

/** Add a task due on a given day. */
export function NewCalendarTask({
  open,
  day,
  people,
  onClose,
  onInvite,
}: {
  open: boolean;
  /** "YYYY-MM-DD" the task is due. */
  day: string;
  people: Pick<Person, "id" | "display_name">[];
  onClose: () => void;
  onInvite: () => void;
}) {
  const { year, month, day: d } = parseKey(day);
  return (
    <Modal open={open} onClose={onClose} title={`New task · ${longDayLabel(day)}`}>
      <button type="button" onClick={onInvite} className="mb-3 min-h-9 text-sm font-medium text-accent hover:underline">Create a calendar invitation</button>
      <QuickAddTaskForm key={day} year={year} month={month} day={d} people={people} onDone={onClose} />
    </Modal>
  );
}
