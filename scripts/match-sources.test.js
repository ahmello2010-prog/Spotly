import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { matchPlaces } from "./match-sources.js";
import { normalizeName, similarity, siteBounds } from "./place-sources.js";

test("covers all 27 site governorates", async () => {
  const bounds = await siteBounds();
  assert.equal(bounds.length, 27);
  assert.equal(new Set(bounds.map(b => b.id)).size, 27);
});

test("matches Arabic names and fills missing fields without replacing values", () => {
  const osm = [{ id: "node/1", name: "مَقهى النيل", lat: 30, lon: 31,
    phone: "123", verification: { score: 1, verified: false } }];
  const overture = [{ id: "o1", name: "مقهى النيل", lat: 30.0005, lon: 31,
    phone: "", website: "https://example.com", confidence: 0.7 }];
  const [place] = matchPlaces(osm, overture);
  assert.equal(place.matchSource, "both");
  assert.equal(place.verification.verified, true);
  assert.equal(place.verification.score, 1);
  assert.equal(place.phone, "123");
  assert.equal(place.website, "https://example.com");
  assert.equal(osm[0].website, undefined);
  assert.equal(similarity(normalizeName("مَقهى النيل"), normalizeName("مقهى النيل")), 1);
});

test("keeps single-source records and rejects distant or dissimilar names", () => {
  const places = matchPlaces(
    [{ id: "node/2", name: "Museum", lat: 30, lon: 31, verification: { score: 2 } }],
    [{ id: "o2", name: "Museum", lat: 30.002, lon: 31, confidence: 0.6 },
      { id: "o3", name: "Cafe", lat: 30, lon: 31 }],
  );
  assert.deepEqual(places.map(p => p.matchSource), ["osm-only", "overture-only", "overture-only"]);
  assert.ok(places.every(p => p.singleSource));
  assert.equal(places[0].verification.score, 2);
  assert.equal(places[1].verification.score, 0.6);
});

test("a source record is matched at most once", () => {
  const places = matchPlaces(
    [{ name: "Cafe", lat: 30, lon: 31 }, { name: "Cafe", lat: 30.0004, lon: 31 }],
    [{ id: "o1", name: "Cafe", lat: 30.0001, lon: 31 }],
  );
  assert.deepEqual(places.map(p => p.matchSource), ["both", "osm-only"]);
});

test("the site applies the verification index only to the matching OSM place", async () => {
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const context = {
    window: {}, document: { currentScript: { src: "https://example.test/js/overpass.js" } },
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    localStorage: storage, sessionStorage: storage,
    fetch: async url => String(url).endsWith("osm-verification.json")
      ? { ok: true, json: async () => ({
        "node/1": { name: "Cafe", lat: 30, lon: 31, website: "https://example.com", overtureId: "o1" },
        "node/2": { name: "Cafe Two", lat: 31, lon: 31 },
      }) }
      : { ok: true, text: async () => JSON.stringify({ elements: [
        { type: "node", id: 1, lat: 30, lon: 31, tags: { name: "Cafe", amenity: "cafe" } },
        { type: "node", id: 2, lat: 30, lon: 31, tags: { name: "Cafe Two", amenity: "cafe" } },
      ] }) },
  };
  vm.runInNewContext(readFileSync(new URL("../js/overpass.js", import.meta.url), "utf8"), context);
  const { places } = await context.window.WTPOverpass.fetchNearbyPlaces(30, 31);
  assert.equal(places[0].matchSource, "both");
  assert.equal(places[0].verification.verified, true);
  assert.equal(places[0].website, "https://example.com/");
  assert.equal(places[1].matchSource, "osm-only");
});
