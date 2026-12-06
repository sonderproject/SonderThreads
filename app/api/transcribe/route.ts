import { NextResponse } from "next/server";
import { smartFeaturesOff, takeQuota } from "@/lib/usage";
import { getSessionUser } from "@/lib/session";
import { readOnlyReason } from "@/lib/billing";
import { logEvent } from "@/lib/events";
import { reportProviderFailure } from "@/lib/ai/credit-alert";
import { logAiRequest } from "@/lib/ai/usage-log";
import { usageFrom } from "@/lib/ai/costs";
import { query } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";

export const runtime = "nodejs";

const MAX_BYTES = 10 * 1024 * 1024; // ~several minutes of compressed speech; commands are seconds long

/**
 * Speech-to-text for voice commands on devices without built-in speech
 * recognition (notably iPhone home-screen apps). Signed-in users only, so
 * strangers can't run up the transcription bill.
 * Returns 501 when OPENAI_API_KEY isn't configured.
 */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  // The organization keeps voice on the device: 501 makes the app use the browser's own recognition.
  if (await smartFeaturesOff(user.id)) {
    return NextResponse.json({ error: "Voice uses this device's own speech recognition for your organization." }, { status: 501 });
  }
  // View-only accounts (trial or plan ended) don't use paid transcription: 501 falls back to the device's own.
  if (await readOnlyReason()) {
    return NextResponse.json({ error: "Voice uses this device's own speech recognition while your account is view-only." }, { status: 501 });
  }
  if (!(await takeQuota(user.id, "transcribe"))) {
    return NextResponse.json({ error: "You've used voice a lot just now. Type it, or try again in a little while." }, { status: 429 });
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    void logEvent("voice.no_key", "Voice tried, but OPENAI_API_KEY is empty on the server", { level: "error" });
    return NextResponse.json({ error: "Voice transcription isn't set up yet." }, { status: 501 });
  }

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: "No audio received." }, { status: 400 });
  }
  if (audio.size > MAX_BYTES) {
    return NextResponse.json({ error: "That recording is too long." }, { status: 413 });
  }

  const ext = audio.type.includes("mp4") || audio.type.includes("aac") ? "m4a" : "webm";
  const upstream = new FormData();
  upstream.append("file", audio, `voice.${ext}`);
  const model = process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe";
  upstream.append("model", model);
  // Spelling hints (Dec 6, 2026): the user's recent contacts' names, so "Andrew" isn't heard as "Adam".
  // Names already go to the same provider with every command; whisper-1 also accepts a prompt.
  const names = await query<{ display_name: string }>(
    `select display_name from people where ${mineOrOrg("$1")} and deleted_at is null and exited_on is null
     order by last_activity_at desc nulls last limit 40`,
    [user.id],
  ).catch(() => []);
  upstream.append(
    "prompt",
    `Voice note or command for a personal organizer, like "Add Andrew as a potential business partner" or "Remind me to call Maria tomorrow at 9."${
      names.length ? ` Names: ${names.map((n) => n.display_name).join(", ").slice(0, 800)}.` : ""
    }`,
  );

  const started = Date.now();
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: upstream,
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[transcribe] OpenAI error", res.status, detail.slice(0, 300));
    void logEvent("voice.transcribe_failed", `OpenAI ${res.status}`, { level: "error", meta: { type: audio.type || "unknown", bytes: audio.size } });
    void reportProviderFailure("openai", res.status, detail);
    await logAiRequest({ provider: "openai", model, meta: { kind: "transcribe", userId: user.id }, ok: false, httpStatus: res.status, ms: Date.now() - started });
    return NextResponse.json({ error: "Couldn't transcribe that — try again." }, { status: 502 });
  }

  const data = (await res.json()) as { text?: string; usage?: unknown };
  await logAiRequest({ provider: "openai", model, meta: { kind: "transcribe", userId: user.id }, usage: usageFrom(data), ok: true, httpStatus: res.status, ms: Date.now() - started });
  // Counts only (never the words), so voice problems can be traced.
  console.log("[transcribe] ok", { bytes: audio.size, type: audio.type || "unknown", chars: (data.text ?? "").length });
  return NextResponse.json({ text: data.text ?? "" });
}
