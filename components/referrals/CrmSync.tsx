"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rotateReferralApiKey, rotateWebhookSecret, saveReferralWebhook, sendTestWebhook } from "@/lib/actions/friend-referrals";

const primary = "rounded-full bg-accent px-4 py-1.5 text-sm font-semibold text-bg hover:bg-accent-dim disabled:opacity-60";
const ghost = "rounded-full border border-border px-3 py-1.5 text-sm font-medium text-text hover:bg-bg-hover disabled:opacity-60";

/** Shown once: a new secret or API key. Never put in a URL, saved hashed (keys) or server-only (secrets). */
function OneTime({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flag space-y-1.5 text-sm">
      <p className="font-medium">{label}: copy it now, it won&apos;t be shown again.</p>
      <div className="flex flex-wrap gap-2">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} className="input min-w-0 flex-1 font-mono text-xs" aria-label={label} />
        <button
          type="button"
          className={ghost}
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => undefined);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

/**
 * Referrals → CRM sync (Admins, Business): the outbound webhook (signed, public https only),
 * a test event, the signing secret, and the API key for the conversion API.
 */
export function CrmSync({
  webhookUrl,
  includeContacts,
  hasSecret,
  apiKeyHint,
  appUrl,
}: {
  webhookUrl: string | null;
  includeContacts: boolean;
  hasSecret: boolean;
  apiKeyHint: string | null;
  appUrl: string;
}) {
  const router = useRouter();
  const [url, setUrl] = useState(webhookUrl ?? "");
  const [contacts, setContacts] = useState(includeContacts);
  const [secret, setSecret] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<void>) =>
    start(async () => {
      setNote(null);
      await fn();
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-text">Send referrals to your CRM</h2>
          <p className="text-xs text-text-muted">
            Surfdesk posts a signed JSON event to this address when a referral comes in (<code>referral.submitted</code>) and when it earns its reward
            (<code>referral.reward_earned</code>). Works with Zapier or Make (&quot;Catch hook&quot;), HubSpot, Pipedrive, Jobber or Google Sheets through
            them, or your own server. Each request has an <code>X-Surfdesk-Signature</code> header (HMAC-SHA256 of <code>timestamp.body</code>).
          </p>
        </div>
        <label className="block space-y-1">
          <span className="text-xs text-text-muted">Webhook address (https only)</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.zapier.com/hooks/catch/…" className="input font-mono text-xs" maxLength={500} />
        </label>
        <label className="flex items-start gap-2 text-sm text-text">
          <input type="checkbox" checked={contacts} onChange={(e) => setContacts(e.target.checked)} className="mt-1" />
          <span>
            Include the friend&apos;s name, email and phone
            <span className="block text-xs text-text-muted">
              Your CRM needs these to create the contact. They leave Surfdesk only to this address. Without it, events carry the referral id, status
              and dates.
            </span>
          </span>
        </label>
        {note && (
          <p role="status" className={note.ok ? "text-sm text-accent" : "flag text-sm"}>
            {note.text}
          </p>
        )}
        {secret && <OneTime label="Signing secret" value={secret} />}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            className={primary}
            onClick={() =>
              run(async () => {
                const r = await saveReferralWebhook({ url, includeContacts: contacts });
                if (!r.ok) return setNote({ ok: false, text: r.error });
                if (r.data.secret) setSecret(r.data.secret);
                setNote({ ok: true, text: url.trim() ? "Saved." : "Webhook removed." });
              })
            }
          >
            Save
          </button>
          {webhookUrl && (
            <button
              type="button"
              disabled={pending}
              className={ghost}
              onClick={() =>
                run(async () => {
                  const r = await sendTestWebhook();
                  if (!r.ok) return setNote({ ok: false, text: r.error });
                  setNote(r.data.delivered ? { ok: true, text: "Test event delivered." } : { ok: false, text: `Not delivered: ${r.data.error}` });
                })
              }
            >
              Send test event
            </button>
          )}
          {webhookUrl && hasSecret && (
            <button
              type="button"
              disabled={pending}
              className={ghost}
              onClick={() =>
                run(async () => {
                  if (!confirm("Make a new signing secret? The current one stops working right away.")) return;
                  const r = await rotateWebhookSecret();
                  if (!r.ok) return setNote({ ok: false, text: r.error });
                  setSecret(r.data.secret);
                })
              }
            >
              New signing secret
            </button>
          )}
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <div>
          <h2 className="text-sm font-semibold text-text">Let your CRM mark rewards earned</h2>
          <p className="text-xs text-text-muted">
            When the sale or first appointment happens in another system, it can tell Surfdesk. Find the referral by its id, or the friend&apos;s
            email or phone. Up to 60 calls an hour.
          </p>
        </div>
        <pre className="overflow-x-auto rounded-xl bg-bg-raised p-3 text-xs text-text">
{`POST ${appUrl}/api/v1/referrals/convert
Authorization: Bearer <your API key>
Content-Type: application/json

{ "email": "friend@example.com" }`}
        </pre>
        <p className="text-xs text-text-muted">{apiKeyHint ? `Current key ends in ${apiKeyHint.replace("…", "")}.` : "No API key yet."}</p>
        {key && <OneTime label="API key" value={key} />}
        <button
          type="button"
          disabled={pending}
          className={ghost}
          onClick={() =>
            run(async () => {
              if (apiKeyHint && !confirm("Make a new API key? The current one stops working right away.")) return;
              const r = await rotateReferralApiKey();
              if (!r.ok) return setNote({ ok: false, text: r.error });
              setKey(r.data.key);
            })
          }
        >
          {apiKeyHint ? "Make a new API key" : "Create API key"}
        </button>
      </section>
    </div>
  );
}
