import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

function createOverpassSandbox({ fetchImpl, onLine = true, baseDir = DIST }) {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const baseUrl = "https://local.test/";
  const defaultFetch = async (url, init) => {
    const s = String(url);
    if (s.startsWith(`${baseUrl}data/`)) {
      const rel = s.slice(baseUrl.length);
      const filePath = path.join(baseDir, rel);
      if (!existsSync(filePath)) {
        return { ok: false, status: 404, headers: new Headers(), json: async () => ({}), text: async () => "" };
      }
      const text = readFileSync(filePath, "utf8");
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => text,
        json: async () => JSON.parse(text),
      };
    }
    if (fetchImpl) return fetchImpl(url, init);
    throw new Error(`Unexpected fetch: ${s}`);
  };

  const context = {
    window: {},
    document: { currentScript: { src: `${baseUrl}js/overpass.js` } },
    navigator: { onLine },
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
    fetch: defaultFetch,
  };
  const code = readFileSync(path.join(baseDir, "js", "overpass.js"), "utf8");
  vm.runInNewContext(code, context);
  return { api: context.window.WTPOverpass, store };
}

function makeResponse(body, { ok = true, status = 200, contentType = "application/json" } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok,
    status,
    headers: new Headers({ "content-type": contentType }),
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

test("1. Live Overpass succeeds quickly and marks sourceType=live with timestamp", async () => {
  const ts = "2026-12-21T07:45:00Z";
  const { api } = createOverpassSandbox({
    fetchImpl: async () =>
      makeResponse({
        osm3s: { timestamp_osm_base: ts },
        elements: [
          { type: "node", id: 1001, lat: 30.0444, lon: 31.2357, tags: { name: "كافيه تجريبي حي", amenity: "cafe", phone: "0100000000", website: "https://example.com" } },
        ],
      }),
  });
  const t0 = Date.now();
  const res = await api.fetchNearbyPlaces(30.0444, 31.2357, 5, { forceRefresh: true });
  const elapsed = Date.now() - t0;
  assert.equal(res.sourceType, "live");
  assert.equal(res.isFallback, false);
  assert.equal(res.snapshotTimestamp, ts);
  assert.equal(res.places.length, 1);
  assert.ok(elapsed < 2000, `Expected fast response, got ${elapsed}ms`);
});

test("2. Slow primary mirror triggers hedged backup and aborts the slower request", async () => {
  const abortedUrls = [];
  let calls = 0;
  const { api } = createOverpassSandbox({
    fetchImpl: async (url, init) => {
      calls++;
      const idx = calls;
      if (idx === 1) {
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            abortedUrls.push(String(url));
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      }
      return makeResponse({ elements: [{ type: "node", id: 2, lat: 30.0444, lon: 31.2357, tags: { name: "Fast Cafe", amenity: "cafe" } }] });
    },
  });
  const t0 = Date.now();
  const res = await api.postOverpass("[out:json];node(1);out;", { timeoutMs: 4000, hedgeDelayMs: 250 });
  const elapsed = Date.now() - t0;
  assert.equal(res.elements.length, 1);
  assert.equal(abortedUrls.length, 1, "Slower mirror must be aborted after winning response");
  assert.ok(elapsed < 1500, `Expected hedged win under 1.5s, got ${elapsed}ms`);
});

test("3. Strict timeout covers slow response body reading (res.text)", async () => {
  const { api } = createOverpassSandbox({
    fetchImpl: async (_url, init) => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      text: () =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const err = new Error("Body aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    }),
  });
  const t0 = Date.now();
  await assert.rejects(
    () => api.postOverpass("[out:json];node(1);out;", { timeoutMs: 2000, hedgeDelayMs: 500 }),
    (err) => err.code === "TIMEOUT",
  );
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 1900 && elapsed < 3000, `Expected strict ~2s timeout, got ${elapsed}ms`);
});

test("4. HTML 200 error response, invalid JSON, and Overpass remark errors are rejected", () => {
  const { api } = createOverpassSandbox({});
  assert.throws(
    () => api.parseOverpassPayload(makeResponse("<!DOCTYPE html><html>Error</html>", { contentType: "text/html" }), "<!DOCTYPE html><html>Error</html>"),
    (err) => err.code === "HTML_RESPONSE",
  );
  assert.throws(
    () => api.parseOverpassPayload(makeResponse("{bad json"), "{bad json"),
    (err) => err.code === "INVALID_JSON",
  );
  assert.throws(
    () => api.parseOverpassPayload(makeResponse({ elements: [], remark: "runtime error: Query timed out" }), JSON.stringify({ elements: [], remark: "runtime error: Query timed out" })),
    (err) => err.code === "OVERPASS_REMARK",
  );
  assert.throws(
    () => api.parseOverpassPayload(makeResponse("Server error", { ok: false, status: 502 }), "Server error"),
    (err) => err.code === "HTTP_ERROR",
  );
});

test("5. Valid empty Overpass response returns live empty (NO fallback to local data)", async () => {
  const { api } = createOverpassSandbox({
    fetchImpl: async () => makeResponse({ osm3s: { timestamp_osm_base: "2026-12-21T07:45:00Z" }, elements: [] }),
  });
  const res = await api.fetchNearbyPlaces(30.0444, 31.2357, 5, { forceRefresh: true });
  assert.equal(res.sourceType, "live");
  assert.equal(res.isFallback, false);
  assert.equal(res.places.length, 0);
});

test("6. All Overpass mirrors return HTML/502 -> falls back cleanly to dist/data/local/ snapshot", async () => {
  const { api } = createOverpassSandbox({
    fetchImpl: async () => makeResponse("<html><body>502 Error</body></html>", { ok: true, status: 200, contentType: "text/html" }),
  });
  const t0 = Date.now();
  const res = await api.fetchNearbyPlaces(30.0444, 31.2357, 5, { forceRefresh: true });
  const elapsed = Date.now() - t0;
  assert.equal(res.sourceType, "local-snapshot");
  assert.equal(res.isFallback, true);
  assert.ok(res.places.length > 0, "Expected Cairo local fallback places");
  assert.ok(res.snapshotTimestamp, "Expected real snapshotTimestamp");
  assert.ok(elapsed < 3000, `Expected fast fallback, got ${elapsed}ms`);
  // Distances must be strictly sorted ascending
  for (let i = 1; i < res.places.length; i++) {
    assert.ok(res.places[i].distance_km >= res.places[i - 1].distance_km);
  }
  // No Overture-only places ever leaked
  assert.ok(res.places.every((p) => p.matchSource !== "overture-only" && p.source !== "Overture"));
});

test("7. Offline mode immediately skips Overpass wait and uses local tiles", async () => {
  let externalCalls = 0;
  const { api } = createOverpassSandbox({
    onLine: false,
    fetchImpl: async () => {
      externalCalls++;
      throw new Error("Should not call external network while offline");
    },
  });
  const t0 = Date.now();
  const res = await api.fetchNearbyPlaces(31.2001, 29.9187, 5, { forceRefresh: true });
  assert.equal(externalCalls, 0);
  assert.equal(res.sourceType, "local-snapshot");
  assert.ok(res.places.length > 0);
  assert.ok(Date.now() - t0 < 1500);
});

test("8. Changing area aborts in-flight search cleanly with ABORTED", async () => {
  const { api } = createOverpassSandbox({
    fetchImpl: async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      }),
  });
  const ctrl = new AbortController();
  const p = api.fetchNearbyPlaces(30.0444, 31.2357, 5, { forceRefresh: true, signal: ctrl.signal });
  setTimeout(() => ctrl.abort(), 80);
  await assert.rejects(() => p, (err) => api.isAbortError(err));
});

