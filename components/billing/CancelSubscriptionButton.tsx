"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Modal } from "@/components/ui/Modal";
import { acceptSaveOffer, cancelSubscription, noteCancelStep } from "@/lib/actions/billing";
import { CANCEL_REASONS, type CancelReason } from "@/lib/billing-messages";

function Submit({ children, className }: { children: string; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${className} w-full disabled:opacity-60`}>
      {pending ? "One moment…" : children}
    </button>
  );
}

const primary = "rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-bg hover:bg-accent-dim";
const plain = "rounded-full border border-border px-5 py-2.5 text-sm font-medium text-text hover:bg-bg-hover";

/**
 * Cancel flow (Phase 5, Dec 7, 2026), never more than needed:
 * 1. "What's making you leave Surfdesk?" one tap, optional note, or Skip.
 * 2. Eligible individuals: the one-time "$5 for 2 months" offer; "No thanks, cancel" cancels at once and shows the end day.
 *    Everyone else: confirm, with the exact day access ends.
 * The reason and note ride along in hidden fields; canceling never depends on them.
 */
export function CancelSubscriptionButton({
  offer,
  accessUntil,
  trialing,
}: {
  offer: boolean;
  /** "Fri, Jan 3, 2027" */
  accessUntil: string;
  trialing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"reason" | "offer" | "confirm">("reason");
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [note, setNote] = useState("");
  const after = trialing
    ? `Your free trial keeps running until ${accessUntil}, and you won't be charged.`
    : `You keep full access until ${accessUntil}, and you won't be charged again.`;

  const start = () => {
    setStep("reason");
    setReason(null);
    setNote("");
    setOpen(true);
    void noteCancelStep("started").catch(() => {});
  };
  const next = () => {
    if (offer) {
      setStep("offer");
      void noteCancelStep("offer_shown").catch(() => {});
    } else setStep("confirm");
  };
  const hidden = (
    <>
      <input type="hidden" name="reason" value={reason ?? ""} />
      <input type="hidden" name="note" value={reason ? note : ""} />
      <input type="hidden" name="offer_shown" value={offer ? "1" : ""} />
    </>
  );

  return (
    <>
      <button type="button" onClick={start} className="rounded-full border border-danger px-4 py-2 text-sm font-medium text-danger hover:bg-bg-hover">
        Cancel subscription
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={step === "reason" ? "What's making you leave Surfdesk?" : step === "offer" ? "Before you go" : "Cancel subscription?"}
      >
        {step === "reason" && (
          <div className="space-y-4">
            <p className="text-sm text-text-muted">Optional. It helps us make Surfdesk better.</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Reason for leaving">
              {CANCEL_REASONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  role="radio"
                  aria-checked={reason === r.key}
                  onClick={() => setReason(reason === r.key ? null : r.key)}
                  className={`rounded-full border px-3 py-1.5 text-sm ${reason === r.key ? "border-accent bg-accent-soft text-text" : "border-border text-text-muted hover:bg-bg-hover"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {reason && (
              <label className="block space-y-1">
                <span className="text-sm text-text">Anything else? (optional)</span>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="input" />
              </label>
            )}
            <button type="button" onClick={next} className={`${primary} w-full`}>
              Continue
            </button>
            <button type="button" onClick={() => { setReason(null); next(); }} className={`${plain} w-full`}>
              Skip
            </button>
          </div>
        )}
        {step === "offer" && (
          <div className="space-y-4">
            <div className="space-y-2 rounded-2xl bg-accent-soft p-4">
              <p className="eyebrow text-accent">A thank-you, just for you</p>
              <p className="font-display text-3xl font-light tabular-nums text-text">
                $5<span className="ml-1 font-sans text-base text-text-muted">/ month for 2 months</span>
              </p>
              <p className="text-sm text-text-muted">Less than a cup of coffee. Then it&apos;s $9 a month again, and you can still cancel any time.</p>
            </div>
            <form action={acceptSaveOffer}>
              {hidden}
              <Submit className={primary}>Keep Surfdesk for $5</Submit>
            </form>
            <form action={cancelSubscription}>
              {hidden}
              <Submit className={plain}>No thanks, cancel</Submit>
            </form>
            <p className="text-xs text-text-muted">You can cancel now. This offer is optional. If you cancel: {after}</p>
          </div>
        )}
        {step === "confirm" && (
          <div className="space-y-4">
            <p className="text-sm text-text">{after}</p>
            <p className="text-sm text-text-muted">Your data stays yours: you can still see and export everything.</p>
            <form action={cancelSubscription}>
              {hidden}
              <Submit className="rounded-full border border-danger px-5 py-2.5 text-sm font-semibold text-danger hover:bg-bg-hover">
                Cancel subscription
              </Submit>
            </form>
            <button type="button" onClick={() => setOpen(false)} className={`${plain} w-full`}>
              Keep my plan
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}
