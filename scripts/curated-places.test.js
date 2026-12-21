import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const curatedDoc = JSON.parse(readFileSync(path.join(ROOT, "data", "curated-places.json"), "utf8"));
const distCuratedPath = path.join(ROOT, "dist", "data", "curated-places.json");

function createSandbox() {
  const baseUrl = "https://curated-test.local/";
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
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: async (url) => {
      const s = String(url);
      if (s.endsWith("curated-places.json")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => curatedDoc,
        };
      }
      if (s.endsWith("osm-verification.json") || s.endsWith("place-reviews.json")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({ version: 2, reviews: {} }),
        };
      }
      throw new Error(`Unexpected fetch: ${s}`);
    },
  };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "egypt-locations.js"), "utf8"), ctx);
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "overpass.js"), "utf8"), ctx);
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "planner.js"), "utf8"), ctx);
  return ctx;
}

function searchLikeOuting(places, query, categoryMeta, normalizeAr) {
  const q = normalizeAr(query);
  return places.filter((place) => {
    const childTerms = Array.isArray(place.containedVenues)
      ? place.containedVenues.flatMap((v) => [
          v.name,
          v.name_en,
          v.subcategory,
          ...(Array.isArray(v.aliases) ? v.aliases : []),
        ])
      : [];
    const haystack = normalizeAr(
      [
        place.name,
        place.name_ar,
        place.name_en,
        ...(Array.isArray(place.aliases) ? place.aliases : []),
        place.subcategory,
        categoryMeta[place.category]?.label,
        place.address,
        place.district,
        place.city,
        place.governorateName,
        place.cuisine,
        place.parentPlaceName,
        ...childTerms,
      ]
        .filter(Boolean)
        .join(" "),
    );
    return haystack.includes(q);
  });
}

test("1. cafe_complex category is registered in overpass, planner, review server, and has icon SVG", () => {
  const ctx = createSandbox();
  assert.equal(ctx.window.WTPOverpass.CATEGORY_META.cafe_complex?.label, "مجمع كافيهات");
  assert.ok(existsSync(path.join(ROOT, "img", "categories", "cafe_complex.svg")));
  const reviewSrc = readFileSync(path.join(ROOT, "scripts", "review-server.js"), "utf8");
  assert.match(reviewSrc, /"cafe_complex"/);
  assert.match(reviewSrc, /cafe_complex:\s*"مجمع كافيهات"/);
  const plannerSrc = readFileSync(path.join(ROOT, "js", "planner.js"), "utf8");
  assert.match(plannerSrc, /cafe_complex:\s*"مجمع كافيهات"/);
});

test("2. Water Park and inside venues have valid schema, zero fabricated coords, and bidirectional links", () => {
  assert.ok(existsSync(distCuratedPath), "dist/data/curated-places.json should be copied by build");
  const wp = curatedDoc.places.find((p) => p.id === "curated/water-park-6-october");
  const noor = curatedDoc.places.find((p) => p.id === "curated/noor-lounge-water-park");
  const wok = curatedDoc.places.find((p) => p.id === "curated/mr-wok-water-park");
  const skate = curatedDoc.places.find((p) => p.id === "curated/egy-skatepark-water-park");
  assert.ok(wp && noor && wok && skate);
  assert.equal(wp.category, "cafe_complex");
  assert.equal(noor.category, "cafe");
  assert.equal(wok.category, "restaurant");
  assert.equal(skate.category, "entertainment");
  for (const item of [wp, noor, wok, skate]) {
    assert.equal(item.lat, null);
    assert.equal(item.lng, null);
    assert.equal(item.coordinatesVerified, false);
    assert.equal(item.governorateId, "giza");
  }
  const childIds = wp.containedVenues.map((v) => v.id);
  assert.deepEqual(childIds, [noor.id, wok.id, skate.id]);
  for (const child of [noor, wok, skate]) {
    assert.equal(child.parentPlaceId, wp.id);
  }
});

