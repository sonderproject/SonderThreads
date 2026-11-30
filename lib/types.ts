export type PersonStatus = "active" | "inactive" | "alumni";

export type Person = {
  /** Organization this client belongs to (null = private to its owner). */
  org_id?: string | null;
  /** Owner chose "keep private": never joins the organization. */
  personal?: boolean;
  id: string;
  user_id: string;
  first_name: string;
  last_name: string | null;
  display_name: string;
  phone: string | null;
  email: string | null;
  birthday: string | null;
  status: PersonStatus | null;
  current_status: string | null;
  /** Custom field values (Settings → Custom fields), keyed by field id. */
  custom_fields?: Record<string, string> | null;
  next_action: string | null;
  /** One line: what the person is working toward (shown on the profile and in client letters). */
  goal?: string | null;
  summary: string | null;
  needs_followup: boolean;
  ethnicity: string | null;
  income_level: string | null;
  gender: string | null;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
  deleted_at: string | null;
  /** Date of the current exit (left the program / no longer a customer); null while active. */
  exited_on?: string | null;
};

export type Note = {
  id: string;
  user_id: string;
  person_id: string | null;
  content: string;
  category: string | null;
  ai_metadata: Record<string, unknown> | null;
  pinned_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type List = {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  is_group: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type ListItem = {
  id: string;
  user_id: string;
  list_id: string;
  person_id: string | null;
  label: string;
  /** Short note on this entry, shown under the name. */
  note: string | null;
  checked: boolean;
  position: number;
  created_at: string;
  updated_at: string;
};

export type TaskRecurrence = "daily" | "weekly" | "monthly";

export type Task = {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  person_id: string | null;
  list_id: string | null;
  due_at: string | null;
  completed: boolean;
  completed_at: string | null;
  recurrence: TaskRecurrence | null;
  /** The recurring task this one was spawned from, if any. */
  recurs_from: string | null;
  /** The note this task was pulled out of, if any. */
  source_note_id: string | null;
  /** When its push/text reminder went out. */
  reminded_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type PersonSummaryRecord = {
  id: string;
  user_id: string;
  person_id: string;
  summary: string;
  generated_by: string;
  created_at: string;
};

export type ActivityType =
  | "person_created"
  | "note_added"
  | "added_to_list"
  | "removed_from_list"
  | "task_created"
  | "task_completed"
  | "status_changed"
  | "summary_updated"
  | "list_created"
  | "check_in"
  | "outcome"
  | "exit"
  | "calendar_rsvp";

export type Activity = {
  id: string;
  user_id: string;
  person_id: string | null;
  list_id: string | null;
  task_id: string | null;
  note_id: string | null;
  type: ActivityType;
  description: string;
  created_at: string;
};

export type CheckIn = {
  id: string;
  user_id: string;
  person_id: string;
  checked_in_at: string;
  reason: string | null;
  service_id?: string | null;
  amount_cents?: number | null;
  /** Programs & grants (lib/programs.ts). */
  program_id?: string | null;
  /** Payment links (lib/payments.ts): null = not tracked yet. */
  payment_status?: "unpaid" | "link_sent" | "paid" | null;
  payment_link_url?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

/** A check-in joined with the person's name, for lists. */
export type CheckInWithPerson = CheckIn & { display_name: string };
