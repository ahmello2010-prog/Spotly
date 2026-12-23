/* ===== SPOTLY — Local VAPID Key Generator (Zero Dependencies) =====
 * Usage: node scripts/generate-vapid.js
 * Generates real P-256 VAPID keys locally without sending anything online.
 */
import crypto from "crypto";

function base64Url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
  namedCurve: "P-256",
});

const pubJwk = publicKey.export({ format: "jwk" });
const privJwk = privateKey.export({ format: "jwk" });

// Uncompressed raw P-256 public key (65 bytes: 0x04 || X || Y)
const rawPub = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(pubJwk.x, "base64url"),
  Buffer.from(pubJwk.y, "base64url"),
]);
// Raw P-256 private scalar (32 bytes: D)
const rawPriv = Buffer.from(privJwk.d, "base64url");

console.log("\n=== Spotly VAPID Keys (احفظ المفتاح الخاص بسرية تامة!) ===\n");
console.log("VAPID_PUBLIC_KEY=" + base64Url(rawPub));
console.log("VAPID_PRIVATE_KEY=" + base64Url(rawPriv));
console.log("VAPID_SUBJECT=mailto:admin@spotly.app\n");
console.log("تحذير أمني:");
console.log("- المفتاح العام (VAPID_PUBLIC_KEY) فقط يُوضع في إعدادات الإشعارات داخل لوحة الأدمن.");
console.log("- المفتاح الخاص (VAPID_PRIVATE_KEY) يُوضع فقط داخل Supabase Edge Function Secrets ولا يُشارك أبدًا في الكود العام أو المحادثة.\n");
