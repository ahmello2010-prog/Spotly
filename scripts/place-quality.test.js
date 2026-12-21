import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { matchPlaces } from "./match-sources.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createSandbox({ verificationIndex = {}, reviews = {}, fetchImpl = null, useDistLocal = false } = {}) {
  const baseDir = useDistLocal ? path.join(ROOT, "dist") : ROOT;
  const baseUrl = "https://quality.test/";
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
    fetch: async (url, init) => {
      const s = String(url);
      if (s.endsWith("osm-verification.json")) {
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => verificationIndex };
      }
      if (s.endsWith("place-reviews.json")) {
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ version: 2, reviews }) };
      }
      if (useDistLocal && s.startsWith(`${baseUrl}data/local/`)) {
        const rel = s.slice(baseUrl.length);
        const fp = path.join(baseDir, rel);
        if (!existsSync(fp)) return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
        const text = readFileSync(fp, "utf8");
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), text: async () => text, json: async () => JSON.parse(text) };
      }
      if (fetchImpl) return fetchImpl(url, init);
      throw new Error(`Unexpected fetch: ${s}`);
    },
  };
  vm.runInNewContext(readFileSync(path.join(baseDir, "js", "overpass.js"), "utf8"), ctx);
  return ctx.window.WTPOverpass;
}

test("1. Real park without phone/website is NOT hidden (limited_data + public)", async () => {
  const api = createSandbox();
  const park = api.normalizeElement({
    type: "way", id: 101, lat: 30.05, lon: 31.23,
    tags: { name: "حديقة عامة", leisure: "park" },
  });
  const [ev] = await api.applySourceVerification([park]);
  assert.equal(ev.quality.suitableForOuting, true);
  assert.equal(ev.quality.status, "limited_data");
  assert.equal(ev.quality.visitability.status, "public");
  assert.equal(ev.quality.dataCompleteness.score, 0);
});

test("2. Historic landmark with official source review earns verified + keeps original OSM score", async () => {
  const api = createSandbox({
    reviews: {
      "way/556429401": {
        osmId: "way/556429401", status: "verified", decision: "verified",
        visitability: "unknown", decisionSource: "automated",
        evidenceSource: "Wikipedia GeoSearch (en:Amarna, 194m)",
        evidenceLinks: [{ label: "Wikipedia: Amarna", url: "https://en.wikipedia.org/wiki/Amarna" }],
        relevance: { location: "matched", category: "matched" },
      },
    },
  });
  const landmark = api.normalizeElement({
    type: "way", id: 556429401, lat: 27.646, lon: 30.896,
    tags: { name: "تل العمارنة", tourism: "attraction" },
  });
  const [ev] = await api.applySourceVerification([landmark]);
  assert.equal(ev.quality.status, "verified");
  assert.equal(ev.quality.suitableForOuting, true);
  assert.equal(ev.quality.visitability.status, "unknown");
  assert.equal(ev.quality.dataCompleteness.score, 0);
  assert.equal(ev.quality.review.decisionSource, "automated");
});

test("3. Existing landmark with restricted entry is modeled independently via visitability=restricted", async () => {
  const api = createSandbox({
    reviews: {
      "node/303": {
        osmId: "node/303", status: "verified", decision: "verified",
        visitability: "restricted", decisionSource: "automated",
        evidenceSource: "official permit notice",
        evidenceLinks: [{ label: "Official", url: "https://www.sis.gov.eg/" }],
      },
    },
  });
  const p = api.normalizeElement({
    type: "node", id: 303, lat: 30.0, lon: 31.0,
    tags: { name: "معلم أثري بتصريح", historic: "monument", access: "permit" },
  });
  const [ev] = await api.applySourceVerification([p]);
  assert.equal(ev.quality.status, "verified");
  assert.equal(ev.quality.visitability.status, "restricted");
});

test("4. Residential villa wrongly tagged as tourism=attraction is excluded or sent to needs_review", async () => {
  const api = createSandbox();
  const forSale = api.normalizeElement({
    type: "node", id: 401, lat: 30.0, lon: 31.0,
    tags: { name: "فيلا للبيع بالتجمع", tourism: "attraction" },
  });
  const [evSale] = await api.applySourceVerification([forSale]);
  assert.equal(evSale.quality.status, "excluded");
  assert.equal(evSale.quality.suitableForOuting, false);

  const bareVilla = api.normalizeElement({
    type: "node", id: 402, lat: 29.943179, lon: 30.985579,
    tags: { name: "فيلا الأنصارى", tourism: "attraction", phone: "01112771766", "addr:street": "طريق الشاذلى", "addr:housenumber": "434" },
  });
  const [evBare] = await api.applySourceVerification([bareVilla]);
  assert.equal(evBare.quality.status, "needs_review");
  assert.equal(evBare.quality.suitableForOuting, false);
  assert.equal(evBare.quality.dataCompleteness.score, 2);
});

