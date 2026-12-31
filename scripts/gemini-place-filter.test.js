import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.js";
import {
  GEMINI_ENDPOINT,
  GEMINI_MODEL,
  createGeminiPlaceFilter,
  fetchGeminiApprovedPlaceIds,
  isObviousResidentialRoundabout,
  parseApprovedIdsFromGeminiText,
} from "../lib/gemini-place-filter.js";
import {
  createMysteryChallengeService,
  isStrictlyVerifiedChallengePlace,
} from "../lib/mystery-challenge-service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

test("1. fetchGeminiApprovedPlaceIds calls gemini-2.5-flash via fetch and returns clean ID array", async () => {
  let capturedUrl = null;
  let capturedInit = null;

  const mockFetch = async (url, init) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(["node/101", "way/202", "node/hallucinated-999"]) }],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const places = [
    { id: "node/101", name: "كافيه أرابيكا", category: "cafe", osm_tags: { amenity: "cafe" } },
    { id: "way/202", name: "حديقة الأزهر", category: "park", osm_tags: { leisure: "park" } },
    { id: "way/303", name: "الحديقة الدائرية حي الصفوة", category: "park", osm_tags: { leisure: "park" } },
  ];

  const approved = await fetchGeminiApprovedPlaceIds(places, {
    apiKey: "test-gemini-key",
    fetchImpl: mockFetch,
  });

  assert.equal(GEMINI_MODEL, "gemini-2.5-flash");
  assert.equal(capturedUrl, GEMINI_ENDPOINT);
  assert.equal(capturedInit.method, "POST");
  assert.equal(capturedInit.headers["x-goog-api-key"], "test-gemini-key");

  const body = JSON.parse(capturedInit.body);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.deepEqual(approved, ["node/101", "way/202"]);
});

test("2. parseApprovedIdsFromGeminiText strips markdown fences and deduplicates", () => {
  const valid = new Set(["node/1", "way/2"]);
  const ids = parseApprovedIdsFromGeminiText('```json\n["node/1", "node/1", "way/999", "way/2"]\n```', valid);
  assert.deepEqual(ids, ["node/1", "way/2"]);
});

test("3. Residential roundabouts and grass medians are rejected deterministically", () => {
  assert.equal(
    isObviousResidentialRoundabout({
      id: "way/11",
      name: "دوار حي الصفوة",
      category: "park",
      osm_tags: { leisure: "park" },
    }),
    true,
  );
  assert.equal(
    isObviousResidentialRoundabout({
      id: "way/12",
      name: "صينية السادس",
      category: "park",
      osm_tags: { leisure: "garden" },
    }),
    true,
  );
  assert.equal(
    isObviousResidentialRoundabout({
      id: "way/13",
      name: "Green Circle",
      category: "park",
      osm_tags: { landuse: "grass" },
    }),
    true,
  );
  assert.equal(
    isObviousResidentialRoundabout({
      id: "way/14",
      name: "حديقة الأزهر",
      category: "park",
      osm_tags: { leisure: "park" },
    }),
    false,
  );
  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "way/15",
      name: "دوار النرجس",
      category: "park",
      lat: 30.01,
      lng: 31.45,
      osm_tags: { leisure: "park" },
      quality: { status: "verified", suitableForOuting: true, existenceConfidence: { level: "high" } },
    }),
    false,
  );
});

