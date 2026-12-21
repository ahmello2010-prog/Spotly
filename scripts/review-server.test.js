import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createReviewApp } from "./review-server.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const REAL_REVIEWS_PATH = path.join(ROOT, "data", "place-reviews.json");
const REAL_QUEUE_PATH = path.join(ROOT, "data", "review-queue.json");
const REAL_TILES_DIR = path.join(ROOT, "data", "local", "tiles");

function createTempReviewEnv() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "wtp-review-test-"));
  const reviewsPath = path.join(dir, "place-reviews.json");
  const queuePath = path.join(dir, "review-queue.json");
  copyFileSync(REAL_REVIEWS_PATH, reviewsPath);
  copyFileSync(REAL_QUEUE_PATH, queuePath);
  return {
    dir,
    reviewsPath,
    queuePath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

async function startTempServer(env) {
  const app = createReviewApp({
    reviewsPath: env.reviewsPath,
    queuePath: env.queuePath,
    tilesDir: REAL_TILES_DIR,
  });
  return await new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function createOverpassSandbox({ reviews = {}, verificationIndex = {} } = {}) {
  const baseUrl = "https://human-priority.test/";
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const ctx = {
    window: {},
    document: { currentScript: { src: `${baseUrl}js/overpass.js` } },
    navigator: { onLine: true },
    URL,
    URLSearchParams,
    Headers,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    localStorage: storage,
    sessionStorage: storage,
    fetch: async (url) => {
      const s = String(url);
      if (s.endsWith("osm-verification.json")) {
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => verificationIndex };
      }
      if (s.endsWith("place-reviews.json")) {
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ version: 2, reviews }) };
      }
      throw new Error(`Unexpected fetch: ${s}`);
    },
  };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "overpass.js"), "utf8"), ctx);
  return ctx.window.WTPOverpass;
}

test("1. Dashboard HTML serves Arabic RTL UI and meta counts without mutating data", async (t) => {
  const env = createTempReviewEnv();
  const { server, baseUrl } = await startTempServer(env);
  t.after(() => {
    server.close();
    env.cleanup();
  });

  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /dir="rtl"/);
  assert.match(html, /لوحة المراجعة اليدوية/);
  assert.match(html, /data\/place-reviews\.json/);

  const metaRes = await fetch(`${baseUrl}/api/meta`);
  assert.equal(metaRes.status, 200);
  const meta = await metaRes.json();
  assert.equal(meta.summary.governorateCount, 27);
  assert.ok(meta.summary.pending >= 0);
  assert.ok(meta.summary.totalLocalPlaces > 6000);
});

test("2. Search and filters support pending, approved, rejected, human, gov, and OSM ID", async (t) => {
  const env = createTempReviewEnv();
  const { server, baseUrl } = await startTempServer(env);
  t.after(() => {
    server.close();
    env.cleanup();
  });

  const byIdRes = await fetch(`${baseUrl}/api/places?q=${encodeURIComponent("node/7820448185")}`);
  const byId = await byIdRes.json();
  assert.equal(byId.totalFiltered, 1);
  assert.equal(byId.items[0].osmId, "node/7820448185");
  const saved = JSON.parse(readFileSync(env.reviewsPath, "utf8")).reviews["node/7820448185"];
  const expectedStatus = ["excluded", "exclude_from_outings"].includes(saved?.status || saved?.decision)
    ? "rejected"
    : ["verified", "approved", "limited_data"].includes(saved?.status || saved?.decision) ? "approved" : "pending";
  assert.equal(byId.items[0].status, expectedStatus);
  assert.equal(byId.items[0].isHumanReviewed, true);
  assert.match(byId.items[0].googleMapsUrl, /google\.com\/maps\/search/);
  assert.match(byId.items[0].osmUrl, /openstreetmap\.org\/node\/7820448185/);

  const humanRes = await fetch(`${baseUrl}/api/places?status=human`);
  const human = await humanRes.json();
  assert.ok(human.items.length >= 1);
  assert.ok(human.items.every((it) => it.isHumanReviewed === true));

  const approvedRes = await fetch(`${baseUrl}/api/places?status=approved`);
  const approved = await approvedRes.json();
  assert.ok(approved.items.every((it) => it.status === "approved"));

  const rejectedRes = await fetch(`${baseUrl}/api/places?status=rejected`);
  const rejected = await rejectedRes.json();
  assert.ok(rejected.items.every((it) => it.status === "rejected"));
});