test("3. Appears in 6 October, Sheikh Zayed, Hadayek October, and broad Giza — never leaks to other governorates", async () => {
  const ctx = createSandbox();
  const api = ctx.window.WTPOverpass;

  const oct5 = await api.mergeCuratedPlaces([], { lat: 29.9721, lng: 31.0177 }, 5);
  assert.equal(oct5.length, 4);
  assert.ok(oct5.some((p) => p.id === "curated/water-park-6-october"));
  assert.ok(oct5.some((p) => p.id === "curated/noor-lounge-water-park"));

  const zayed5 = await api.mergeCuratedPlaces([], { lat: 30.0365, lng: 31.0081 }, 5);
  assert.equal(zayed5.length, 4);

  const hadayek5 = await api.mergeCuratedPlaces([], { lat: 29.935812, lng: 31.046938 }, 5);
  assert.equal(hadayek5.length, 4);

  const giza20 = await api.mergeCuratedPlaces([], { lat: 30.0131, lng: 31.2089 }, 20);
  assert.equal(giza20.length, 4);

  const nasrCity = await api.mergeCuratedPlaces([], { lat: 30.0561, lng: 31.3301 }, 10);
  assert.equal(nasrCity.length, 0);

  const alex = await api.mergeCuratedPlaces([], { lat: 31.2001, lng: 29.9187 }, 20);
  assert.equal(alex.length, 0);

  const aswan = await api.mergeCuratedPlaces([], { lat: 24.0889, lng: 32.8998 }, 20);
  assert.equal(aswan.length, 0);
});

test("4. Search matches Water Park, ووتر بارك, وتر بارك, Noor Lounge, and نور لونج", async () => {
  const ctx = createSandbox();
  const api = ctx.window.WTPOverpass;
  const normalizeAr = ctx.window.WTPEgyptLocations.normalizeArabic;
  const places = await api.mergeCuratedPlaces([], { lat: 29.9721, lng: 31.0177 }, 5);

  for (const q of ["Water Park", "ووتر بارك", "وتر بارك"]) {
    const res = searchLikeOuting(places, q, api.CATEGORY_META, normalizeAr);
    assert.ok(res.some((p) => p.id === "curated/water-park-6-october"), `Expected Water Park for query: ${q}`);
    assert.ok(res.some((p) => p.id === "curated/noor-lounge-water-park"), `Expected Noor Lounge linked for query: ${q}`);
  }
  for (const q of ["Noor Lounge", "نور لونج", "نور لاونج"]) {
    const res = searchLikeOuting(places, q, api.CATEGORY_META, normalizeAr);
    assert.ok(res.some((p) => p.id === "curated/noor-lounge-water-park"), `Expected Noor Lounge for query: ${q}`);
    assert.ok(res.some((p) => p.id === "curated/water-park-6-october"), `Expected parent Water Park for query: ${q}`);
  }
});

test("5. Deduplication skips duplicate in 6 October bbox but keeps Water Park 6 Oct distinct from Maadi/Ras El Bar", async () => {
  const ctx = createSandbox();
  const api = ctx.window.WTPOverpass;

  const withMaadiOther = await api.mergeCuratedPlaces(
    [{ id: "way/1227791528", name: "ووتر بارك", name_en: "Water Park", lat: 29.963707, lng: 31.241359 }],
    { lat: 29.9721, lng: 31.0177 },
    5,
  );
  assert.ok(withMaadiOther.some((p) => p.id === "curated/water-park-6-october"));

  const withLocalDup = await api.mergeCuratedPlaces(
    [{ id: "node/999999", name: "ووتر بارك", name_en: "Water Park", lat: 30.015, lng: 30.955 }],
    { lat: 29.9721, lng: 31.0177 },
    5,
  );
  assert.equal(withLocalDup.some((p) => p.id === "curated/water-park-6-october"), false);
  assert.equal(withLocalDup.filter((p) => p.name === "ووتر بارك").length, 1);
});

test("6. fetchPlaceById resolves curated/water-park-6-october directly with honest unverified location status", async () => {
  const ctx = createSandbox();
  const api = ctx.window.WTPOverpass;
  const wp = await api.fetchPlaceById("curated/water-park-6-october");
  assert.ok(wp);
  assert.equal(wp.category, "cafe_complex");
  assert.equal(wp.quality.suitableForOuting, true);
  assert.equal(wp.quality.existenceConfidence.level, "high");
  assert.equal(wp.quality.locationConfidence.level, "low");
  assert.equal(wp.lat, null);
  assert.equal(wp.lng, null);
  assert.match(wp.quality.googleMapsReviewUrl, /google\.com\/maps\/search/);
});
