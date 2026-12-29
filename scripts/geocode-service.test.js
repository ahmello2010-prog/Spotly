import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildWrittenSearchQueries,
  createGeocodeService,
  extractSignificantTokens,
  extractTypedEntities,
  isWithinEgypt,
  stripHouseNumbersAndLandmarks,
} from "../lib/geocode-service.js";
import { createApp } from "../server.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function makeJsonResponse(payload, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => payload,
  };
}

test("1. stripHouseNumbersAndLandmarks and extractTypedEntities parse Egyptian written addresses cleanly", () => {
  const res = stripHouseNumbersAndLandmarks("١٥ ش جامعة الدول العربية برج 4 بجوار مكتبة ألوان");
  assert.match(res.street, /شارع جامعة الدول العربية/);
  assert.doesNotMatch(res.street, /١٥|15|برج/);
  assert.equal(res.landmark, "مكتبة ألوان");

  const entities = extractTypedEntities("قطعة 44 التجمع الخامس شارع التسعين الشمالي خلف كايرو فيستيفال");
  assert.ok(entities.some((e) => e.includes("شارع التسعين الشمالي")));
});

test("2. buildWrittenSearchQueries builds queries from written address text WITHOUT forcing dropdown area", () => {
  const queries = buildWrittenSearchQueries({
    address: "25 شارع عباس العقاد بجوار جنينة مول",
    governorate: "القاهرة",
  });
  assert.ok(queries.some((q) => q.query.includes("شارع عباس العقاد")));
  assert.ok(queries.some((q) => q.query.includes("جنينة مول")));
  assert.ok(queries.every((q) => !q.query.includes("الزمالك")));
});

test("3. geocodeAddress rejects dropdown area-only hits that ignore written street words", async () => {
  const service = createGeocodeService({
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("nominatim")) {
        // Simulates Nominatim dropping unknown street and returning only the area
        return makeJsonResponse([
          {
            lat: "30.0616",
            lon: "31.2194",
            name: "الزمالك",
            display_name: "الزمالك، القاهرة، مصر",
            class: "place",
            type: "suburb",
            address: { suburb: "الزمالك", city: "القاهرة" },
            importance: 0.7,
          },
        ]);
      }
      return makeJsonResponse({ features: [], elements: [] });
    },
  });

  const out = await service.geocodeAddress({
    address: "19 شارع سري غير موجود",
    area: "الزمالك",
    governorate: "القاهرة",
    anchorLat: 30.0616,
    anchorLng: 31.2194,
  });

  assert.equal(out.ok, true);
  assert.equal(out.found, false);
  assert.equal(out.precision, "none");
});

test("4. geocodeAddress matches written street/landmark over wrong dropdown area", async () => {
  const service = createGeocodeService({
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("nominatim")) {
        return makeJsonResponse([
          {
            lat: "30.0561",
            lon: "31.3372",
            name: "شارع عباس العقاد",
            display_name: "شارع عباس العقاد، مدينة نصر، القاهرة، مصر",
            class: "highway",
            type: "secondary",
            address: { road: "شارع عباس العقاد", suburb: "مدينة نصر", city: "القاهرة" },
            importance: 0.68,
          },
        ]);
      }
      return makeJsonResponse({ features: [] });
    },
  });

  const out = await service.geocodeAddress({
    address: "25 ش عباس العقاد بجوار جنينة مول",
    area: "الزمالك",
    governorate: "القاهرة",
    anchorLat: 30.0616,
    anchorLng: 31.2194,
  });

  assert.equal(out.ok, true);
  assert.equal(out.found, true);
  assert.equal(out.lat, 30.0561);
  assert.equal(out.lng, 31.3372);
  assert.equal(out.zoom, 16);
  assert.match(out.displayName, /عباس العقاد/);
});

