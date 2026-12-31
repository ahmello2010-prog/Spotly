import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { isBannedCompanyMarketOrCenter } from "../lib/place-exclusions.js";
import { searchPlaces, isBannedSearchPlace } from "../js/search-matching.js";
import { isStrictlyVerifiedChallengePlace } from "../lib/mystery-challenge-service.js";
import { createGeminiPlaceFilter } from "../lib/gemini-place-filter.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createOverpassSandbox() {
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const ctx = {
    window: {},
    document: { currentScript: { src: "https://test.local/js/overpass.js" } },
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
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ version: 2, reviews: {} }),
    }),
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js", "overpass.js"), "utf8"), ctx);
  return ctx.window.WTPOverpass;
}

test("1. Bans all شركة and derivatives regardless of category while preserving genuine Coffeeshop Company cafes", () => {
  const bannedCompanies = [
    { id: "node/8283116417", name: "الشركة الاسلامية للمعدات الكهربائية", category: "mall", subcategory: "متجر كبير / مول" },
    { id: "node/11993695169", name: "الشركه المصريه لخيوط المكرميه", category: "mall", subcategory: "متجر كبير / مول" },
    { id: "node/11395989609", name: "المنتزة السياحي لشركة مصر الجديدة للاسكان والتعمير", category: "restaurant", subcategory: "مطعم" },
    { id: "way/563255587", name: "شركة بيع المصنوعات المصرية", category: "mall", subcategory: "مول" },
    { id: "node/4566862289", name: "شركه رفتراك مصر للتبريد", category: "attraction", subcategory: "معلم سياحي" },
    { id: "node/9001", name: "الشركات المتحدة للتوريدات", category: "mall" },
  ];

  for (const place of bannedCompanies) {
    assert.equal(isBannedCompanyMarketOrCenter(place), true, `Expected banned: ${place.name}`);
    assert.equal(isBannedSearchPlace(place), true, `Expected banned in search: ${place.name}`);
    assert.equal(
      isStrictlyVerifiedChallengePlace({
        ...place,
        lat: 30.05,
        lng: 31.23,
        quality: { status: "verified", suitableForOuting: true, visitability: { status: "public" } },
      }),
      false,
      `Expected rejected in challenges: ${place.name}`,
    );
  }

  const genuineCafeChain = {
    id: "node/6275083742",
    name: "Coffeeshop Company",
    category: "cafe",
    subcategory: "كافيه",
    lat: 30.05,
    lng: 31.23,
  };
  assert.equal(isBannedCompanyMarketOrCenter(genuineCafeChain), false);
  assert.equal(isBannedSearchPlace(genuineCafeChain), false);
});

test("2. Bans all markets (أسواق / marketplace) and non-mall commercial centers while keeping genuine malls", () => {
  const bannedMarketsAndCenters = [
    { id: "m1", name: "سوق الخضار", category: "mall", osm_tags: { amenity: "marketplace" } },
    { id: "m2", name: "Local market", category: "mall", subcategory: "سوق / مركز تجاري" },
    { id: "m3", name: "Mini Souk", category: "mall", osm_tags: { amenity: "marketplace" } },
    { id: "m4", name: "Cleopatra Bazar", category: "mall", osm_tags: { shop: "mall" } },
    { id: "c1", name: "مركز البستان التجاري", category: "mall", osm_tags: { shop: "mall" } },
    { id: "c2", name: "المركز التجاري الثقافي", category: "mall", osm_tags: { shop: "mall" } },
    { id: "c3", name: "Shopping Center ROYAL BRAYKA", category: "mall", osm_tags: { shop: "mall" } },
    { id: "c4", name: "سنتر التعمير", category: "mall", osm_tags: { shop: "mall" } },
    { id: "c5", name: "تاجر جملة", category: "mall", osm_tags: { shop: "department_store" } },
  ];

  for (const place of bannedMarketsAndCenters) {
    assert.equal(isBannedCompanyMarketOrCenter(place), true, `Expected banned: ${place.name}`);
    assert.equal(isBannedSearchPlace(place), true, `Expected banned in search: ${place.name}`);
  }

  const allowedMalls = [
    { id: "mall1", name: "مول العرب", category: "mall", subcategory: "مول", osm_tags: { shop: "mall" } },
    { id: "mall2", name: "Senzo Mall", category: "mall", subcategory: "مول", osm_tags: { shop: "mall" } },
    { id: "mall3", name: "سيتي سنتر ألماظة", category: "mall", subcategory: "مول", osm_tags: { shop: "mall" } },
    { id: "mall4", name: "كايرو فستيفال سيتى مول", category: "mall", subcategory: "مول", osm_tags: { shop: "mall" } },
  ];

  for (const mall of allowedMalls) {
    assert.equal(isBannedCompanyMarketOrCenter(mall), false, `Expected allowed mall: ${mall.name}`);
    assert.equal(isBannedSearchPlace(mall), false, `Expected allowed mall in search: ${mall.name}`);
  }
});

