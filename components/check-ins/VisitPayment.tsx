"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createVisitPaymentLink, setVisitPaid } from "@/lib/actions/payments";
import type { PaymentStatus } from "@/lib/payments";

const LABEL: Record<PaymentStatus, { text: string; tone: string }> = {
  paid: { text: "Paid", tone: "tag-v" },
  link_sent: { text: "Link sent", tone: "tag-e" },
  unpaid: { text: "Unpaid", tone: "tag-u" },
};

/**
 * A priced visit's payment (lib/payments.ts): its status, a one-tap Stripe payment link (copied and
 * ready to text or email from your own phone), and "Mark paid" for cash or card in person.
 */
export function VisitPayment({ checkInId, status, linkUrl, canLink }: { checkInId: string; status: PaymentStatus | null; linkUrl: string | null; canLink: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState(linkUrl);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown: PaymentStatus = status ?? "unpaid";

  const share = async (link: string) => {
    try {
      if (navigator.share) await navigator.share({ url: link, title: "Payment link" });
      else {
        await navigator.clipboard.writeText(link);
        setNote("Link copied. Paste it in a text or email.");
      }
    } catch {
      setNote(link);
    }
  };

  return (
    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      {/* Visits nobody has tracked yet get no tag, only quiet actions; "Unpaid" appears once someone marks it or sends a link. */}
      {status && <span className={`tag ${LABEL[status].tone}`}>{LABEL[status].text}</span>}
      {shown !== "paid" && canLink && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              if (url) return share(url);
              const r = await createVisitPaymentLink(checkInId);
              if (!r.ok) return setNote(r.error);
              setUrl(r.data.url);
              await share(r.data.url);
              router.refresh();
            })
          }
          className={status ? "font-medium text-accent hover:underline" : "text-text-faint hover:text-accent"}
        >
          {pending ? "Making link…" : url ? "Share payment link" : "Get payment link"}
        </button>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await setVisitPaid(checkInId, shown !== "paid");
            if (!r.ok) return setNote(r.error);
            router.refresh();
          })
        }
        className="text-text-faint hover:text-text"
      >
        {shown === "paid" ? "Mark unpaid" : "Mark paid"}
      </button>
      {note && (
        <span role="status" className="basis-full break-all text-text-muted">
          {note}
        </span>
      )}
    </span>
  );
}
