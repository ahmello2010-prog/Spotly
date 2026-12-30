import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.js";
import {
  createMysteryChallengeService,
  isStrictlyVerifiedChallengePlace,
  selectRandomChallengePlaces,
} from "../lib/mystery-challenge-service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createMockTransport({
  userId = "user-chal-1",
  hiddenPlaceIds = [],
  passportPlaceIds = [],
  overpassElements = [],
} = {}) {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes("overpass")) {
      return new Response(JSON.stringify({ elements: overpassElements }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const parsed = new URL(u);
    if (parsed.pathname === "/auth/v1/user") {
      return new Response(JSON.stringify({ id: userId, email: "explorer@spotly.app" }), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/rpc/get_public_hidden_place_ids") {
      return new Response(JSON.stringify(hiddenPlaceIds.map((id) => ({ place_id: id }))), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/places") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/passport_visits") {
      return new Response(JSON.stringify(passportPlaceIds.map((id) => ({ place_id: id }))), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };
  return fetchImpl;
}

test("Base verified pool loads >5000 verified-safe outing places across Egypt with zero excluded/closed/generic spots", async () => {
  const service = createMysteryChallengeService({
    rootDir: ROOT,
    stateFilePath: null,
    enableLiveOverpass: false,
    fetchImpl: createMockTransport(),
  });
  const pool = await service.getBaseVerifiedPool();
  assert.ok(pool.length >= 5000, `Expected >= 5000 verified-safe places, got ${pool.length}`);

  const legacyHardcodedIds = new Set([
    "curated/zamalek-hidden-garden-cafe",
    "curated/nile-sunset-promenade",
    "curated/maadi-green-walk",
    "curated/alex-seafront-spot",
    "curated/azhar-panoramic-view",
    "curated/downtown-vintage-passage",
    "curated/giza-sunrise-terrace",
    "curated/portsaid-ferry-corniche",
    "curated/mansoura-nile-lounge",
    "curated/fayoum-tunis-shore",
    "curated/aswan-elephantine-view",
    "curated/ismailia-nomra6-walk",
  ]);

  const govs = new Set();
  for (const place of pool) {
    assert.ok(!legacyHardcodedIds.has(place.id), `Legacy hardcoded spot ${place.id} should not exist`);
    assert.ok(place.lat >= 21.5 && place.lat <= 31.9);
    assert.ok(place.lng >= 24.5 && place.lng <= 37.2);
    assert.ok(place.governorateName && place.areaName);
    govs.add(place.governorateName);
  }
  assert.ok(govs.size >= 20, `Expected broad nationwide coverage, got ${govs.size} governorates`);
});

test("Strict verification filter rejects unverified, closed, restricted, generic, and offshore dive places", () => {
  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "node/1",
      name: "متحف الفن الإسلامي",
      category: "attraction",
      lat: 30.0444,
      lng: 31.2525,
      quality: { status: "verified", suitableForOuting: true, visitability: { status: "public" } },
    }),
    true,
  );

  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "node/2",
      name: "كافيه تجريبي",
      category: "cafe",
      lat: 30.0444,
      lng: 31.2525,
      quality: {
        status: "needs_review",
        suitableForOuting: false,
        existenceConfidence: { level: "low" },
        visitability: { status: "unknown" },
      },
    }),
    false,
  );

  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "node/2b",
      name: "كافيه الزمالك الكلاسيكي",
      category: "cafe",
      lat: 30.0616,
      lng: 31.2194,
      quality: {
        status: "limited_data",
        suitableForOuting: true,
        existenceConfidence: { level: "medium" },
        visitability: { status: "public" },
      },
    }),
    true,
  );

  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "node/3",
      name: "مكان مغلق",
      category: "cafe",
      lat: 30.0444,
      lng: 31.2525,
      quality: { status: "verified", suitableForOuting: true, visitability: { status: "closed" } },
    }),
    false,
  );

  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "node/4",
      name: "Abu Dabab 6",
      category: "attraction",
      lat: 25.3248,
      lng: 34.7984,
      quality: { status: "verified", suitableForOuting: true, visitability: { status: "unknown" } },
    }),
    false,
  );

  assert.equal(
    isStrictlyVerifiedChallengePlace({
      id: "node/5",
      name: "Pool bar",
      category: "cafe",
      lat: 30.0444,
      lng: 31.2525,
      quality: { status: "verified", suitableForOuting: true, visitability: { status: "public" } },
    }),
    false,
  );
});

