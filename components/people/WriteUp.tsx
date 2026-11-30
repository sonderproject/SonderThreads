"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Dictate } from "@/components/voice/Dictate";
import { draftWriteUp, saveWriteUp } from "@/lib/actions/write-up";
import { FORMAT_DEFS, NOTE_FORMATS, type NoteFormat, type WriteUpDraft } from "@/lib/write-up-shared";
import { PROSE_INPUT } from "@/lib/input-props";

/**
 * "Write it up": say or type a rough recap, get a structured note (DAP, BIRP, GIRP or a visit summary),
 * edit it, and save it on the person with any follow-up tasks you keep. Nothing saves without "Save note".
 */
export function WriteUp({
  open,
  onClose,
  personId,
  personName,
  initialText,
  defaultFormat,
  aiOn,
  showClinicalFormats,
}: {
  open: boolean;
  onClose: () => void;
  personId: string;
  personName: string;
  initialText: string;
  defaultFormat: NoteFormat;
  aiOn: boolean;
  /** DAP/BIRP/GIRP are offered to organizations; individuals just get the visit summary plus DAP. */
  showClinicalFormats: boolean;
}) {
  const router = useRouter();
  const [format, setFormat] = useState<NoteFormat>(defaultFormat);
  const [rough, setRough] = useState(initialText);
  const [draft, setDraft] = useState<(WriteUpDraft & { usedAi: boolean }) | null>(null);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tz = () => new Date().getTimezoneOffset();
  const formats = showClinicalFormats ? NOTE_FORMATS : (["summary", "dap"] as NoteFormat[]);

  function reset() {
    setDraft(null);
    setError(null);
    setDone(null);
    setKeep([]);
  }

  function write() {
    setError(null);
    start(async () => {
      const r = await draftWriteUp({ personId, rough, format, tzOffset: tz() });
      if (!r.ok) return setError(r.error);
      setDraft(r.data);
      setKeep(r.data.followUps.map(() => true));
    });
  }

  function save() {
    if (!draft) return;
    setError(null);
    start(async () => {
      const r = await saveWriteUp({
        personId,
        format,
        sections: draft.sections,
        followUps: draft.followUps.filter((_, i) => keep[i]),
        tzOffset: tz(),
      });
      if (!r.ok) return setError(r.error);
      setDone(r.data.tasks ? `Note saved, with ${r.data.tasks} follow-up ${r.data.tasks === 1 ? "task" : "tasks"}.` : "Note saved.");
      setRough("");
      setDraft(null);
      router.refresh();
    });
  }

  const def = FORMAT_DEFS[format];
  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={`Write it up · ${personName}`}
    >
      <div className="space-y-4">
        {done ? (
          <div className="space-y-3">
            <p role="status" className="text-sm text-accent">
              ✓ {done}
            </p>
            <Button
              type="button"
              onClick={() => {
                reset();
                onClose();
              }}
            >
              Close
            </Button>
          </div>
        ) : !draft ? (
          <>
            <label className="block space-y-1">
              <span className="text-sm text-text">Format</span>
              <select value={format} onChange={(e) => setFormat(e.target.value as NoteFormat)} className="input">
                {formats.map((f) => (
                  <option key={f} value={f}>
                    {FORMAT_DEFS[f].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-text">What happened? Say it or type it, in your own words.</span>
              <Dictate value={rough} onChange={setRough}>
                <textarea
                  {...PROSE_INPUT}
                  value={rough}
                  onChange={(e) => setRough(e.target.value)}
                  rows={6}
                  placeholder={`Met with ${personName.split(" ")[0]} today…`}
                  className="input min-h-[140px]"
                />
              </Dictate>
            </label>
            <p className="text-xs text-text-muted">
              {aiOn
                ? "Surfdesk turns this into a clear note. You'll check and edit it before anything is saved. Please leave out health details."
                : "AI writing is off, so your words go in the first section and you fill in the rest."}
            </p>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" onClick={write} disabled={pending || rough.trim().length < 5}>
                {pending ? "Writing…" : "Write it up"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-text-muted">Check it over and fix anything before saving. It&apos;s only saved when you tap Save note.</p>
            {def.sections.map((s) => (
              <label key={s.key} className="block space-y-1">
                <span className="text-sm font-semibold text-text">{s.label}</span>
                <textarea
                  {...PROSE_INPUT}
                  value={draft.sections[s.key] ?? ""}
                  onChange={(e) => setDraft({ ...draft, sections: { ...draft.sections, [s.key]: e.target.value } })}
                  rows={3}
                  placeholder={s.hint}
                  className="input"
                />
              </label>
            ))}
            {draft.followUps.length > 0 && (
              <fieldset className="space-y-2 border-t border-border-subtle pt-3">
                <legend className="text-sm font-semibold text-text">Follow-up tasks</legend>
                {draft.followUps.map((f, i) => (
                  <label key={i} className="flex items-start gap-2 text-sm text-text">
                    <input type="checkbox" checked={keep[i] ?? true} onChange={(e) => setKeep(keep.map((k, j) => (j === i ? e.target.checked : k)))} className="mt-1" />
                    <span>
                      {f.title}
                      {f.due && <span className="text-text-muted"> · {new Date(`${f.due}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={pending}>
                Back
              </Button>
              <Button type="button" onClick={save} disabled={pending}>
                {pending ? "Saving…" : "Save note"}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
