"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { advocateLink } from "@/lib/actions/friend-referrals";
import { markRewardRedeemed } from "@/lib/actions/friend-referrals";

export type PersonReferral = { id: string; name: string; status: string; statusLabel: string; tone: string; when: string };

/**
 * Profile → "Referral link & rewards" (Surfdesk Referrals): this client's personal link (Business),
 * the friends they sent and their rewards, and who referred them.
 */
export function PersonReferralCard({
  personId,
  existingUrl,
  canLink,
  business,
  canRedeem,
  sent,
  referredBy,
}: {
  personId: string;
  existingUrl: string | null;
  canLink: boolean;
  business: boolean;
  canRedeem: boolean;
  sent: PersonReferral[];
  referredBy: { name: string; personId: string | null } | null;
}) {
  const [url, setUrl] = useState(existingUrl);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const earned = sent.filter((r) => r.status === "reward_earned").length;
  const redeemed = sent.filter((r) => r.status === "reward_redeemed").length;

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="section-label">Referral link &amp; rewards</p>
        <p className="text-xs text-text-muted tabular-nums">
          {sent.length} sent · {earned} to give · {redeemed} given
        </p>
      </div>
      {referredBy && (
        <p className="text-sm text-text-muted">
          Referred by{" "}
          {referredBy.personId ? (
            <Link href={`/people/${referredBy.personId}`} className="text-accent hover:underline">
              {referredBy.name}
            </Link>
          ) : (
            referredBy.name
          )}
        </p>
      )}
      {business ? (
        canLink && (
          <div className="flex flex-wrap items-center gap-2">
            {url ? (
              <>
                <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="input min-w-0 flex-1 font-mono text-xs" aria-label="Personal referral link" />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      if (navigator.share) await navigator.share({ url, title: "Referral link" });
                      else {
                        await navigator.clipboard.writeText(url);
                        setNote("Copied. Text or email it to them.");
                      }
                    } catch {
                      /* the field is selectable */
                    }
                  }}
                  className="rounded-full bg-accent px-3 py-1.5 text-sm font-semibold text-bg hover:bg-accent-dim"
                >
                  Share
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await advocateLink(personId);
                    if (!r.ok) return setNote(r.error);
                    setUrl(r.data.url);
                  })
                }
                className="rounded-full border border-border px-3 py-1.5 text-sm font-medium text-text hover:bg-bg-hover"
              >
                {pending ? "Making link…" : "Make their personal referral link"}
              </button>
            )}
          </div>
        )
      ) : (
        <p className="text-xs text-text-muted">Personal referral links for each client come with Surfdesk Business. Your shared link is on the Referrals page.</p>
      )}
      {note && <p role="status" className="text-xs text-text-muted">{note}</p>}
      {sent.length > 0 && (
        <ul className="divide-y divide-border-subtle text-sm">
          {sent.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                {r.name} <span className={`tag ml-1 ${r.tone}`}>{r.statusLabel}</span>
                <span className="block text-xs text-text-faint">{r.when}</span>
              </span>
              {canRedeem && r.status === "reward_earned" && (
                <form action={markRewardRedeemed}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="back" value={`/people/${personId}`} />
                  <button className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-bg hover:bg-accent-dim">Mark reward redeemed</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