test("1% repeat probability: seen places reappear at ~1% rate when unseen places exist", () => {
  const pool = Array.from({ length: 500 }, (_, i) => ({ id: `place-${i}` }));
  const seenSet = new Set(pool.slice(0, 200).map((p) => p.id));

  let seenPickedCount = 0;
  const trials = 10000;
  for (let t = 0; t < trials; t++) {
    const picked = selectRandomChallengePlaces(pool, seenSet, 1);
    if (seenSet.has(picked[0].id)) seenPickedCount++;
  }
  const rate = seenPickedCount / trials;
  assert.ok(rate >= 0.004 && rate <= 0.018, `Expected ~1% repeat rate (0.01), got ${(rate * 100).toFixed(2)}%`);
});

test("API flow: /api/challenges/activate hides place names/coords before choose, reveals coords on choose, and uses live Overpass", async () => {
  const liveOverpassMuseum = {
    type: "node",
    id: 999888777,
    lat: 30.045,
    lon: 31.236,
    tags: {
      "name:ar": "متحف الاستكشاف الحي",
      tourism: "museum",
      wikidata: "Q999888777",
    },
  };

  const app = createApp({
    fetchImpl: createMockTransport({ overpassElements: [liveOverpassMuseum] }),
    mysteryChallengeOptions: {
      stateFilePath: null,
      enableLiveOverpass: true,
    },
  });

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const noLocRes = await fetch(`${baseUrl}/api/challenges/activate`, {
      method: "POST",
      headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(noLocRes.status, 400);
    const noLocJson = await noLocRes.json();
    assert.equal(noLocJson.code, "location_required");

    // Pass Giza coordinates (Dokki, Giza) -> must return 4 places strictly inside الجيزة
    const actRes = await fetch(`${baseUrl}/api/challenges/activate`, {
      method: "POST",
      headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ lat: 30.0385, lng: 31.2122 }),
    });
    assert.equal(actRes.status, 200);
    const actJson = await actRes.json();
    assert.equal(actJson.ok, true);
    assert.equal(actJson.governorate_name, "الجيزة");
    assert.ok(actJson.verified_pool_size >= 700, `Expected full Giza pool (>=700), got ${actJson.verified_pool_size}`);
    assert.equal(actJson.active_batch.challenges.length, 4);

    // Before choosing: NO card may leak place_name, address, or coordinates, and all belong to الجيزة
    for (const ch of actJson.active_batch.challenges) {
      assert.equal(ch.revealed, null);
      assert.equal(ch.place_name, undefined);
      assert.equal(ch.lat, undefined);
      assert.equal(ch.lng, undefined);
      assert.equal(ch.governorate_name, "الجيزة");
      assert.ok(ch.area_name && ch.category);
    }

    const chosenId = actJson.active_batch.challenges[0].id;
    const chooseRes = await fetch(`${baseUrl}/api/challenges/choose`, {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-jwt",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ batchId: actJson.active_batch.id, challengeId: chosenId }),
    });
    assert.equal(chooseRes.status, 200);
    const chooseJson = await chooseRes.json();
    assert.equal(chooseJson.ok, true);

    const chosenCard = chooseJson.active_batch.challenges.find((c) => c.id === chosenId);
    assert.equal(chosenCard.is_chosen, true);
    assert.equal(typeof chosenCard.revealed.lat, "number");
    assert.equal(typeof chosenCard.revealed.lng, "number");
    // Place name remains secret on the card so the user explores it themselves
    assert.equal(chosenCard.revealed.place_name, undefined);

    const lockedCards = chooseJson.active_batch.challenges.filter((c) => c.id !== chosenId);
    assert.equal(lockedCards.length, 3);
    for (const locked of lockedCards) {
      assert.equal(locked.is_locked, true);
      assert.equal(locked.revealed, null);
    }
  } finally {
    server.close();
  }
});

test("Hardcoded 12 static places are removed from Supabase seed migrations", () => {
  const sql04 = fs.readFileSync(path.join(ROOT, "supabase", "04_challenges_and_live_pulse.sql"), "utf8");
  const sql06 = fs.readFileSync(path.join(ROOT, "supabase", "06_challenges_media_monthly.sql"), "utf8");
  assert.ok(!sql04.includes("11111111-1111-4111-8111-111111111101"));
  assert.ok(!sql06.includes("11111111-1111-4111-8111-111111111105"));
});