test("5. Phone and website alone raise completeness ONLY, NOT verified or location confidence", async () => {
  const api = createSandbox();
  const cafe = api.normalizeElement({
    type: "node", id: 501, lat: 30.05, lon: 31.22,
    tags: { name: "فيلا كافيه", amenity: "cafe", phone: "01000000000", website: "https://example.com" },
  });
  const [evCafe] = await api.applySourceVerification([cafe]);
  assert.equal(evCafe.quality.suitableForOuting, true);
  assert.equal(evCafe.quality.status, "limited_data"); // NOT verified just from phone+website!
  assert.equal(evCafe.quality.dataCompleteness.score, 2);
  assert.equal(evCafe.quality.locationConfidence.level, "low");

  const bareAttraction = api.normalizeElement({
    type: "node", id: 502, lat: 30.0, lon: 31.0,
    tags: { name: "مكان غامض", tourism: "attraction", phone: "01000000000", website: "https://example.com" },
  });
  const [evAttr] = await api.applySourceVerification([bareAttraction]);
  assert.equal(evAttr.quality.status, "needs_review");
  assert.equal(evAttr.quality.verified, false);
});

test("6. Same name with conflicting category (restaurant vs gym) is NOT auto-verified", async () => {
  const matched = matchPlaces(
    [{ id: "node/601", name: "مشويات تجريبية", category: "restaurant", lat: 30.0, lon: 31.0, phone: "0100000000", verification: { score: 1 } }],
    [{ id: "ov-gym-1", name: "مشويات تجريبية", category: "gym", lat: 30.0002, lon: 31.0, confidence: 0.9 }],
  );
  const osmMatch = matched.find((p) => p.id === "node/601");
  assert.equal(osmMatch.matchSource, "conflict");
  assert.equal(osmMatch.verification.verified, false);
  assert.equal(osmMatch.verification.status, "needs_review");

  const api = createSandbox({
    verificationIndex: {
      "node/601": {
        name: "مشويات تجريبية", lat: 30.0002, lon: 31.0,
        overtureId: "ov-gym-1", overtureCategory: "fitness_centre", conflict: true,
        conflictReason: "تعارض تصنيف بين OSM (food) وOverture (sports)",
      },
    },
  });
  const p = api.normalizeElement({
    type: "node", id: 601, lat: 30.0, lon: 31.0,
    tags: { name: "مشويات تجريبية", amenity: "restaurant", phone: "0100000000", website: "https://example.com" },
  });
  const [ev] = await api.applySourceVerification([p]);
  assert.equal(ev.quality.status, "needs_review");
  assert.equal(ev.quality.suitableForOuting, false);
  assert.equal(ev.quality.categoryConfidence.level, "low");
});

test("7. Same name with conflicting address or distant location is rejected/flagged", async () => {
  const api = createSandbox({
    verificationIndex: {
      "node/701": { name: "مطعم الشرق", lat: 30.05, lon: 31.25, overtureId: "ov-far" },
    },
  });
  const far = api.normalizeElement({
    type: "node", id: 701, lat: 30.0, lon: 31.2,
    tags: { name: "مطعم الشرق", amenity: "restaurant" },
  });
  const [evFar] = await api.applySourceVerification([far]);
  assert.equal(evFar.matchSource, "osm-only");
  assert.equal(evFar.quality.status, "limited_data");

  const addrMatched = matchPlaces(
    [{ id: "node/702", name: "مطعم الشرق", category: "restaurant", address: "شارع جامعة الدول", lat: 30.0, lon: 31.0 }],
    [{ id: "ov-addr", name: "مطعم الشرق", category: "restaurant", address: "طريق السويس", lat: 30.0002, lon: 31.0 }],
  );
  assert.equal(addrMatched[0].matchSource, "conflict");
  assert.equal(addrMatched[0].verification.verified, false);
});