test("3. POST /api/review validates reason, evidenceSource on approve, URL safety, and unknown osmId", async (t) => {
  const env = createTempReviewEnv();
  const { server, baseUrl } = await startTempServer(env);
  t.after(() => {
    server.close();
    env.cleanup();
  });

  const post = (body) =>
    fetch(`${baseUrl}/api/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  // Missing reason
  const r1 = await post({ osmId: "node/7820448185", action: "reject", reason: "" });
  assert.equal(r1.status, 400);

  // Approve without evidenceSource
  const r2 = await post({
    osmId: "node/7820448185",
    action: "approve",
    reason: "تم التحقق من الموقع الفعلي",
    evidenceSource: "",
  });
  assert.equal(r2.status, 400);

  // Invalid javascript: URL
  const r3 = await post({
    osmId: "node/7820448185",
    action: "approve",
    reason: "تحقق يدوي",
    evidenceSource: "مصدر رسمي",
    evidenceUrl: "javascript:alert(1)",
  });
  assert.equal(r3.status, 400);

  // Unknown OSM ID (cannot invent new places)
  const r4 = await post({
    osmId: "node/99999999999999",
    action: "approve",
    reason: "محاولة إضافة مكان وهمي",
    evidenceSource: "دليل مزعوم",
  });
  assert.equal(r4.status, 404);
});

test("4. Full approve -> reject -> return-to-review lifecycle saves atomically and preserves original name/coords", async (t) => {
  const env = createTempReviewEnv();
  const { server, baseUrl } = await startTempServer(env);
  t.after(() => {
    server.close();
    env.cleanup();
  });

  const before = JSON.parse(readFileSync(env.reviewsPath, "utf8"));
  const beforeItemRes = await fetch(`${baseUrl}/api/places?q=${encodeURIComponent("node/7820448185")}`);
  const beforeItem = (await beforeItemRes.json()).items[0];
  const originalName = beforeItem.name;
  const originalLat = beforeItem.lat;
  const originalLng = beforeItem.lng;

  // Approve with spoofed name/coords to prove server refuses to overwrite original OSM record
  const approveRes = await fetch(`${baseUrl}/api/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      osmId: "node/7820448185",
      action: "approve",
      reason: "تم التحقق من المطعم ومطابقة العنوان",
      evidenceSource: "مقارنة مع خرائط رسمية (اختبار معزول)",
      evidenceUrl: "https://www.openstreetmap.org/node/7820448185",
      confirmedCategory: "restaurant",
      visitability: "public",
      name: "اسم مزيف يجب تجاهله",
      lat: 0,
      lng: 0,
    }),
  });
  assert.equal(approveRes.status, 200);
  const approveJson = await approveRes.json();
  assert.equal(approveJson.ok, true);
  assert.equal(approveJson.item.status, "approved");
  assert.equal(approveJson.item.isHumanReviewed, true);
  assert.equal(approveJson.item.name, originalName);
  assert.equal(approveJson.item.lat, originalLat);
  assert.equal(approveJson.item.lng, originalLng);

  const savedAfterApprove = JSON.parse(readFileSync(env.reviewsPath, "utf8"));
  assert.equal(savedAfterApprove.reviews["node/7820448185"].decisionSource, "human");
  assert.equal(savedAfterApprove.reviews["node/7820448185"].status, "verified");
  assert.equal(savedAfterApprove.reviews["node/7820448185"].name, originalName);
  assert.equal(
    Object.keys(savedAfterApprove.reviews).length,
    Object.keys(before.reviews).length,
  );

  // Queue should drop node/7820448185 after approval
  const queueAfterApprove = JSON.parse(readFileSync(env.queuePath, "utf8"));
  assert.equal(queueAfterApprove.items.some((it) => it.osmId === "node/7820448185"), false);

  // Reject from outings
  const rejectRes = await fetch(`${baseUrl}/api/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      osmId: "node/7820448185",
      action: "reject",
      reason: "تبين أنه ليس مطعمًا في هذا الموقع",
      evidenceSource: "اختبار معزول",
    }),
  });
  assert.equal(rejectRes.status, 200);
  const rejectJson = await rejectRes.json();
  assert.equal(rejectJson.item.status, "rejected");
  assert.equal(rejectJson.item.rawStatus, "excluded");
  assert.equal(rejectJson.item.isHumanReviewed, true);

  // Return to pending review -> must reappear in queue
  const returnRes = await fetch(`${baseUrl}/api/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      osmId: "node/7820448185",
      action: "needs_review",
      reason: "بحاجة لإعادة فحص ميداني",
    }),
  });
  assert.equal(returnRes.status, 200);
  const returnJson = await returnRes.json();
  assert.equal(returnJson.item.status, "pending");
  assert.equal(returnJson.item.isHumanReviewed, true);
  const queueAfterReturn = JSON.parse(readFileSync(env.queuePath, "utf8"));
  assert.equal(queueAfterReturn.items.some((it) => it.osmId === "node/7820448185"), true);
});

