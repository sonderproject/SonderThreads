"use client";

import { useEffect, useState, useTransition } from "react";
import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { shareInviteLink } from "@/lib/actions/calendar-invites";

/**
 * Send an invitation by text, WhatsApp or any app: the phone's share sheet (or a copied link
 * on a computer). The link opens a page with the event, "add to calendar" buttons and an
 * optional sign-up; it never shows who else is invited.
 */
export function ShareInvite({ id, title }: { id: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  async function link(): Promise<string | null> {
    if (url) return url;
    const result = await shareInviteLink(id);
    if ("error" in result) {
      setNote(result.error);
      return null;
    }
    setUrl(result.url);
    return result.url;
  }

  // Fetch the link up front: Safari only opens the share sheet right after a tap, not after a wait.
  useEffect(() => {
    void link();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function share(value: string) {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: `${title}: add it to your calendar`, url: value });
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    await copy(value);
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNote("Link copied. Paste it into a text or any app.");
    } catch {
      setNote("Copy the link below.");
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      <p className="text-sm font-medium text-text">Send it by text or any app</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={() => {
          if (url) void share(url);
          else start(async () => { const value = await link(); if (value) await share(value); });
        }}>
          <Share2 className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Share invite
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => start(async () => {
          const value = await link();
          if (value) await copy(value);
        })}>
          <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Copy link
        </Button>
      </div>
      {url && <p className="break-all text-xs text-text-muted">{url}</p>}
      {note && <p role="status" className="text-xs text-text-muted">{note}</p>}
    </div>
  );
}
