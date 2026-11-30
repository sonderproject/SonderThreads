"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { track } from "@vercel/analytics";

import { REFERRAL_OFFER_KEY } from "@/lib/referral-offer";

function slug(name: string): string {
  const s = name.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28);
  return s.length >= 3 ? s : "your-business";
}

/**
 * /referral-program: "Customize & preview". Edit a sample business name and the two-sided offer and
 * watch a phone-sized referral page and its QR code update. Nothing is sent anywhere; the offer is
 * kept in this browser and offered again inside the app after sign-up.
 */
export function ReferralPreview({ page }: { page: string }) {
  const [name, setName] = useState("Ana's Salon");
  const [reward, setReward] = useState("$20 off your next visit");
  const [offer, setOffer] = useState("$20 off your first visit");
  const [qr, setQr] = useState("");
  const url = `thesurfdesk.app/r/${slug(name)}`;

  useEffect(() => {
    let live = true;
    QRCode.toString(`https://${url}`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } })
      .then((svg) => live && setQr(svg))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [url]);

  // Keep what they designed for after sign-up (this browser only).
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(REFERRAL_OFFER_KEY, JSON.stringify({ at: Date.now(), name: name.slice(0, 80), reward: reward.slice(0, 80), offer: offer.slice(0, 80) }));
      } catch {
        /* storage blocked */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [name, reward, offer]);

  const field = "w-full rounded-xl border px-3 py-2 text-sm outline-none transition-colors focus:border-[var(--band-accent)]";
  const fieldStyle = { background: "var(--band-raised)", borderColor: "var(--band-line)", color: "var(--band-fg)" } as const;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
      <form className="space-y-4" onSubmit={(e) => e.preventDefault()} onChange={() => track("Referral Preview Edit", { page })}>
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.2em]" style={{ color: "var(--band-muted)" }}>
            Your business
          </span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={field} style={fieldStyle} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.2em]" style={{ color: "var(--band-muted)" }}>
            Your client gets
          </span>
          <input value={reward} onChange={(e) => setReward(e.target.value)} maxLength={60} className={field} style={fieldStyle} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs uppercase tracking-[0.2em]" style={{ color: "var(--band-muted)" }}>
            Their friend gets
          </span>
          <input value={offer} onChange={(e) => setOffer(e.target.value)} maxLength={60} className={field} style={fieldStyle} />
        </label>
        <p className="text-xs" style={{ color: "var(--band-muted)" }}>
          A preview with sample text. When you sign up, Surfdesk offers to start your program with this offer.
        </p>
      </form>

      {/* A phone-sized referral page, drawn with the app's own look. */}
      <div className="mx-auto w-[270px] rounded-[34px] border border-border bg-bg p-2 shadow-[var(--shadow-card)]" aria-label="Preview of your referral page">
        <div className="space-y-3 rounded-[26px] bg-bg px-4 py-5 text-text">
          <p className="text-center text-[10px] uppercase tracking-[0.25em] text-text-faint">{name || "Your business"}</p>
          <p className="text-center font-display text-lg leading-snug">Give a friend a great first visit</p>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="card space-y-0.5 p-2 text-center">
              <p className="text-[9px] uppercase tracking-[0.15em] text-text-faint">Your friend gets</p>
              <p className="text-xs font-medium leading-tight">{offer || "—"}</p>
            </div>
            <div className="card space-y-0.5 p-2 text-center">
              <p className="text-[9px] uppercase tracking-[0.15em] text-text-faint">You get</p>
              <p className="text-xs font-medium leading-tight">{reward || "—"}</p>
            </div>
          </div>
          <div className="space-y-1.5" aria-hidden>
            <div className="h-7 rounded-lg border border-border bg-bg-raised" />
            <div className="h-7 rounded-lg border border-border bg-bg-raised" />
            <div className="h-8 rounded-full bg-accent" />
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-border-subtle p-2">
            <div className="h-16 w-16 shrink-0 rounded-md bg-white p-1 [&_svg]:h-full [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR code" role="img" />
            <p className="min-w-0 break-all text-[10px] leading-snug text-text-muted">{url}</p>
          </div>
          <p className="text-center text-[9px] text-text-faint">Powered by Surfdesk</p>
        </div>
      </div>
    </div>
  );
}
