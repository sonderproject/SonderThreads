"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyLandingOffer } from "@/lib/actions/friend-referrals";
import { REFERRAL_OFFER_KEY } from "@/lib/referral-offer";

/** Offers the "Give X, Get Y" a visitor designed on /referral-program (kept in this browser for 30 days). */
export function OfferFromLanding() {
  const router = useRouter();
  const [saved, setSaved] = useState<{ reward: string; offer: string } | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(REFERRAL_OFFER_KEY) ?? "null") as { at?: number; reward?: string; offer?: string } | null;
      if (d?.at && Date.now() - d.at < 30 * 864e5 && (d.reward || d.offer)) setSaved({ reward: d.reward ?? "", offer: d.offer ?? "" });
    } catch {
      /* nothing saved */
    }
  }, []);
  if (!saved) return null;
  const forget = () => {
    try {
      localStorage.removeItem(REFERRAL_OFFER_KEY);
    } catch {
      /* ignore */
    }
    setSaved(null);
  };
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <p className="text-sm text-text">
        Use the offer you designed? <span className="text-text-muted">Friend gets “{saved.offer}”, your client gets “{saved.reward}”.</span>
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await applyLandingOffer(saved);
              if (r.ok) {
                forget();
                router.refresh();
              }
            })
          }
          className="rounded-full bg-accent px-3 py-1.5 text-sm font-semibold text-bg hover:bg-accent-dim"
        >
          Use it
        </button>
        <button type="button" onClick={forget} className="text-sm text-text-muted hover:text-text">
          No thanks
        </button>
      </div>
    </div>
  );
}