test("3. Search query 'شركة' and 'سوق' return zero companies, markets, or malls; 'مول' returns genuine malls only", () => {
  const dataset = [
    { id: "1", name: "الشركة الاسلامية للمعدات الكهربائية", category: "mall", subcategory: "متجر كبير / مول" },
    { id: "2", name: "المنتزة السياحي لشركة مصر الجديدة للاسكان والتعمير", category: "restaurant", subcategory: "مطعم" },
    { id: "3", name: "سوق رابعة العدوية", category: "mall", subcategory: "سوق / مركز تجاري" },
    { id: "4", name: "مركز البستان التجاري", category: "mall", subcategory: "مول" },
    { id: "5", name: "مول العرب", category: "mall", subcategory: "مول" },
    { id: "6", name: "Senzo Mall", category: "mall", subcategory: "مول" },
  ];

  assert.deepEqual(searchPlaces(dataset, "شركة"), []);
  assert.deepEqual(searchPlaces(dataset, "شركه"), []);
  assert.deepEqual(searchPlaces(dataset, "سوق"), []);
  assert.deepEqual(searchPlaces(dataset, "مركز تجاري"), []);

  const mallHits = searchPlaces(dataset, "مول");
  assert.deepEqual(
    mallHits.map((p) => p.id).sort(),
    ["5", "6"],
  );
});

test("4. Overpass classifyElement, evaluatePlaceQuality, and Gemini filter enforce mall-only and anti-company/market rules", async () => {
  const overpass = createOverpassSandbox();
  assert.equal(overpass.CATEGORY_META.mall.label, "مولات");

  // Query excludes marketplace and department_store
  const q = overpass.buildOverpassQuery(30.05, 31.23, 5000);
  assert.equal(q.includes("marketplace"), false);
  assert.equal(q.includes("department_store"), false);

  // Overpass element classification rejects marketplace, department_store, commercial center, and company names
  assert.equal(
    overpass.normalizeElement({
      type: "node",
      id: 1001,
      lat: 30.05,
      lon: 31.23,
      tags: { name: "سوق الخضار", amenity: "marketplace" },
    }),
    null,
  );
  assert.equal(
    overpass.normalizeElement({
      type: "node",
      id: 1002,
      lat: 30.05,
      lon: 31.23,
      tags: { name: "شركة بيع المصنوعات المصرية", shop: "mall" },
    }),
    null,
  );
  assert.equal(
    overpass.normalizeElement({
      type: "way",
      id: 1003,
      lat: 30.05,
      lon: 31.23,
      tags: { name: "سنتر المنصور", building: "commercial" },
    }),
    null,
  );

  const realMall = overpass.normalizeElement({
    type: "way",
    id: 1004,
    lat: 30.05,
    lon: 31.23,
    tags: { name: "The Fount Mall", building: "retail" },
  });
  assert.equal(realMall?.category, "mall");
  assert.equal(realMall?.subcategory, "مول");

  // Existing cached/local records evaluated through evaluatePlaceQuality get excluded
  const [evCompany] = await overpass.applySourceVerification([
    {
      id: "node/8283116417",
      name: "الشركة الاسلامية للمعدات الكهربائية",
      category: "mall",
      subcategory: "متجر كبير / مول",
      lat: 30.05,
      lng: 31.23,
      osm_tags: { shop: "department_store" },
    },
  ]);
  assert.equal(evCompany.quality.status, "excluded");
  assert.equal(evCompany.quality.suitableForOuting, false);

  // Gemini pre-filter rejects companies/markets/centers deterministically before calling API
  let sentNames = [];
  const geminiFilter = createGeminiPlaceFilter({
    apiKey: "test-key",
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      const userText = body.contents[0].parts[0].text;
      const arr = JSON.parse(userText.match(/\[[\s\S]*\]/)[0]);
      sentNames = arr.map((x) => x.name);
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(arr.map((x) => x.id)) }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const filtered = await geminiFilter.filterOutingPlaces([
    { id: "c1", name: "شركة رفتراك مصر للتبريد", category: "attraction" },
    { id: "m1", name: "سوق رابعة العدوية", category: "mall" },
    { id: "mall1", name: "مول العرب", category: "mall", osm_tags: { shop: "mall" } },
  ]);
  assert.deepEqual(sentNames, ["مول العرب"]);
  assert.deepEqual(filtered.approvedIds, ["mall1"]);
});

test("5. Rebuilt data/search-index.json contains zero companies, markets, or commercial centers", () => {
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "search-index.json"), "utf8"));
  assert.ok(Array.isArray(index.places) && index.places.length > 5000);
  assert.deepEqual(searchPlaces(index.places, "شركة"), []);
  const soukResults = searchPlaces(index.places, "سوق");
  assert.equal(
    soukResults.some((p) => p.category === "mall" || isBannedCompanyMarketOrCenter(p)),
    false,
    "Searching 'سوق' must never return malls, markets, or banned items",
  );
  assert.deepEqual(searchPlaces(index.places, "مركز تجاري"), []);
  const bannedLeftovers = index.places.filter((p) => isBannedCompanyMarketOrCenter(p));
  assert.deepEqual(bannedLeftovers, []);
});