test("5. geocodeAddress falls back to Overpass Arabic regex search when Nominatim & Photon miss spelling", async () => {
  const service = createGeocodeService({
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("overpass-api.de")) {
        return makeJsonResponse({
          elements: [
            {
              type: "way",
              id: 5001,
              center: { lat: 30.0542, lon: 31.3491 },
              tags: {
                name: "شارع مصطفي النحاس",
                highway: "primary",
                "addr:suburb": "مدينة نصر",
              },
            },
          ],
        });
      }
      return makeJsonResponse([]);
    },
  });

  const out = await service.geocodeAddress({
    address: "شارع مصطفى النحاس",
    area: "مدينة نصر",
    governorate: "القاهرة",
    anchorLat: 30.0561,
    anchorLng: 31.3301,
  });

  assert.equal(out.ok, true);
  assert.equal(out.found, true);
  assert.equal(out.source, "overpass");
  assert.equal(out.lat, 30.0542);
  assert.equal(out.lng, 31.3491);
});

test("6. geocodeAddress filters out results outside Egypt and returns up to 3 verified candidates", async () => {
  const service = createGeocodeService({
    fetchImpl: async (url) => {
      if (String(url).includes("nominatim")) {
        return makeJsonResponse([
          {
            lat: "48.8566",
            lon: "2.3522",
            name: "Rue Nasr",
            display_name: "Paris, France",
            class: "highway",
            type: "secondary",
            importance: 0.99,
          },
          {
            lat: "29.9612",
            lon: "31.2691",
            name: "شارع النصر",
            display_name: "شارع النصر، المعادي الجديدة، القاهرة",
            class: "highway",
            type: "primary",
            address: { road: "شارع النصر" },
            importance: 0.6,
          },
          {
            lat: "30.0672",
            lon: "31.3321",
            name: "طريق النصر",
            display_name: "طريق النصر، مدينة نصر، القاهرة",
            class: "highway",
            type: "primary",
            address: { road: "طريق النصر" },
            importance: 0.7,
          },
        ]);
      }
      return makeJsonResponse({ features: [] });
    },
  });

  const out = await service.geocodeAddress({
    address: "شارع النصر",
    governorate: "القاهرة",
    bbox: "29.82,31.21,30.22,31.78",
  });

  assert.equal(out.found, true);
  assert.ok(isWithinEgypt(out.lat, out.lng));
  assert.equal(out.candidates.length, 2);
});

test("7. Express GET /api/geocode validates input and returns candidate scopes for valid address", async () => {
  const app = createApp({
    geocodeOptions: {
      fetchImpl: async (url) => {
        if (String(url).includes("nominatim")) {
          return makeJsonResponse([
            {
              lat: "30.0621",
              lon: "31.2199",
              name: "شارع البرازيل",
              display_name: "شارع البرازيل، الزمالك، القاهرة",
              class: "highway",
              type: "residential",
              address: { road: "شارع البرازيل" },
              importance: 0.65,
            },
          ]);
        }
        return makeJsonResponse({ features: [] });
      },
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const badRes = await fetch(`http://127.0.0.1:${port}/api/geocode`);
    assert.equal(badRes.status, 400);

    const okRes = await fetch(
      `http://127.0.0.1:${port}/api/geocode?address=${encodeURIComponent("10 شارع البرازيل")}&governorate=${encodeURIComponent("القاهرة")}`,
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.equal(okJson.found, true);
    assert.equal(okJson.lat, 30.0621);
    assert.ok(extractSignificantTokens("شارع البرازيل").includes("البرازيل"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("8. add.html and js/add.js keep search button below address, render candidates safely, and never auto-drop pin", () => {
  const html = readFileSync(path.join(ROOT, "add.html"), "utf8");
  const js = readFileSync(path.join(ROOT, "js", "add.js"), "utf8");

  const addrIdx = html.indexOf('id="address"');
  const btnIdx = html.indexOf('id="locate-address-btn"');
  const mapIdx = html.indexOf('id="add-map"');
  assert.ok(addrIdx !== -1 && btnIdx !== -1 && mapIdx !== -1);
  assert.ok(addrIdx < btnIdx && btnIdx < mapIdx);

  assert.match(js, /locateAddressBtn\?\.addEventListener\("click", locateAddressOnMap\)/);
  assert.match(js, /scoreWrittenCandidateClient/);
  assert.match(js, /renderAddressCandidates/);
  assert.doesNotMatch(js, /innerHTML\s*=.*displayName/);
});
