"use client";

import { Clock, Mic, Wand2 } from "lucide-react";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Dictate } from "@/components/voice/Dictate";
import { draftWriteUp, noteContext, saveWriteUp } from "@/lib/actions/write-up";
import { FORMAT_DEFS, NOTE_FORMATS, type NoteFormat } from "@/lib/write-up-shared";
import { addPhrase, roleOf, sameAsLast, type Phrase, type SectionRole } from "@/lib/note-draft";
import { PROSE_INPUT } from "@/lib/input-props";

type Ctx = Extract<Awaited<ReturnType<typeof noteContext>>, { ok: true }>["data"];
type FollowUp = { title: string; due: string | null };

const chip = "rounded-full border border-border-subtle bg-bg-raised px-2.5 py-1 text-xs text-text-muted hover:border-accent hover:text-text";
/** Learned from the user's own notes and habits: a touch of accent so "yours" stands out. */
const chipMine = "rounded-full border border-accent/40 bg-accent-soft px-2.5 py-1 text-xs text-accent hover:border-accent";

/** YYYY-MM-DD in the user's own day, `days` from today. */
function localDay(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * A note that mostly writes itself (Nov 30, 2026). It opens already filled in from the visit and the
 * last note's plan; tap phrases to add more; "Same as last time" copies the last note; or describe it
 * in your own words and let AI write it up. Nothing is saved until "Save note".
 */
export function WriteUp({
  open,
  onClose,
  personId,
  personName,
  initialText = "",
  checkInId = null,
}: {
  open: boolean;
  onClose: () => void;
  personId: string;
  personName: string;
  initialText?: string;
  /** The visit this note is about (just logged); else the person's latest visit from the last day. */
  checkInId?: string | null;
}) {
  const router = useRouter();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [format, setFormat] = useState<NoteFormat | null>(null);
  const [sections, setSections] = useState<Record<string, string>>({});
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [dropped, setDropped] = useState<Set<string>>(new Set());
  const [used, setUsed] = useState<string[]>([]);
  const [describing, setDescribing] = useState(Boolean(initialText.trim()));
  const [rough, setRough] = useState(initialText);
  const [more, setMore] = useState<SectionRole | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tz = () => new Date().getTimezoneOffset();
  const first = personName.split(" ")[0];

  const load = useCallback(
    (f?: NoteFormat) => {
      start(async () => {
        const r = await noteContext({ personId, checkInId, tzOffset: tz(), format: f });
        if (!r.ok) return setError(r.error);
        setCtx(r.data);
        setFormat(r.data.format);
        setSections(r.data.draft);
      });
    },
    [personId, checkInId],
  );
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  function addFollowUps(list: FollowUp[]) {
    setFollowUps((cur) => [...cur, ...list.filter((f, i) => !cur.some((x) => x.title.toLowerCase() === f.title.toLowerCase()) && list.findIndex((y) => y.title === f.title) === i)]);
  }

  function tap(sectionKey: string, p: Phrase) {
    setSections((s) => ({ ...s, [sectionKey]: addPhrase(s[sectionKey] ?? "", p.text) }));
    setUsed((u) => [...u, p.text]);
    if (p.task) addFollowUps([{ title: p.task.title.replace("{first}", first), due: p.task.days === null ? null : localDay(p.task.days) }]);
  }

  function writeFromWords(textOverride?: string) {
    if (!format) return;
    const text = textOverride ?? rough;
    setError(null);
    start(async () => {
      const r = await draftWriteUp({ personId, rough: text, format, tzOffset: tz() });
      if (!r.ok) return setError(r.error);
      setSections(r.data.sections);
      addFollowUps(r.data.followUps);
      setDescribing(false);
    });
  }

  function polish() {
    if (!format) return;
    const text = FORMAT_DEFS[format].sections
      .map((s) => (sections[s.key]?.trim() ? `${s.label}: ${sections[s.key].trim()}` : ""))
      .filter(Boolean)
      .join("\n");
    writeFromWords(text);
  }

  function save() {
    if (!format) return;
    setError(null);
    start(async () => {
      const r = await saveWriteUp({ personId, format, sections, followUps: followUps.filter((f) => !dropped.has(f.title)), tzOffset: tz(), phrases: used });
      if (!r.ok) return setError(r.error);
      setDone(r.data.tasks ? `Note saved, with ${r.data.tasks} follow-up ${r.data.tasks === 1 ? "task" : "tasks"}.` : "Note saved.");
      router.refresh();
    });
  }

  const close = () => onClose();
  const def = format ? FORMAT_DEFS[format] : null;
  /** The section a "since last time" item goes in: the first "what we did" section, else the first one. */
  const didKey = def ? (def.sections.find((s) => roleOf(s.key) === "did") ?? def.sections[0]).key : null;
  const recap = ctx?.recap;
  const hasRecap = Boolean(recap && (recap.goal || recap.lastNote || recap.openTasks.length));
  const formats = ctx?.org ? NOTE_FORMATS : (["summary", "dap"] as NoteFormat[]);
  const last = ctx && format ? sameAsLast(format, ctx.last) : null;

  return (
    <Modal open={open} onClose={close} title={`Note · ${personName}`}>
      <div className="space-y-4">
        {done ? (
          <div className="space-y-3">
            <p role="status" className="text-sm text-accent">
              ✓ {done}
            </p>
            <Button type="button" onClick={close}>
              Close
            </Button>
          </div>
        ) : !ctx || !def || !format ? (
          error ? <p className="text-sm text-danger">{error}</p> : <p className="text-sm text-text-muted">Getting your note ready…</p>
        ) : describing ? (
          <>
            <label className="block space-y-1">
              <span className="text-sm text-text">What happened? Say it or type it, in your own words.</span>
              <Dictate value={rough} onChange={setRough}>
                <textarea {...PROSE_INPUT} value={rough} onChange={(e) => setRough(e.target.value)} rows={6} placeholder={`Met with ${first} today…`} className="input min-h-[140px]" />
              </Dictate>
            </label>
            <p className="text-xs text-text-muted">
              {ctx.aiOn ? "Surfdesk writes it up as a " + def.short + " note for you to check. Please leave out health details." : "AI writing is off, so your words go in the first section."}
            </p>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setDescribing(false)}>
                Back
              </Button>
              <Button type="button" onClick={() => writeFromWords()} disabled={pending || rough.trim().length < 5}>
                {pending ? "Writing…" : "Write it up"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={format}
                onChange={(e) => {
                  const f = e.target.value as NoteFormat;
                  setFormat(f);
                  load(f);
                }}
                className="input w-auto"
                aria-label="Note format"
              >
                {formats.map((f) => (
                  <option key={f} value={f}>
                    {FORMAT_DEFS[f].label}
                  </option>
                ))}
              </select>
              {last && (
                <button type="button" onClick={() => setSections(last)} className="rounded-full border border-border px-3 py-1.5 text-sm text-text hover:bg-bg-hover">
                  ↺ Same as last time
                </button>
              )}
              <button type="button" onClick={() => setDescribing(true)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-text hover:bg-bg-hover">
                <Mic className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Describe it instead
              </button>
            </div>
            <p className="text-sm text-text-muted">
              {ctx.hasVisit ? "Filled in from the visit. " : ""}Tap phrases to add them, or type. Nothing saves until you tap Save note.
            </p>

            {hasRecap && recap && didKey && (
              <div className="space-y-2 rounded-xl border border-border-subtle bg-bg-raised p-3 text-sm">
                <p className="eyebrow">Since last time</p>
                {recap.goal && (
                  <p className="text-text">
                    <span className="text-text-muted">Goal · </span>{recap.goal}
                  </p>
                )}
                {recap.lastNote && (
                  <p className="text-text-muted">
                    <span className="text-text">{recap.lastNote.date}</span> · {recap.lastNote.text}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {recap.goal && (
                    <button type="button" onClick={() => tap(didKey, { text: `Worked toward goal: ${recap.goal}` })} className={chip}>
                      + Progress on goal
                    </button>
                  )}
                  {recap.openTasks.map((t) => (
                    <button key={t} type="button" onClick={() => tap(didKey, { text: `Followed up on: ${t}` })} className={chip}>
                      + Followed up: {t}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {def.sections.map((s) => {
              const role = roleOf(s.key);
              const list = ctx.phrases[role] ?? [];
              const shown = more === role ? list : list.slice(0, 5);
              return (
                <div key={s.key} className="space-y-1.5">
                  <label className="block space-y-1">
                    <span className="text-sm font-semibold text-text">{s.label}</span>
                    <textarea
                      {...PROSE_INPUT}
                      value={sections[s.key] ?? ""}
                      onChange={(e) => setSections({ ...sections, [s.key]: e.target.value })}
                      rows={Math.min(6, Math.max(2, Math.ceil((sections[s.key]?.length ?? 0) / 60) + 1))}
                      placeholder={s.hint}
                      className="input"
                    />
                  </label>
                  {list.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {shown.map((p) => (
                        <button
                          key={p.text}
                          type="button"
                          onClick={() => tap(s.key, p)}
                          title={p.mine ? "You write this often" : undefined}
                          className={p.mine ? chipMine : chip}
                        >
                          + {p.text}
                          {p.task ? <Clock className="ml-1 inline h-3 w-3 -translate-y-px" strokeWidth={1.5} aria-label="adds a follow-up" /> : null}
                        </button>
                      ))}
                      {list.length > 5 && more !== role && (
                        <button type="button" onClick={() => setMore(role)} className="px-1 text-xs text-accent hover:underline">
                          More…
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {ctx.usual.filter((u) => !followUps.some((f) => f.title.toLowerCase() === u.title.toLowerCase())).length > 0 && (
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-text">Your usual follow-ups</p>
                <div className="flex flex-wrap gap-1.5">
                  {ctx.usual
                    .filter((u) => !followUps.some((f) => f.title.toLowerCase() === u.title.toLowerCase()))
                    .map((u) => (
                      <button key={u.title} type="button" onClick={() => addFollowUps([{ title: u.title, due: localDay(u.days) }])} className={chipMine}
                        title={`You've set this for ${u.people} people`}>
                        + {u.title} · in {u.days} {u.days === 1 ? "day" : "days"}
                      </button>
                    ))}
                </div>
              </div>
            )}

            {followUps.length > 0 && (
              <fieldset className="space-y-2 border-t border-border-subtle pt-3">
                <legend className="text-sm font-semibold text-text">Follow-up tasks</legend>
                {followUps.map((f, i) => (
                  <label key={i} className="flex items-start gap-2 text-sm text-text">
                    <input
                      type="checkbox"
                      checked={!dropped.has(f.title)}
                      onChange={(e) => {
                        const next = new Set(dropped);
                        if (e.target.checked) next.delete(f.title);
                        else next.add(f.title);
                        setDropped(next);
                      }}
                      className="mt-1"
                    />
                    <span>
                      {f.title}
                      {f.due && <span className="text-text-muted"> · {new Date(`${f.due}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            {error && <p className="text-sm text-danger">{error}</p>}
            {/* Pinned to the bottom of the box so Save is always in reach, however long the note. */}
            <div className="sticky -bottom-5 -mx-5 flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle bg-bg-raised px-5 py-3">
              {ctx.aiOn && (
                <button type="button" onClick={polish} disabled={pending} className="mr-auto inline-flex items-center gap-1.5 text-sm text-accent hover:underline disabled:opacity-50">
                  {pending ? "Working…" : <><Wand2 className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Polish the wording</>}
                </button>
              )}
              <Button type="button" variant="ghost" onClick={close} disabled={pending}>
                Skip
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
