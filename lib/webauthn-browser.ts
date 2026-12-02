/**
 * Passkeys in the browser (Dec 2, 2026): turns the options Supabase Auth sends (JSON, binary fields as
 * base64url) into what navigator.credentials expects, and the device's answer back into JSON for the
 * server to verify. Plain module, no imports: tested in scripts/webauthn-browser.test.mts.
 * We ask the device to check the person (face, fingerprint or device PIN) every time, so a passkey is a
 * real second factor and can stand in for the sign-in code.
 */

type Json = Record<string, unknown>;

export function toBase64Url(buf: ArrayBuffer | ArrayBufferView): string {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): ArrayBuffer {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const withIds = (list: unknown) =>
  Array.isArray(list) ? list.map((c: Json) => ({ ...c, id: fromBase64Url(String(c.id)) })) : undefined;

type NativeParse = {
  parseCreationOptionsFromJSON?: (o: Json) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (o: Json) => PublicKeyCredentialRequestOptions;
};
const native = (): NativeParse | null =>
  typeof PublicKeyCredential !== "undefined" ? (PublicKeyCredential as unknown as NativeParse) : null;

/**
 * Options for navigator.credentials.create() (adding a passkey). Like Supabase's own client, the browser's
 * built-in converter is used when it has one (Edge, Chrome, Safari: Windows Hello rejected our hand-built
 * options on Dec 2, 2026); we only add "always check the person".
 */
export function creationOptions(json: Json): PublicKeyCredentialCreationOptions {
  const parse = native()?.parseCreationOptionsFromJSON;
  if (typeof parse === "function") {
    const o = parse.call(PublicKeyCredential, json);
    return { ...o, authenticatorSelection: { ...(o.authenticatorSelection ?? {}), userVerification: "required" } };
  }
  const user = json.user as Json;
  const selection = (json.authenticatorSelection as Json | undefined) ?? {};
  return {
    ...(json as unknown as PublicKeyCredentialCreationOptions),
    challenge: fromBase64Url(String(json.challenge)),
    user: { ...(user as unknown as PublicKeyCredentialUserEntity), id: fromBase64Url(String(user.id)) },
    excludeCredentials: withIds(json.excludeCredentials) as PublicKeyCredentialDescriptor[] | undefined,
    authenticatorSelection: { ...selection, userVerification: "required" },
  };
}

/** Options for navigator.credentials.get() (signing in with a passkey). */
export function requestOptions(json: Json): PublicKeyCredentialRequestOptions {
  const parse = native()?.parseRequestOptionsFromJSON;
  if (typeof parse === "function") return { ...parse.call(PublicKeyCredential, json), userVerification: "required" };
  return {
    ...(json as unknown as PublicKeyCredentialRequestOptions),
    challenge: fromBase64Url(String(json.challenge)),
    allowCredentials: withIds(json.allowCredentials) as PublicKeyCredentialDescriptor[] | undefined,
    userVerification: "required",
  };
}

type Cred = {
  id: string;
  rawId: ArrayBuffer;
  type: string;
  authenticatorAttachment?: string | null;
  getClientExtensionResults?: () => unknown;
  response: {
    clientDataJSON: ArrayBuffer;
    attestationObject?: ArrayBuffer;
    getTransports?: () => string[];
    authenticatorData?: ArrayBuffer;
    signature?: ArrayBuffer;
    userHandle?: ArrayBuffer | null;
  };
};

/** The device's answer, as JSON the server can verify (WebAuthn's standard JSON shape). */
export function credentialJson(cred: Cred): Json {
  // The browser's own JSON form when it has one (WebAuthn level 3), else ours.
  const toJSON = (cred as unknown as { toJSON?: () => Json }).toJSON;
  if (typeof toJSON === "function") return toJSON.call(cred);
  const r = cred.response;
  const response: Json = { clientDataJSON: toBase64Url(r.clientDataJSON) };
  if (r.attestationObject) {
    response.attestationObject = toBase64Url(r.attestationObject);
    response.transports = r.getTransports?.() ?? [];
  } else {
    response.authenticatorData = toBase64Url(r.authenticatorData!);
    response.signature = toBase64Url(r.signature!);
    if (r.userHandle) response.userHandle = toBase64Url(r.userHandle);
  }
  return {
    id: cred.id,
    rawId: toBase64Url(cred.rawId),
    type: cred.type,
    response,
    clientExtensionResults: cred.getClientExtensionResults?.() ?? {},
    ...(cred.authenticatorAttachment ? { authenticatorAttachment: cred.authenticatorAttachment } : {}),
  };
}

/** True when this browser can use passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
}

/** This device has a passkey for Surfdesk (set after adding or using one here). Sign-in only offers it then. */
const DEVICE_KEY = "sd_passkey_device";
/** "1" = the passkey is on this device; "phone" = this device signs in with the passkey on the person's phone. */
export function devicePasskeyMode(): "here" | "phone" | null {
  try {
    const v = localStorage.getItem(DEVICE_KEY);
    return v === "1" ? "here" : v === "phone" ? "phone" : null;
  } catch {
    return null;
  }
}
export function deviceHasPasskey(): boolean {
  return devicePasskeyMode() !== null;
}
export function rememberDevicePasskey(on: boolean | "phone"): void {
  try {
    // A passkey made here replaces "use the phone"; "use the phone" never overrides one made here.
    if (on === "phone") {
      if (localStorage.getItem(DEVICE_KEY) !== "1") localStorage.setItem(DEVICE_KEY, "phone");
    } else if (on) localStorage.setItem(DEVICE_KEY, "1");
    else localStorage.removeItem(DEVICE_KEY);
  } catch {
    // Private browsing: the button just won't be remembered.
  }
}

/** "Face ID", "Touch ID", "Windows Hello" or "fingerprint": what this device calls it. */
export function deviceUnlockName(ua: string): string {
  if (/iPhone|iPad/.test(ua)) return "Face ID";
  if (/Macintosh/.test(ua)) return "Touch ID";
  if (/Windows/.test(ua)) return "Windows Hello";
  return "fingerprint";
}
