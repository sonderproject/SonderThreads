"use client";

import { FileText } from "lucide-react";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { LetterKind } from "@/lib/client-letter-shared";

/**
 * "Letter" on a client's profile: an enrollment letter or a program summary as a PDF, on the
 * organization's letterhead, signed by the staff member. The details go in the request body,
 * never the URL. Each letter is logged for the organization.
 */
export function ClientLetter({
  personId,
  personName,
  defaultKind,
  hasBirthday,
  programs,
  signer,
}: {
  personId: string;
  personName: string;
  defaultKind: LetterKind;
  hasBirthday: boolean;
  /** The client's programs, offered for the signature line. */
  programs: string[];
  signer: { name: string; title: string; email: string; phone: string };
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<LetterKind>(defaultKind);
  const [to, setTo] = useState("To whom it may concern");
  const [dob, setDob] = useState(false);
  const [extra, setExtra] = useState("");
  const [s, setS] = useState({ ...signer, program: programs[0] ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/people/${personId}/letter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          to,
          dob,
          extra,
          signerName: s.name,
          signerTitle: s.title,
          signerProgram: s.program,
          signerEmail: s.email,
          signerPhone: s.phone,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Couldn't make the letter. Try again.");
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "Letter.pdf";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make the letter. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const field = "input";
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDone(false);
          setOpen(true);
        }}
        className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm text-text hover:bg-bg-hover"
        title="Make an enrollment letter or a program summary as a PDF"
      >
        <FileText className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Letter
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title={`Letter · ${personName}`}>
          <div className="space-y-4">
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-semibold text-text">Type</legend>
              <label className="flex items-start gap-2 text-sm text-text">
                <input type="radio" name="kind" checked={kind === "enrollment"} onChange={() => setKind("enrollment")} className="mt-1" />
                <span>
                  Enrollment letter
                  <span className="block text-xs text-text-muted">Confirms they&apos;re enrolled with you, and since when.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-text">
                <input type="radio" name="kind" checked={kind === "summary"} onChange={() => setKind("summary")} className="mt-1" />
                <span>
                  Program summary
                  <span className="block text-xs text-text-muted">When they joined, their goal, whether they reached it, and how it ended.</span>
                </span>
              </label>
            </fieldset>

            <label className="block space-y-1">
              <span className="text-sm text-text">To</span>
              <input value={to} onChange={(e) => setTo(e.target.value)} maxLength={120} className={field} />
            </label>
            {hasBirthday && (
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" checked={dob} onChange={(e) => setDob(e.target.checked)} />
                Include date of birth
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-sm text-text">
                Anything to add? <span className="text-text-faint">(optional)</span>
              </span>
              <textarea value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={600} rows={2} className={field} placeholder="One or two sentences" />
            </label>

            <fieldset className="space-y-2 border-t border-border-subtle pt-3">
              <legend className="text-sm font-semibold text-text">Signed by</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <input aria-label="Your name" placeholder="Your name" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} maxLength={80} className={field} />
                <input aria-label="Your title" placeholder="Your title (e.g. Case Manager)" value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} maxLength={80} className={field} />
                <input
                  aria-label="Program"
                  placeholder="Program"
                  list={`letter-programs-${personId}`}
                  value={s.program}
                  onChange={(e) => setS({ ...s, program: e.target.value })}
                  maxLength={120}
                  className={field}
                />
                <datalist id={`letter-programs-${personId}`}>
                  {programs.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
                <input aria-label="Your email" type="email" placeholder="Your email" value={s.email} onChange={(e) => setS({ ...s, email: e.target.value })} maxLength={254} className={field} />
                <input aria-label="Your phone" type="tel" placeholder="Your phone" value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} maxLength={40} className={field} />
              </div>
              <p className="text-xs text-text-muted">Your title is remembered for next time. Notes and case details are never included.</p>
            </fieldset>

            {error && <p className="text-sm text-danger">{error}</p>}
            {done && (
              <p role="status" className="text-sm text-accent">
                ✓ Downloaded. Check your Downloads folder.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="button" onClick={download} disabled={busy || !s.name.trim()}>
                {busy ? "Making PDF…" : "Download PDF"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