test("4. POST /api/places/filter-outing returns approvedIds and propagates missing-key errors", async () => {
  const mockGeminiFetch = async () =>
    new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: '["node/cafe-1"]' }] } }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  const appWithKey = createApp({
    geminiFilterOptions: { apiKey: "mock-key", fetchImpl: mockGeminiFetch },
  });

  const server = appWithKey.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/places/filter-outing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        places: [
          { id: "node/cafe-1", name: "كافيه النيل", category: "cafe", osm_tags: { amenity: "cafe" } },
          { id: "way/circle-2", name: "المساحة الخضراء عمارة 136", category: "park", osm_tags: { leisure: "park" } },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.model, "gemini-2.5-flash");
    assert.deepEqual(json.approvedIds, ["node/cafe-1"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Missing API key must return 503 rather than masking the error
  const appNoKey = createApp({
    geminiFilterOptions: { apiKey: "" },
  });
  const server2 = appNoKey.listen(0, "127.0.0.1");
  await new Promise((resolve) => server2.once("listening", resolve));
  const port2 = server2.address().port;

  try {
    const res2 = await fetch(`http://127.0.0.1:${port2}/api/places/filter-outing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        places: [{ id: "node/cafe-1", name: "كافيه النيل", category: "cafe" }],
      }),
    });
    assert.equal(res2.status, 503);
    const json2 = await res2.json();
    assert.equal(json2.ok, false);
  } finally {
    await new Promise((resolve) => server2.close(resolve));
  }
});

test("5. Mystery Challenge activateBatch filters out residential green areas via Gemini before picking 4 cards", async () => {
  const rejectedGreenId = "way/fake-residential-green-999";
  const goodCafeId = "node/good-cafe-101";

  const mockTransport = async (url) => {
    const s = String(url);
    if (s.includes("generativelanguage.googleapis.com")) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify([goodCafeId]) }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (s.includes("overpass")) {
      return new Response(
        JSON.stringify({
          elements: [
            {
              type: "way",
              id: 999,
              center: { lat: 30.0444, lon: 31.2357 },
              tags: {
                leisure: "park",
                name: "حديقة وسط العمارات",
                "addr:street": "شارع الصفوة",
              },
            },
            {
              type: "node",
              id: 101,
              lat: 30.045,
              lon: 31.236,
              tags: {
                amenity: "cafe",
                name: "كافيه الحرية",
                "addr:street": "شارع التحرير",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    const parsed = new URL(s);
    if (parsed.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: "user-gemini-test", email: "t@spotly.app" }), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/rpc/get_public_hidden_place_ids") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/places") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/passport_visits") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  let geminiCalled = false;
  const geminiFilter = createGeminiPlaceFilter({
    apiKey: "test-key",
    fetchImpl: async (url, init) => {
      geminiCalled = true;
      const body = JSON.parse(init.body);
      const userText = body.contents[0].parts[0].text;
      // Approve all places EXCEPT any fake residential green patch
      const jsonMatch = userText.match(/\[[\s\S]*\]/);
      const sent = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
      const approved = sent
        .filter((p) => !String(p.name).includes("العمارات") && p.id !== rejectedGreenId)
        .map((p) => p.id);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(approved) }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const service = createMysteryChallengeService({
    rootDir: ROOT,
    stateFilePath: null,
    enableLiveOverpass: false,
    fetchImpl: mockTransport,
    geminiPlaceFilter: geminiFilter,
  });

  const res = await service.activateBatch({
    accessToken: "mock-token",
    lat: 30.0444,
    lng: 31.2357,
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(geminiCalled, true);
  assert.equal(res.body.active_batch.challenges.length, 4);
});

test("6. Vercel serverless handler /api/places/filter-outing validates method & payload", async () => {
  const { default: vercelHandler } = await import("../api/places/filter-outing.js");
  let statusCode = 0;
  let body = null;
  const headers = {};

  const mockRes = {
    setHeader: (k, v) => {
      headers[k] = v;
    },
    status: (code) => {
      statusCode = code;
      return {
        json: (obj) => {
          body = obj;
        },
      };
    },
  };

  await vercelHandler({ method: "GET" }, mockRes);
  assert.equal(statusCode, 405);
  assert.equal(body.ok, false);

  await vercelHandler({ method: "POST", body: {} }, mockRes);
  assert.equal(statusCode, 400);
  assert.equal(body.ok, false);
});

test("7. js/challenges.js has zero bare 'overpass.' references outside buildClientVerifiedPool", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(path.join(ROOT, "js", "challenges.js"), "utf8");
  const afterPoolFn = src.split("function pickClientRandomPlaces")[1] || "";
  assert.equal(/\boverpass\s*\??\./.test(afterPoolFn), false);
});