test("9. All Overpass failed AND remote empty spot -> throws error instead of empty state", async () => {
  const { api } = createOverpassSandbox({
    fetchImpl: async () => makeResponse("Bad Gateway", { ok: false, status: 502 }),
  });
  await assert.rejects(
    () => api.fetchNearbyPlaces(0.0, 0.0, 5, { forceRefresh: true }),
    (err) => err.code === "HTTP_ERROR" || err.code === "LIVE_UNAVAILABLE" || err.code === "TIMEOUT",
  );
});

test("10. Local dist/ index covers 7 target regions across 5, 10, and 20 km without loading all Egypt", async () => {
  const { api } = createOverpassSandbox({
    fetchImpl: async () => makeResponse("Service Unavailable", { ok: false, status: 503 }),
  });
  const manifest = JSON.parse(readFileSync(path.join(DIST, "data", "local", "manifest.json"), "utf8"));
  const regions = [
    ["القاهرة", 30.0444, 31.2357],
    ["الجيزة", 30.0131, 31.2089],
    ["الإسكندرية", 31.2001, 29.9187],
    ["طنطا", 30.7865, 31.0004],
    ["الأقصر", 25.6872, 32.6396],
    ["أسوان", 24.0889, 32.8998],
    ["شمال سيناء", 31.1316, 33.7984],
  ];

  const rows = [];
  for (const [name, lat, lng] of regions) {
    for (const r of [5, 10, 20]) {
      const local = await api.fetchLocalPlaces(lat, lng, r);
      assert.ok(local !== null, `Manifest failed for ${name}`);
      assert.ok(local.tilesLoaded < manifest.tileCount, `Loaded too many tiles for ${name}`);
      assert.ok(local.tilesLoaded <= 12, `Expected small subset of tiles, got ${local.tilesLoaded}`);
      assert.ok(
        local.places.every((p) => p.distance_km <= r + 0.5),
        `Place exceeded ${r}km radius in ${name}`,
      );
      rows.push({
        region: name,
        radiusKm: r,
        places: local.places.length,
        verified: local.places.filter((p) => p.verification?.verified).length,
        bothSources: local.places.filter((p) => p.matchSource === "both").length,
        tilesLoaded: local.tilesLoaded,
      });
    }
  }
  console.table(rows);
  assert.ok(rows.every((row) => row.places > 0), "Expected real local OSM places in every tested region & radius");
});

test("11. Verification index preserves OSM score, checks name+distance, never overwrites non-empty fields", async () => {
  const verificationIdx = JSON.parse(readFileSync(path.join(DIST, "data", "osm-verification.json"), "utf8"));
  const firstId = Object.keys(verificationIdx)[0];
  const sample = verificationIdx[firstId];
  const { api } = createOverpassSandbox({});
  const osmPlace = {
    id: firstId,
    name: sample.name,
    name_ar: sample.name_ar,
    name_en: sample.name_en,
    lat: sample.lat,
    lng: sample.lon,
    phone: "+201111111111",
    website: null,
    verification: { score: 1, maxScore: 6, verified: false, level: "low", label: "غير مؤكد", reasons: ["phone"], missing: [] },
  };
  const [verified] = await api.applySourceVerification([osmPlace]);
  assert.equal(verified.matchSource, "both");
  assert.equal(verified.verification.verified, true);
  assert.equal(verified.verification.score, 1, "Original OSM score must be preserved");
  assert.equal(verified.phone, "+201111111111", "Existing phone must NOT be overwritten");

  const distantPlace = { ...osmPlace, lat: sample.lat + 0.01 };
  const [rejected] = await api.applySourceVerification([distantPlace]);
  assert.equal(rejected.matchSource, "osm-only");
  assert.equal(rejected.verification.verified, false);
});
