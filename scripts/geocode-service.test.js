import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildGeocodeSteps,
  createGeocodeService,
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

test("1. stripHouseNumbersAndLandmarks normalizes Arabic digits, street shorthands, and landmark hints", () => {
  const res = stripHouseNumbersAndLandmarks("١٥ ش جامعة الدول العربية برج 4 بجوار مكتبة ألوان");
  assert.match(res.street, /شارع جامعة الدول العربية/);
  assert.doesNotMatch(res.street, /١٥|15|برج/);
  assert.equal(res.landmark, "مكتبة ألوان");
});

test("2. buildGeocodeSteps constructs stepped fallback queries (exact -> street -> landmark -> area)", () => {
  const steps = buildGeocodeSteps({
    address: "15 شارع البرازيل أمام سفارة هولندا",
    area: "الزمالك",
    governorate: "القاهرة",
  });
  assert.equal(steps[0].precision, "exact");
  assert.match(steps[0].query, /15 شارع البرازيل/);
  assert.ok(steps.some((s) => s.precision === "street" && s.query.includes("شارع البرازيل")));
  assert.ok(steps.some((s) => s.precision === "street" && s.query.includes("سفارة هولندا")));
  assert.equal(steps[steps.length - 1].precision, "area");
  assert.match(steps[steps.length - 1].query, /الزمالك, القاهرة, مصر/);
});

test("3. geocodeAddress falls back smoothly to nearest street when house number query returns no results", async () => {
  const requestedQueries = [];
  const service = createGeocodeService({
    fetchImpl: async (url) => {
      const u = new URL(url);
      if (u.hostname === "nominatim.openstreetmap.org") {
        const q = u.searchParams.get("q") || "";
        requestedQueries.push(q);
        if (q.startsWith("999 شارع التحرير")) {
          return makeJsonResponse([]);
        }
        if (q.startsWith("شارع التحرير")) {
          return makeJsonResponse([
            {
              lat: "30.0389",
              lon: "31.2114",
              display_name: "شارع التحرير، الدقي، الجيزة، مصر",
              class: "highway",
              type: "primary",
              importance: 0.72,
            },
          ]);
        }
      }
      return makeJsonResponse({ features: [] });
    },
  });

  const out = await service.geocodeAddress({
    address: "999 شارع التحرير بجوار محطة مترو الدقي",
    area: "الدقي",
    governorate: "الجيزة",
    anchorLat: 30.0385,
    anchorLng: 31.2122,
  });

  assert.equal(out.ok, true);
  assert.equal(out.found, true);
  assert.equal(out.precision, "street");
  assert.equal(out.zoom, 16);
  assert.ok(isWithinEgypt(out.lat, out.lng));
  assert.ok(requestedQueries.length >= 2);
});

test("4. geocodeAddress filters out results outside Egypt and prefers results inside governorate bbox", async () => {
  const service = createGeocodeService({
    fetchImpl: async (url) => {
      if (String(url).includes("nominatim")) {
        return makeJsonResponse([
          {
            lat: "48.8566",
            lon: "2.3522",
            display_name: "Paris, France",
            class: "place",
            type: "city",
            importance: 0.99,
          },
          {
            lat: "31.2005",
            lon: "29.9191",
            display_name: "طريق الجيش، محطة الرمل، الإسكندرية",
            class: "highway",
            type: "secondary",
            importance: 0.5,
          },
        ]);
      }
      return makeJsonResponse({ features: [] });
    },
  });

  const out = await service.geocodeAddress({
    address: "طريق الجيش",
    area: "محطة الرمل",
    governorate: "الإسكندرية",
    bbox: "31.0,29.7,31.4,30.2",
  });

  assert.equal(out.found, true);
  assert.equal(out.lat, 31.2005);
  assert.equal(out.lng, 29.9191);
});

test("5. geocodeAddress falls back to area anchor coordinates when external providers fail", async () => {
  const service = createGeocodeService({
    fetchImpl: async () => {
      throw new Error("Network unreachable");
    },
  });

  const out = await service.geocodeAddress({
    address: "شارع غير مسجل",
    area: "الزمالك",
    governorate: "القاهرة",
    anchorLat: 30.0616,
    anchorLng: 31.2194,
  });

  assert.equal(out.ok, true);
  assert.equal(out.found, true);
  assert.equal(out.precision, "area");
  assert.equal(out.source, "area-fallback");
  assert.equal(out.lat, 30.0616);
  assert.equal(out.lng, 31.2194);
});

test("6. Express GET /api/geocode returns 400 for empty input and 200 JSON for valid address", async () => {
  const app = createApp({
    geocodeOptions: {
      fetchImpl: async () =>
        makeJsonResponse([
          {
            lat: "30.0621",
            lon: "31.2199",
            display_name: "شارع البرازيل، الزمالك، القاهرة",
            class: "highway",
            type: "residential",
            importance: 0.65,
          },
        ]),
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const badRes = await fetch(`http://127.0.0.1:${port}/api/geocode`);
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.equal(badJson.ok, false);

    const okRes = await fetch(
      `http://127.0.0.1:${port}/api/geocode?address=${encodeURIComponent("10 شارع البرازيل")}&area=${encodeURIComponent("الزمالك")}&governorate=${encodeURIComponent("القاهرة")}`,
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.equal(okJson.found, true);
    assert.equal(okJson.lat, 30.0621);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("7. add.html and js/add.js wire address search button below textarea and keep manual pin required", () => {
  const html = readFileSync(path.join(ROOT, "add.html"), "utf8");
  const js = readFileSync(path.join(ROOT, "js", "add.js"), "utf8");

  const addrIdx = html.indexOf('id="address"');
  const btnIdx = html.indexOf('id="locate-address-btn"');
  const mapIdx = html.indexOf('id="add-map"');
  assert.ok(addrIdx !== -1 && btnIdx !== -1 && mapIdx !== -1);
  assert.ok(addrIdx < btnIdx && btnIdx < mapIdx, "Search button must sit directly below address field before map");

  assert.match(js, /locateAddressBtn\?\.addEventListener\("click", locateAddressOnMap\)/);
  assert.match(js, /fetch\(`\/api\/geocode\?/);
  assert.match(js, /geocodeDirectlyFromBrowser/);
  assert.doesNotMatch(js, /innerHTML\s*=.*displayName/);
});