test("8. Place with missing data and no conflict stays visible (limited_data); approved exclusion blocks live Overpass too", async () => {
  const api = createSandbox({
    reviews: {
      "node/802": {
        osmId: "node/802", status: "excluded", decision: "exclude_from_outings",
        reason: "تم التحقق أنه غير مناسب للخروج", decisionSource: "human",
        evidenceSource: "verified review",
      },
    },
    fetchImpl: async () => ({
      ok: true, status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      text: async () => JSON.stringify({
        elements: [
          { type: "node", id: 801, lat: 30.04, lon: 31.23, tags: { name: "مطعم بسيط", amenity: "restaurant" } },
          { type: "node", id: 802, lat: 30.04, lon: 31.23, tags: { name: "مكان مستبعد", tourism: "attraction" } },
          { type: "node", id: 803, lat: 30.04, lon: 31.23, tags: { name: "معبد بدون تليفون", tourism: "attraction" } },
        ],
      }),
    }),
  });
  const live = await api.fetchNearbyPlaces(30.04, 31.23, 5, { forceRefresh: true });
  const p1 = live.places.find((p) => p.id === "node/801");
  const p2 = live.places.find((p) => p.id === "node/802");
  const p3 = live.places.find((p) => p.id === "node/803");
  assert.equal(p1.quality.status, "limited_data");
  assert.equal(p1.quality.suitableForOuting, true);
  assert.equal(p2.quality.status, "excluded"); // Live CANNOT override approved exclusion!
  assert.equal(p2.quality.suitableForOuting, false);
  assert.equal(p3.quality.status, "limited_data"); // Recognizable landmark not hidden!
  assert.equal(p3.quality.suitableForOuting, true);
});

test("9. Real dist/ data covers Montaza 3 cases, Abu Omaira, Villa El-Ansary, Bayt al-Sinnari, and all 27 governorates", async () => {
  const reviewsData = JSON.parse(readFileSync(path.join(ROOT, "data", "place-reviews.json"), "utf8"));
  const verIdx = JSON.parse(readFileSync(path.join(ROOT, "data", "osm-verification.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "dist", "data", "local", "manifest.json"), "utf8"));
  assert.equal(manifest.governorates.length, 27, "All 27 Egyptian governorates must exist in dist manifest");
  for (const gov of manifest.governorates) {
    assert.ok(gov.count > 0, `Governorate ${gov.name} must have local snapshot coverage`);
  }

  // Test external source failure -> clean local fallback from dist/
  const apiLocal = createSandbox({
    verificationIndex: verIdx,
    reviews: reviewsData.reviews,
    useDistLocal: true,
    fetchImpl: async () => ({ ok: false, status: 503, headers: new Headers(), text: async () => "down" }),
  });

  // Montaza Park + Tea Island (within 5km of Montaza)
  const montazaRes = await apiLocal.fetchNearbyPlaces(31.2876, 30.0178, 5, { forceRefresh: true });
  const park = montazaRes.places.find((p) => p.id === "way/46771451");
  const teaIsland = montazaRes.places.find((p) => p.id === "node/11341554069");
  assert.equal(park?.quality.status, "verified");
  assert.equal(park?.quality.visitability.status, "public");
  assert.equal(teaIsland?.quality.status, "verified");
  assert.equal(teaIsland?.quality.parentPlaceName, "حدائق المنتزه");
  assert.equal(teaIsland?.quality.visitability.status, "unknown");

  // Royal Greenhouse node/13602496423 is inside Antoniadis (NOT Montaza!)
  const antoRes = await apiLocal.fetchNearbyPlaces(31.2027, 29.949, 5, { forceRefresh: true });
  const greenhouse = antoRes.places.find((p) => p.id === "node/13602496423");
  assert.equal(greenhouse?.quality.status, "limited_data");
  assert.equal(greenhouse?.quality.parentPlaceName, "حدائق أنطونيادس");
  assert.equal(greenhouse?.quality.visitability.status, "unknown");

  // Human exclusions and pending reviews must both remain hidden.
  const abuRes = await apiLocal.fetchNearbyPlaces(29.9801, 31.0964, 5, { forceRefresh: true });
  const abu = abuRes.places.find((p) => p.id === "node/7820448185");
  assert.ok(["needs_review", "excluded"].includes(abu?.quality.status));
  assert.equal(abu?.quality.suitableForOuting, false);

  const ansRes = await apiLocal.fetchNearbyPlaces(29.9432, 30.9856, 5, { forceRefresh: true });
  const ansari = ansRes.places.find((p) => p.id === "node/13893200002");
  assert.ok(["needs_review", "excluded"].includes(ansari?.quality.status));
  assert.equal(ansari?.quality.suitableForOuting, false);

  // Bayt al-Sinnari stays verified public museum
  const sinRes = await apiLocal.fetchNearbyPlaces(30.033, 31.2428, 5, { forceRefresh: true });
  const sinnari = sinRes.places.find((p) => p.id === "node/13337968891");
  assert.equal(sinnari?.quality.status, "verified");
  assert.equal(sinnari?.quality.suitableForOuting, true);
  assert.equal(sinnari?.quality.visitability.status, "public");
});
