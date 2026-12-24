import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const EXPECTED_TEMPLATES = [
  "النهاردة الخميس.. مش ناوي تخرج وتفك عن نفسك شوية؟ 😉",
  "الجمعة دي محتاجة خروجة حلوة.. يلا نختار مكان! ☀️",
  "لسه محتار هتخرج فين؟ Spotly عندها اقتراحات ليك 📍",
  "أسبوع جديد، وأماكن جديدة تستاهل تكتشفها ✨",
  "اكتشفت مكان جديد ومخبي علينا؟ ضيفه وروّق على باقي الناس 😎",
  "قهوتك الجاية فين؟ اكتشف كافيهات قريبة منك ☕",
  "جعان ومش عارف تاكل فين؟ شوف المطاعم على Spotly 🍔",
  "شلة الأصحاب مستنياك.. خطط خروجة من Spotly 🗺️",
  "بقالك فترة مختفي.. في أماكن جديدة مستنياك 👀",
  "لوحدك وقاعد زهقان؟ افتح Spotly وشوف خروجة تليق بوحدتك وتشُم هوا 🌿😉",
];

test("1. push_schema.sql enables RLS on all push tables, locks push_subscriptions, and seeds all 10 templates", () => {
  const sqlPath = path.join(ROOT, "supabase", "push_schema.sql");
  assert.ok(existsSync(sqlPath));
  const sql = readFileSync(sqlPath, "utf8");

  for (const tbl of [
    "push_settings",
    "push_templates",
    "push_subscriptions",
    "push_campaigns",
    "push_delivery_logs",
  ]) {
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security`, "i"));
  }

  // push_subscriptions must never grant public/anon/authenticated direct table access
  assert.match(sql, /revoke all on public\.push_subscriptions from public, anon, authenticated/i);
  assert.equal(/create policy.*on public\.push_subscriptions/i.test(sql), false);

  for (const tpl of EXPECTED_TEMPLATES) {
    assert.ok(sql.includes(tpl), `Missing required notification template: ${tpl}`);
  }

  for (const secret of ["service_role", "sb_secret_"]) {
    // Only allow mentions in SQL comments, never actual secret values
    assert.equal(sql.includes("sb_secret_"), false);
    assert.equal(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(sql), false);
    void secret;
  }

  for (const rpc of [
    "sanitize_spotly_push_url",
    "get_push_public_config",
    "upsert_push_subscription",
    "update_push_preferences",
    "unsubscribe_push",
    "touch_push_last_seen",
    "track_push_click",
    "admin_get_push_overview",
    "admin_save_push_settings",
    "admin_schedule_push_campaign",
    "admin_cancel_push_campaign",
  ]) {
    assert.match(sql, new RegExp(`function public\\.${rpc}\\b`, "i"));
  }
});

test("2. PWA manifest, service worker, icons, and dist/ outputs exist", () => {
  const required = [
    "sw.js",
    "manifest.webmanifest",
    "img/pwa-192.png",
    "img/pwa-512.png",
    "img/pwa-maskable-512.png",
    "img/apple-touch-icon.png",
    "img/badge-96.png",
    "css/push-ui.css",
    "js/push-client.js",
    "css/dashboard-push.css",
    "js/dashboard-push.js",
    "supabase/setup_cron.sql",
    "supabase/functions/send-push/index.ts",
    "supabase/functions/_shared/webpush.ts",
    "supabase/functions/_shared/schedule.ts",
    "supabase/functions/_shared/cors.ts",
  ];
  for (const rel of required) {
    assert.ok(existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`);
  }

  for (const built of [
    "dist/sw.js",
    "dist/manifest.webmanifest",
    "dist/img/pwa-192.png",
    "dist/img/pwa-512.png",
    "dist/img/pwa-maskable-512.png",
    "dist/img/apple-touch-icon.png",
    "dist/img/badge-96.png",
    "dist/js/push-client.js",
    "dist/js/dashboard-push.js",
  ]) {
    assert.ok(existsSync(path.join(ROOT, built)), `Missing built file: ${built}`);
  }

  const manifest = JSON.parse(readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.dir, "rtl");
  assert.equal(manifest.lang, "ar");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((i) => i.sizes === "192x192"));
  assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
});

