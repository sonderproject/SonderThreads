"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NoteCard } from "@/components/notes/NoteCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { Dictate } from "@/components/voice/Dictate";
import { createNoteSafe } from "@/lib/actions/notes";
import type { Note } from "@/lib/types";
import { PROSE_INPUT } from "@/lib/input-props";
import { autoGrow } from "@/lib/auto-grow";
import { openFullScreenNote } from "@/components/notes/NoteEditor";
import { WriteUp } from "@/components/people/WriteUp";
import type { NoteFormat } from "@/lib/write-up-shared";

export function PersonNotes({
  personId,
  personName,
  notes,
  writeUp,
}: {
  personId: string;
  personName: string;
  notes: Note[];
  /** "Write it up" defaults (lib/actions/write-up.ts). */
  writeUp?: { format: NoteFormat; aiOn: boolean; org: boolean };
}) {
  const [writing, setWriting] = useState(false);
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await createNoteSafe({
        content,
        personId,
        tzOffset: new Date().getTimezoneOffset(),
      });
      if (result.ok) {
        setContent("");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-3">
      <form onSubmit={handleAdd} className="space-y-2 card p-3">
        {error && <p className="text-xs text-danger">{error}</p>}
        <Dictate value={content} onChange={setContent}>
          <textarea
            {...PROSE_INPUT}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              autoGrow(e.currentTarget);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleAdd(e);
            }}
            placeholder={`Note about ${personName}...`}
            className="input min-h-[60px] resize-none"
            disabled={pending}
          />
        </Dictate>
        <div className="flex flex-wrap justify-end gap-2">
          {writeUp && (
            <button
              type="button"
              onClick={() => setWriting(true)}
              title="Turn a rough recap into a clear, structured note"
              className="mr-auto rounded-full border border-border px-3 py-1.5 text-sm text-text hover:bg-bg-hover"
            >
              ✎ Write it up
            </button>
          )}
          <button
            type="button"
            onClick={() => openFullScreenNote(router, content, personId)}
            title="Write a longer note on its own page"
            className="rounded-full px-3 py-1.5 text-sm text-text-muted hover:bg-bg-hover hover:text-text"
          >
            ⤢ Full screen
          </button>
          <Button type="submit" disabled={pending || !content.trim()}>
            {pending ? "Saving..." : "Add note"}
          </Button>
        </div>
      </form>
      {writeUp && writing && (
        <WriteUp
          open={writing}
          onClose={() => {
            setWriting(false);
            setContent("");
          }}
          personId={personId}
          personName={personName}
          initialText={content}
          defaultFormat={writeUp.format}
          aiOn={writeUp.aiOn}
          showClinicalFormats={writeUp.org}
        />
      )}

      {notes.length === 0 ? (
        <EmptyState message="No notes yet." />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {notes.map((note) => (
            <NoteCard key={note.id} note={note} editable />
          ))}
        </div>
      )}
    </div>
  );
}
