"use client";

import { useEffect, useState, useTransition } from "react";
import { Fingerprint, Trash2 } from "lucide-react";
import { finishAddPasskey, listPasskeys, removePasskey, startAddPasskey } from "@/lib/actions/passkeys";
import { creationOptions, credentialJson, passkeysSupported } from "@/lib/webauthn-browser";

type Item = { id: string; name: string; created: string; lastUsed: string | null };

/**
 * Settings → Privacy & security: "Face or fingerprint sign-in" (Dec 2, 2026). Adds a passkey on this device
 * (Face ID, Touch ID, Windows Hello, Android fingerprint, or a password manager), lists them, removes them.
 */
export function PasskeysCard() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [supported, setSupported] = useState(true);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, start] = useTransition();

  const load = () => listPasskeys().then((r) => setItems(r.ok ? r.data : [])).catch(() => setItems([]));
  useEffect(() => {
    setSupported(passkeysSupported());
    load();
  }, []);

  function add() {
    setMsg(null);
    start(async () => {
      try {
        const s = await startAddPasskey();
        if (!s.ok) return setMsg({ text: s.error, bad: true });
        const cred = await navigator.credentials.create({ publicKey: creationOptions(s.data.options) });
        if (!cred) return setMsg({ text: "No passkey was made.", bad: true });
        const done = await finishAddPasskey(s.data.challengeId, credentialJson(cred as unknown as Parameters<typeof credentialJson>[0]));
        if (!done.ok) return setMsg({ text: done.error, bad: true });
        setMsg({ text: "Done. Next time, sign in with your face or fingerprint." });
        await load();
      } catch (err) {
        const name = err instanceof DOMException ? err.name : "";
        setMsg({ text: name === "NotAllowedError" ? "Cancelled." : "This device couldn't make a passkey.", bad: true });
      }
    });
  }

  function remove(id: string) {
    start(async () => {
      const r = await removePasskey(id);
      if (!r.ok) return setMsg({ text: r.error, bad: true });
      setMsg({ text: "Removed." });
      await load();
    });
  }

  return (
    <div className="space-y-3">
      {items && items.length > 0 && (
        <ul className="divide-y divide-border-subtle rounded-xl border border-border-subtle">
          {items.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <Fingerprint className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.75} aria-hidden />
                <span className="truncate text-text">{p.name}</span>
                <span className="shrink-0 text-xs text-text-faint">
                  {p.lastUsed ? `used ${new Date(p.lastUsed).toLocaleDateString()}` : `added ${new Date(p.created).toLocaleDateString()}`}
                </span>
              </span>
              <button type="button" onClick={() => remove(p.id)} disabled={busy} aria-label={`Remove ${p.name}`} className="shrink-0 rounded-full p-1.5 text-text-muted hover:bg-bg-hover hover:text-danger">
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {supported ? (
        <button type="button" onClick={add} disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-bg hover:bg-accent-dim">
          <Fingerprint className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          {busy ? "Waiting for your device…" : items?.length ? "Add this device too" : "Turn on for this device"}
        </button>
      ) : (
        <p className="text-sm text-text-muted">This browser can&apos;t use passkeys. Try Safari, Chrome or Edge.</p>
      )}
      {msg && <p className={`text-sm ${msg.bad ? "text-danger" : "text-accent"}`}>{msg.text}</p>}
    </div>
  );
}