test("5. Human decision has absolute priority over automated conflict and heuristics in live & local evaluation", async () => {
  const apiApproved = createOverpassSandbox({
    reviews: {
      "node/7820448185": {
        osmId: "node/7820448185",
        status: "verified",
        decision: "approved",
        visitability: "public",
        confirmedCategory: "restaurant",
        reason: "تأكيد بشري مباشر",
        evidenceSource: "زيارة ميدانية ومطابقة العنوان",
        evidenceLinks: [{ label: "OSM", url: "https://www.openstreetmap.org/node/7820448185" }],
        relevance: { location: "matched", category: "matched" },
        decisionSource: "human",
      },
    },
    verificationIndex: {
      "node/7820448185": {
        verifiedBoth: false,
        conflicts: [{ type: "category_mismatch", reason: "تعارض آلي مزعوم مع Overture" }],
      },
    },
  });

  const livePlace = apiApproved.normalizeElement({
    type: "node",
    id: 7820448185,
    lat: 30.05,
    lon: 31.23,
    tags: { name: "مطعم تجربة", amenity: "restaurant", access: "private" },
  });
  const [evaluatedApproved] = await apiApproved.applySourceVerification([livePlace]);
  assert.equal(evaluatedApproved.quality.status, "verified");
  assert.equal(evaluatedApproved.quality.suitableForOuting, true);
  assert.equal(evaluatedApproved.quality.existenceConfidence.level, "high");
  assert.equal(evaluatedApproved.quality.locationConfidence.level, "high");

  const apiRejected = createOverpassSandbox({
    reviews: {
      "node/13337968891": {
        osmId: "node/13337968891",
        status: "excluded",
        decision: "exclude_from_outings",
        visitability: "closed",
        reason: "استبعاد بشري لاختبار الأولوية",
        evidenceSource: "مراجعة بشرية",
        decisionSource: "human",
      },
    },
  });
  const museum = apiRejected.normalizeElement({
    type: "node",
    id: 13337968891,
    lat: 30.045,
    lon: 31.247,
    tags: { name: "بيت السناري", tourism: "museum", wikidata: "Q12345" },
  });
  const [evaluatedRejected] = await apiRejected.applySourceVerification([museum]);
  assert.equal(evaluatedRejected.quality.status, "excluded");
  assert.equal(evaluatedRejected.quality.suitableForOuting, false);
});

test("6. Automated review-landmarks script guards human decisions from overwrite", () => {
  const scriptSrc = readFileSync(path.join(ROOT, "scripts", "review-landmarks.js"), "utf8");
  assert.match(scriptSrc, /existingReviews\[p\.id\]\?\.decisionSource === "human"/);
  assert.match(scriptSrc, /existing && existing\.decisionSource === "human"/);
});