test("3. Security hygiene: no private keys, no browser scheduler interval, no fetch caching in sw.js", () => {
  const clientFiles = [
    ...readdirSync(path.join(ROOT, "js"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => path.join("js", f)),
    "sw.js",
  ];
  for (const rel of clientFiles) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.equal(/VAPID_PRIVATE_KEY\s*[:=]\s*["'][^"']+["']/.test(codeOnly), false, `No VAPID private key value in ${rel}`);
    assert.equal(/sb_secret_[A-Za-z0-9_-]+/.test(src), false, `No secret key in ${rel}`);
    assert.equal(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(src), false, `No JWT key in ${rel}`);
    assert.equal(/service_role/i.test(codeOnly), false, `No service_role reference in ${rel}`);
    if (["js/push-client.js", "js/dashboard-push.js", "sw.js"].includes(rel)) {
      assert.equal(/setInterval\s*\(/.test(src), false, `No setInterval scheduler in ${rel}`);
    }
  }

  const swSrc = readFileSync(path.join(ROOT, "sw.js"), "utf8");
  assert.equal(/addEventListener\(\s*["']fetch["']/.test(swSrc), false, "sw.js must not intercept page fetches");
  assert.match(swSrc, /ALLOWED_PATH_RE/);

  // Public pages must stay unlinked from dashboard.html
  for (const pub of ["index.html", "outing.html", "add.html", "track.html", path.join("pages", "place.html")]) {
    const html = readFileSync(path.join(ROOT, pub), "utf8");
    assert.equal(/href=["'][^"']*dashboard\.html/.test(html), false, `${pub} must not link to dashboard.html`);
  }
});

test("4. generate-vapid.js produces valid uncompressed 65-byte P-256 public key and 32-byte private key", () => {
  const output = execFileSync(process.execPath, [path.join(ROOT, "scripts", "generate-vapid.js")], {
    encoding: "utf8",
  });
  const pubMatch = output.match(/VAPID_PUBLIC_KEY=([A-Za-z0-9_-]+)/);
  const privMatch = output.match(/VAPID_PRIVATE_KEY=([A-Za-z0-9_-]+)/);
  assert.ok(pubMatch, "Missing VAPID_PUBLIC_KEY in output");
  assert.ok(privMatch, "Missing VAPID_PRIVATE_KEY in output");

  const pubBytes = Buffer.from(pubMatch[1], "base64url");
  const privBytes = Buffer.from(privMatch[1], "base64url");
  assert.equal(pubBytes.length, 65, "VAPID public key must be 65 bytes uncompressed P-256");
  assert.equal(pubBytes[0], 0x04, "VAPID public key must start with 0x04");
  assert.equal(privBytes.length, 32, "VAPID private key must be 32 bytes raw scalar");
});

test("5. schedule.ts helpers handle Africa/Cairo, quiet hours wraparound, URL allowlist, and constant-time compare", async () => {
  const schedule = await import(path.join(ROOT, "supabase", "functions", "_shared", "schedule.ts"));

  // Timezone check (winter UTC+2 in Cairo: 2026-01-15T13:05:00Z -> 15:05 Thu)
  const winterLocal = schedule.getLocalTimeInZone(new Date("2026-01-15T13:05:00Z"), "Africa/Cairo");
  assert.equal(winterLocal.dateKey, "2026-01-15");
  assert.equal(winterLocal.weekday, "Thu");
  assert.equal(winterLocal.hour, 15);
  assert.equal(winterLocal.minute, 5);
  assert.equal(schedule.isSlotDue(winterLocal, 15, 0), true);
  assert.equal(schedule.isSlotDue(winterLocal, 14, 0), false);
  const delayedThu = schedule.getLocalTimeInZone(new Date("2026-12-24T14:05:00Z"), "Africa/Cairo");
  assert.equal(delayedThu.weekday, "Thu");
  assert.equal(delayedThu.hour, 16);
  assert.equal(schedule.isSlotDue(delayedThu, 15, 0, 179), true);
  assert.equal(schedule.isSlotDue(delayedThu, 15, 0, 29), false);

  const sendPushSrc = readFileSync(path.join(ROOT, "supabase", "functions", "send-push", "index.ts"), "utf8");
  assert.match(sendPushSrc, /campaign\.source === "auto_weekly"/);
  assert.match(sendPushSrc, /isSlotDue\(local, slot\.hour, slot\.minute, 179\)/);

  // DST summer check (UTC+3 in Cairo: 2026-07-02T12:00:00Z -> 15:00 Thu)
  const summerLocal = schedule.getLocalTimeInZone(new Date("2026-07-02T12:00:00Z"), "Africa/Cairo");
  assert.equal(summerLocal.hour, 15);

  // Quiet hours wraparound (23 -> 9) and daytime morning range (2 -> 12)
  assert.equal(schedule.isQuietHour(23, 23, 9), true);
  assert.equal(schedule.isQuietHour(0, 23, 9), true);
  assert.equal(schedule.isQuietHour(8, 23, 9), true);
  assert.equal(schedule.isQuietHour(9, 23, 9), false);
  assert.equal(schedule.isQuietHour(15, 23, 9), false);
  assert.equal(schedule.isQuietHour(12, 10, 10), false);
  assert.equal(schedule.isQuietHour(1, 2, 12), false);
  assert.equal(schedule.isQuietHour(2, 2, 12), true);
  assert.equal(schedule.isQuietHour(11, 2, 12), true);
  assert.equal(schedule.isQuietHour(12, 2, 12), false);

  // Strict same-origin relative URL allowlist
  assert.equal(schedule.sanitizeSpotlyUrl("outing.html?category=cafe"), "outing.html?category=cafe");
  assert.equal(schedule.sanitizeSpotlyUrl("/outing.html#planner-section"), "outing.html#planner-section");
  assert.equal(schedule.sanitizeSpotlyUrl("add.html"), "add.html");
  assert.equal(schedule.sanitizeSpotlyUrl("pages/place.html?id=123"), "pages/place.html?id=123");
  assert.equal(schedule.sanitizeSpotlyUrl("https://evil.com/phish"), "outing.html");
  assert.equal(schedule.sanitizeSpotlyUrl("javascript:alert(1)"), "outing.html");
  assert.equal(schedule.sanitizeSpotlyUrl("data:text/html,<script>alert(1)</script>"), "outing.html");
  assert.equal(schedule.sanitizeSpotlyUrl("//evil.com/foo"), "outing.html");
  assert.equal(schedule.sanitizeSpotlyUrl("../secret"), "outing.html");

  // Constant-time comparison
  assert.equal(schedule.constantTimeEqual("abc123", "abc123"), true);
  assert.equal(schedule.constantTimeEqual("abc123", "abc124"), false);
  assert.equal(schedule.constantTimeEqual("abc", "abcd"), false);
  assert.equal(schedule.constantTimeEqual("", ""), false);
});

test("6. webpush.ts RFC 8291 encryption round-trips, VAPID JWT verifies, and SSRF endpoints are blocked", async () => {
  const webpush = await import(path.join(ROOT, "supabase", "functions", "_shared", "webpush.ts"));

  // SSRF endpoint validation
  assert.equal(webpush.isValidPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(webpush.isValidPushEndpoint("https://web.push.apple.com/xyz"), true);
  assert.equal(webpush.isValidPushEndpoint("http://fcm.googleapis.com/insecure"), false);
  assert.equal(webpush.isValidPushEndpoint("https://localhost/push"), false);
  assert.equal(webpush.isValidPushEndpoint("https://127.0.0.1/push"), false);
  assert.equal(webpush.isValidPushEndpoint("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(webpush.isValidPushEndpoint("https://10.0.0.1/internal"), false);
  assert.equal(webpush.isValidPushEndpoint("https://192.168.1.5/internal"), false);
  assert.equal(webpush.isValidPushEndpoint("https://172.16.0.1/internal"), false);

  // Generate browser-like subscription keypair and VAPID keypair
  const uaPair = await crypto.webcrypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPubRaw = new Uint8Array(await crypto.webcrypto.subtle.exportKey("raw", uaPair.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(16));

  const payload = { title: "Spotly", body: "النهاردة الخميس.. مش ناوي تخرج؟ 😉", url: "outing.html" };
  const encrypted = await webpush.encryptWebPushPayload(
    {
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      p256dh: webpush.base64UrlEncode(uaPubRaw),
      auth: webpush.base64UrlEncode(authSecret),
    },
    JSON.stringify(payload),
  );

  // Verify RFC 8188 aes128gcm header layout and decrypt back to original JSON
  const salt = encrypted.slice(0, 16);
  const rs = new DataView(encrypted.buffer, encrypted.byteOffset + 16, 4).getUint32(0, false);
  const idlen = encrypted[20];
  const asPubRaw = encrypted.slice(21, 21 + idlen);
  const ciphertext = encrypted.slice(21 + idlen);
  assert.equal(rs, 4096);
  assert.equal(idlen, 65);
  assert.equal(asPubRaw[0], 0x04);

  const asPubKey = await crypto.webcrypto.subtle.importKey("raw", asPubRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(
    await crypto.webcrypto.subtle.deriveBits({ name: "ECDH", public: asPubKey }, uaPair.privateKey, 256),
  );
  const hkdfLocal = async (s, ikm, info, len) => {
    const k = await crypto.webcrypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return new Uint8Array(await crypto.webcrypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s, info }, k, len * 8));
  };
  const enc = new TextEncoder();
  const authInfo = Buffer.concat([enc.encode("WebPush: info\0"), uaPubRaw, asPubRaw]);
  const ikm = await hkdfLocal(authSecret, shared, authInfo, 32);
  const cek = await hkdfLocal(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfLocal(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.webcrypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const decryptedPadded = new Uint8Array(
    await crypto.webcrypto.subtle.decrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, ciphertext),
  );
  assert.equal(decryptedPadded[decryptedPadded.length - 1], 0x02, "Expected final RFC 8188 delimiter 0x02");
  const decoded = JSON.parse(new TextDecoder().decode(decryptedPadded.slice(0, -1)));
  assert.deepEqual(decoded, payload);

  // Verify VAPID ES256 JWT signature verifies with the matching public key
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pubJwk = publicKey.export({ format: "jwk" });
  const privJwk = privateKey.export({ format: "jwk" });
  const vapidPubRaw = Buffer.concat([Buffer.from([0x04]), Buffer.from(pubJwk.x, "base64url"), Buffer.from(pubJwk.y, "base64url")]);
  const authHeader = await webpush.createVapidAuthHeader("https://fcm.googleapis.com/fcm/send/test", {
    publicKey: vapidPubRaw.toString("base64url").slice(0, 20) + "\r\n " + vapidPubRaw.toString("base64url").slice(20),
    privateKey: privJwk.d.slice(0, 10) + "\n" + privJwk.d.slice(10),
    subject: "mailto:admin@spotly.app\n",
  });
  assert.equal(/[\r\n]/.test(authHeader), false, "Authorization header must never contain newlines");
  const m = authHeader.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(m, "Invalid VAPID Authorization header format");
  const [hB64, pB64, sigB64] = m[1].split(".");
  const claims = JSON.parse(Buffer.from(pB64, "base64url").toString("utf8"));
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "mailto:admin@spotly.app");

  const verifyPub = await crypto.webcrypto.subtle.importKey(
    "raw",
    vapidPubRaw,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const sigValid = await crypto.webcrypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    verifyPub,
    Buffer.from(sigB64, "base64url"),
    enc.encode(`${hB64}.${pB64}`),
  );
  assert.equal(sigValid, true, "VAPID ES256 JWT signature failed verification");
});
