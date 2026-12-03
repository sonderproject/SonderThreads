import Link from "next/link";
import { Plus } from "lucide-react";
import { NotesBrowser } from "@/components/notes/NotesBrowser";
import { listAllNotes } from "@/lib/actions/notes";
import { listPeople } from "@/lib/actions/people";

export default async function NotesPage() {
  const [notes, people] = await Promise.all([listAllNotes(), listPeople()]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">Notes</h1>
        {/* The full note page (title, formatting, person, longer writing); the box below is for quick notes. */}
        <Link
          href="/notes/new"
          className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-bg hover:bg-accent-dim"
        >
          <Plus className="h-4 w-4" aria-hidden />
          New note
        </Link>
      </div>
      <NotesBrowser notes={notes} people={people} />
    </div>
  );
}
