// Pure Web Crypto RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256) Web Push sender.
// Works natively in Deno (Supabase Edge Functions) and Node.js 20+ with zero npm polyfills.

export interface PushSubscriptionData {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string; // base64url 65-byte uncompressed P-256 point
  privateKey: string; // base64url 32-byte raw P-256 scalar
  subject: string; // mailto:... or https://...
}

export interface PushSendResult {
  ok: boolean;
  status: number;
  expired: boolean;
  error?: string;
}

const encoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(str.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export async function encryptWebPushPayload(
  subscription: PushSubscriptionData,
  payloadString: string,
): Promise<Uint8Array> {
  const uaPubRaw = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  if (uaPubRaw.length !== 65 || uaPubRaw[0] !== 0x04) {
    throw new Error("Invalid subscription p256dh key");
  }
  if (authSecret.length < 8) {
    throw new Error("Invalid subscription auth secret");
  }

  const uaPubKey = await crypto.subtle.importKey(
    "raw",
    uaPubRaw,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const localPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const localPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", localPair.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaPubKey }, localPair.privateKey, 256),
  );

  const authInfo = concatBytes(encoder.encode("WebPush: info\0"), uaPubRaw, localPubRaw);
  const ikm = await hkdf(authSecret, sharedSecret, authInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  const payloadBytes = encoder.encode(payloadString);
  const padded = concatBytes(payloadBytes, new Uint8Array([0x02])); // final record delimiter

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, padded),
  );

  // RFC 8188 aes128gcm header: salt(16) || rs(4 BE) || idlen(1) || keyid(65)
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rs, new Uint8Array([localPubRaw.length]), localPubRaw);
  return concatBytes(header, ciphertext);
}

export async function createVapidAuthHeader(endpoint: string, vapid: VapidConfig): Promise<string> {
  const origin = new URL(endpoint).origin;
  const rawPubStr = String(vapid.publicKey || "").replace(/^VAPID_PUBLIC_KEY=/i, "").replace(/\s+/g, "");
  const rawPrivStr = String(vapid.privateKey || "").replace(/^VAPID_PRIVATE_KEY=/i, "").replace(/\s+/g, "");
  const pubRaw = base64UrlDecode(rawPubStr);
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error("Invalid VAPID_PUBLIC_KEY format (expected 65-byte uncompressed base64url P-256 key)");
  }
  const cleanPub = base64UrlEncode(pubRaw);
  const privRaw = base64UrlDecode(rawPrivStr);
  if (privRaw.length !== 32) {
    throw new Error("Invalid VAPID_PRIVATE_KEY format (expected 32-byte raw base64url P-256 key)");
  }
  const cleanPriv = base64UrlEncode(privRaw);

  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: base64UrlEncode(pubRaw.slice(1, 33)),
    y: base64UrlEncode(pubRaw.slice(33, 65)),
    d: cleanPriv,
    ext: true,
  };
  const privKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const cleanSub = String(vapid.subject || "mailto:admin@spotly.app").replace(/[\r\n\s]+/g, "") || "mailto:admin@spotly.app";
  const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const claimsB64 = base64UrlEncode(
    encoder.encode(JSON.stringify({ aud: origin, exp, sub: cleanSub })),
  );
  const unsigned = `${headerB64}.${claimsB64}`;

  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privKey, encoder.encode(unsigned)),
  );
  const jwt = `${unsigned}.${base64UrlEncode(signature)}`;
  return `vapid t=${jwt}, k=${cleanPub}`;
}

export function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    // Block localhost/private IP literals to prevent SSRF via malicious subscription endpoints
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "169.254.169.254" ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sendWebPush(
  subscription: PushSubscriptionData,
  payload: Record<string, unknown>,
  vapid: VapidConfig,
  { ttl = 86400, urgency = "normal" }: { ttl?: number; urgency?: "very-low" | "low" | "normal" | "high" } = {},
): Promise<PushSendResult> {
  if (!isValidPushEndpoint(subscription.endpoint)) {
    return { ok: false, status: 400, expired: true, error: "Blocked invalid push endpoint" };
  }

  try {
    const body = await encryptWebPushPayload(subscription, JSON.stringify(payload));
    const authorization = await createVapidAuthHeader(subscription.endpoint, vapid);

    const res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        TTL: String(ttl),
        Urgency: urgency,
      },
      body,
    });

    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status, expired: false };
    }
    if (res.status === 404 || res.status === 410) {
      return { ok: false, status: res.status, expired: true, error: "Subscription expired or unsubscribed" };
    }
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      status: res.status,
      expired: false,
      error: errText.slice(0, 240) || `Push service HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      expired: false,
      error: err instanceof Error ? err.message.slice(0, 240) : "Unknown push send error",
    };
  }
}
