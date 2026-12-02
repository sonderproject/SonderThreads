import { test } from "node:test";
import assert from "node:assert/strict";
import { creationOptions, credentialJson, deviceHasPasskey, devicePasskeyMode, fromBase64Url, rememberDevicePasskey, requestOptions, toBase64Url } from "../lib/webauthn-browser.ts";

test("base64url round-trips any bytes", () => {
  for (const len of [0, 1, 2, 3, 31, 32, 33, 255]) {
    const bytes = new Uint8Array(len).map((_, i) => (i * 37 + 11) & 255);
    const s = toBase64Url(bytes);
    assert.ok(!/[+/=]/.test(s), "url-safe, no padding");
    assert.deepEqual(new Uint8Array(fromBase64Url(s)), bytes);
  }
});

test("options from Supabase become device prompts that always check the person", () => {
  const challenge = toBase64Url(new Uint8Array([1, 2, 3, 4]));
  const create = creationOptions({
    challenge, rp: { id: "thesurfdesk.app", name: "Surfdesk" },
    user: { id: toBase64Url(new Uint8Array([9, 9])), name: "a@b.co", displayName: "A" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    excludeCredentials: [{ type: "public-key", id: toBase64Url(new Uint8Array([7])) }],
    authenticatorSelection: { userVerification: "preferred" },
  });
  assert.deepEqual(new Uint8Array(create.challenge as ArrayBuffer), new Uint8Array([1, 2, 3, 4]));
  assert.deepEqual(new Uint8Array(create.user.id as ArrayBuffer), new Uint8Array([9, 9]));
  assert.equal(create.authenticatorSelection?.userVerification, "required", "face, fingerprint or PIN every time");
  assert.deepEqual(new Uint8Array(create.excludeCredentials![0].id as ArrayBuffer), new Uint8Array([7]));

  const get = requestOptions({ challenge, rpId: "thesurfdesk.app", userVerification: "preferred" });
  assert.equal(get.userVerification, "required");
});

test("the device's answer becomes standard WebAuthn JSON", () => {
  const ab = (n: number[]) => new Uint8Array(n).buffer;
  const signIn = credentialJson({
    id: "abc", rawId: ab([1, 2]), type: "public-key", authenticatorAttachment: "platform",
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: ab([3]), authenticatorData: ab([4]), signature: ab([5]), userHandle: ab([6]) },
  });
  assert.deepEqual(signIn, {
    id: "abc", rawId: toBase64Url(ab([1, 2])), type: "public-key", clientExtensionResults: {}, authenticatorAttachment: "platform",
    response: { clientDataJSON: toBase64Url(ab([3])), authenticatorData: toBase64Url(ab([4])), signature: toBase64Url(ab([5])), userHandle: toBase64Url(ab([6])) },
  });
  const added = credentialJson({
    id: "x", rawId: ab([1]), type: "public-key",
    response: { clientDataJSON: ab([2]), attestationObject: ab([3]), getTransports: () => ["internal", "hybrid"] },
  });
  assert.deepEqual((added.response as Record<string, unknown>).transports, ["internal", "hybrid"]);
  assert.equal((added.response as Record<string, unknown>).attestationObject, toBase64Url(ab([3])));
});

test("calls it what the device calls it", async () => {
  const { deviceUnlockName } = await import("../lib/webauthn-browser.ts");
  assert.equal(deviceUnlockName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)"), "Face ID");
  assert.equal(deviceUnlockName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), "Touch ID");
  assert.equal(deviceUnlockName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "Windows Hello");
  assert.equal(deviceUnlockName("Mozilla/5.0 (Linux; Android 14; Pixel 8)"), "fingerprint");
});

test("a device remembers whether its passkey is here or on the phone", () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  assert.equal(devicePasskeyMode(), null);
  rememberDevicePasskey("phone");
  assert.equal(devicePasskeyMode(), "phone");
  assert.equal(deviceHasPasskey(), true);
  rememberDevicePasskey(true);
  assert.equal(devicePasskeyMode(), "here");
  rememberDevicePasskey("phone"); // never downgrades a passkey made on this device
  assert.equal(devicePasskeyMode(), "here");
  rememberDevicePasskey(false);
  assert.equal(devicePasskeyMode(), null);
});
