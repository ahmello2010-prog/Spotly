import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const curatedDoc = JSON.parse(readFileSync(path.join(ROOT, "data", "curated-places.json"), "utf8"));
const localManifest = JSON.parse(readFileSync(path.join(ROOT, "data", "local", "manifest.json"), "utf8"));

function createSandbox({ fetchImpl } = {}) {
  const store = new Map();
  const baseUrl = "https://fav-test.local/";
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
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    fetch:
      fetchImpl ||
      (async (url) => {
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
        if (s.endsWith("data/local/manifest.json")) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => localManifest,
          };
        }
        const tileMatch = /data\/local\/(tiles\/[^?]+)$/.exec(s);
        if (tileMatch) {
          const tileJson = JSON.parse(readFileSync(path.join(ROOT, "data", "local", tileMatch[1]), "utf8"));
          return {
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => tileJson,
          };
        }
        return {
          ok: false,
          status: 503,
          headers: new Headers({ "content-type": "text/plain" }),
          text: async () => "Service Unavailable",
        };
      }),
  };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "egypt-locations.js"), "utf8"), ctx);
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "overpass.js"), "utf8"), ctx);
  return { ctx, api: ctx.window.WTPOverpass };
}

test("1. Favorite snapshot save/get/remove persists verified and unverified/excluded places across sessions", () => {
  const { api } = createSandbox();
  const excludedPlace = {
    id: "node/123456789",
    name: "مكان تجريبي غير موثق",
    category: "cafe",
    lat: 31.2001,
    lng: 29.9187,
    governorateName: "الإسكندرية",
    quality: { status: "excluded", statusLabel: "مستبعد", suitableForOuting: false, verified: false },
    verification: { verified: false, level: "low", label: "غير موثّق" },
  };

  api.saveFavoriteSnapshot(excludedPlace);
  const loaded = api.getFavoriteSnapshot(excludedPlace.id);
  assert.ok(loaded);
  assert.equal(loaded.name, "مكان تجريبي غير موثق");
  assert.equal(loaded.quality.status, "excluded");
  assert.equal(loaded.governorateName, "الإسكندرية");

  api.removeFavoriteSnapshot(excludedPlace.id);
  assert.equal(api.getFavoriteSnapshot(excludedPlace.id), null);
});

test("2. fetchPlacesByIds resolves curated (verified & unpinned) and distant OSM places from local tiles", async () => {
  const { api } = createSandbox();
  // Pick a real OSM place from Alexandria tiles while searching from Aswan!
  const firstTileKey = Object.keys(localManifest.tiles).find((k) => {
    const t = localManifest.tiles[k];
    return t && t.file && t.count > 0;
  });
  const tileData = JSON.parse(
    readFileSync(path.join(ROOT, "data", "local", localManifest.tiles[firstTileKey].file), "utf8"),
  );
  const sampleOsm = tileData.places.find((p) => p && /^(node|way|relation)\/\d+$/.test(p.id));
  assert.ok(sampleOsm, "Expected a real OSM record in local tiles");

  const resolved = await api.fetchPlacesByIds(
    ["curated/water-park-6-october", "curated/mr-wok-water-park", sampleOsm.id],
    { userLocation: { lat: 24.0889, lng: 32.8998 } },
  );
  assert.equal(resolved.length, 3);
  assert.ok(resolved.some((p) => p.id === "curated/water-park-6-october" && p.quality.status === "verified"));
  assert.ok(resolved.some((p) => p.id === "curated/mr-wok-water-park" && p.quality.status === "limited_data"));
  assert.ok(resolved.some((p) => p.id === sampleOsm.id));
});

test("3. fetchPlaceById falls back to saved favorite snapshot when Overpass is unavailable", async () => {
  const { api } = createSandbox();
  const favPlace = {
    id: "node/998877665",
    name: "كافيه أسوان المفضل",
    category: "cafe",
    lat: 24.09,
    lng: 32.9,
    governorateName: "أسوان",
    quality: { status: "limited_data", verified: false, suitableForOuting: true },
  };
  api.saveFavoriteSnapshot(favPlace);
  const found = await api.fetchPlaceById("node/998877665");
  assert.ok(found);
  assert.equal(found.name, "كافيه أسوان المفضل");
  assert.equal(found.governorateName, "أسوان");
});

test("4. outing.js favorites mode bypasses location, verifiedOnly, excluded, and hidden filters", () => {
  const outingSrc = readFileSync(path.join(ROOT, "js", "outing.js"), "utf8");
  assert.match(outingSrc, /if \(state\.favoritesOnly\) \{\s*\/\/[^\n]*\n\s*return getFavoritePlaces\(\);/);
  assert.match(outingSrc, /if \(!state\.userLocation && !state\.favoritesOnly\)/);
  assert.match(outingSrc, /hydrateMissingFavorites\(\)/);
  assert.match(outingSrc, /data-fav-id="\$\{escapeHtml\(place\.id\)\}"/);
  const placeSrc = readFileSync(path.join(ROOT, "js", "place.js"), "utf8");
  assert.match(placeSrc, /api\.saveFavoriteSnapshot\?\.\(place\)/);
  assert.match(placeSrc, /api\.removeFavoriteSnapshot\?\.\(place\.id\)/);
});
