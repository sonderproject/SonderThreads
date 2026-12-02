import { alertOwner, logEvent } from "@/lib/events";
import { isBillingProblem } from "./billing-problem";

/**
 * AI provider billing problems (Dec 2, 2026): when OpenAI or Anthropic says the account is out of credit
 * (or the key stopped working), voice and smart features quietly fall back for everyone. Email the owner
 * at once, at most every 6 hours per provider. Never includes what users said or wrote.
 */
const BILLING: Record<"openai" | "anthropic", { name: string; link: string }> = {
  openai: { name: "OpenAI", link: "https://platform.openai.com/settings/organization/billing/overview" },
  anthropic: { name: "Anthropic", link: "https://console.anthropic.com/settings/billing" },
};

export async function reportProviderFailure(provider: "openai" | "anthropic", status: number, body: string): Promise<void> {
  if (!isBillingProblem(status, body)) return;
  const p = BILLING[provider];
  const reason = status === 401 ? "its API key was refused" : "it says the account is out of credit";
  await logEvent("ai.billing", `${p.name} stopped working: ${reason}`, { level: "error", meta: { provider, status } }).catch(() => undefined);
  await alertOwner(
    `${p.name} stopped working: ${reason}`,
    [
      `Voice and smart features are using the simpler built-in rules until this is fixed${provider === "openai" ? ", and voice transcription is failing" : ""}.`,
      status === 401 ? `Check the API key in Vercel, then redeploy.` : `Add credit (and turn on auto-recharge): ${p.link}`,
    ],
    { everyMinutes: 360 },
  ).catch(() => undefined);
}
