import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.js";
import { createPostPlaceService } from "../lib/post-place-service.js";
import {
  buildPlaceCardUrl,
  findDuplicatePlace,
  loadRichPlacesCatalog,
  normalizePhoneList,
  normalizeWebsiteKey,
} from "../lib/place-duplicate.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createMockSupabaseTransport({ hiddenPlaceIds = [], communityPlaces = [] } = {}) {
  return async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/rest/v1/rpc/get_public_hidden_place_ids") {
      return new Response(JSON.stringify(hiddenPlaceIds.map((id) => ({ place_id: id }))), { status: 200 });
    }
    if (parsed.pathname === "/rest/v1/places") {
      return new Response(JSON.stringify(communityPlaces.filter((pl) => !pl.is_trashed)), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };
}

test("normalizePhoneList & normalizeWebsiteKey handle Egyptian phones and website variants", () => {
  assert.deepEqual(normalizePhoneList("+20 11 54302669"), ["01154302669"]);
  assert.deepEqual(normalizePhoneList("00201066780006"), ["01066780006"]);
  assert.deepEqual(normalizePhoneList("٠١١١٩٤٦٩٤٦٥"), ["01119469465"]);

  const webA = normalizeWebsiteKey("https://www.eatmrwok.com/");
  const webB = normalizeWebsiteKey("http://eatmrwok.com");
  assert.equal(webA?.fullKey, webB?.fullKey);
  assert.equal(normalizeWebsiteKey("https://instagram.com/"), null);
});

test("findDuplicatePlace detects curated places including area-scoped entries without coordinates", () => {
  const catalog = loadRichPlacesCatalog(ROOT);
  assert.ok(catalog.length > 5000, "Rich catalog should load tiles + curated places");

  // 1. Curated Water Park with Arabic name + coordinates
  const waterParkMatch = findDuplicatePlace(
    {
      nameAr: "ووتر بارك",
      nameEn: "Water Park",
      category: "cafe_complex",
      governorateId: "giza",
      governorateName: "الجيزة",
      areaId: "6-october",
      areaName: "6 أكتوبر",
      address: "طريق وصلة دهشور، الحي المتميز",
      lat: 30.0001,
      lng: 30.9886,
      phone: "01000000001",
    },
    catalog,
  );
  assert.equal(waterParkMatch.isDuplicate, true);
  assert.equal(waterParkMatch.match.id, "curated/water-park-6-october");
  assert.equal(waterParkMatch.match.placeUrl, "pages/place.html?id=curated%2Fwater-park-6-october");

  // 2. Area-scoped curated Mr. Wok (lat: null) matched by name/phone/website + region
  const mrWokMatch = findDuplicatePlace(
    {
      nameAr: "مطعم مستر ووك",
      nameEn: "Mr Wok",
      category: "restaurant",
      governorateId: "giza",
      governorateName: "الجيزة",
      areaId: "6-october",
      areaName: "مدينة 6 أكتوبر",
      address: "داخل ووتر بارك وصلة دهشور",
      lat: 29.9999,
      lng: 30.9885,
      phone: "+20 10 66780006",
      website: "https://www.eatmrwok.com/",
    },
    catalog,
  );
  assert.equal(mrWokMatch.isDuplicate, true);
  assert.equal(mrWokMatch.match.id, "curated/mr-wok-water-park");
  assert.equal(mrWokMatch.match.placeUrl, "pages/place.html?id=curated%2Fmr-wok-water-park");
});

test("findDuplicatePlace avoids false positives for distinct venues in the same area/mall", () => {
  const catalog = loadRichPlacesCatalog(ROOT);
  const brandNewCafe = findDuplicatePlace(
    {
      nameAr: "كافيه النيل السري الجديد",
      nameEn: "Secret Nile Roastery",
      category: "cafe",
      governorateId: "giza",
      governorateName: "الجيزة",
      areaId: "6-october",
      areaName: "مدينة 6 أكتوبر",
      address: "بوابة ٣، محور المركزي، الحي المتميز",
      lat: 30.00002,
      lng: 30.98856,
      phone: "01299887766",
      website: "https://secretnile.example.com",
    },
    catalog,
  );
  assert.equal(brandNewCafe.isDuplicate, false);
  assert.equal(brandNewCafe.match, null);
});

test("POST /api/places/check-duplicate verifies Supabase community places, phone match, directory tiles, and trashed exclusion", async () => {
  const richCatalog = [
    {
      id: "node/99887766",
      name: "كافيه سيجما",
      name_ar: "كافيه سيجما",
      name_en: "Sigma Cafe",
      category: "cafe",
      address: "شارع التحرير، الدقي",
      lat: 30.0385,
      lng: 31.2115,
      phone: "01022334455",
      website: "https://sigmacafe.eg",
      source: "OpenStreetMap",
    },
  ];

  const service = createPostPlaceService({
    rootDir: ROOT,
    richCatalog,
    fetchImpl: createMockSupabaseTransport({
      hiddenPlaceIds: ["spotly/hidden-one"],
      communityPlaces: [
        {
          id: "spotly/zamalek-gem",
          name_ar: "لاونج الزمالك",
          name_en: "Zamalek Lounge",
          category: "cafe",
          governorate_id: "cairo",
          governorate_name: "القاهرة",
          area_id: "zamalek",
          area_name: "الزمالك",
          address: "26 شارع البرازيل، الزمالك",
          phone: "+20 11 44556677",
          website: "https://instagram.com/zamalek.lounge",
          lat: 30.0612,
          lng: 31.2197,
          is_trashed: false,
        },
        {
          id: "spotly/hidden-one",
          name_ar: "مكان محذوف",
          name_en: "Deleted Place",
          category: "park",
          governorate_id: "cairo",
          governorate_name: "القاهرة",
          area_id: "maadi",
          area_name: "المعادي",
          address: "شارع 9 المعادي",
          phone: "01555554444",
          lat: 29.96,
          lng: 31.25,
          is_trashed: false,
        },
      ],
    }),
  });

  const app = createApp({ postPlaceService: service });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Duplicate community place caught via phone/website/name
    const res1 = await fetch(`${baseUrl}/api/places/check-duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nameAr: "مكان تاني بالاسم",
        nameEn: "Other Title",
        category: "cafe",
        governorateId: "cairo",
        governorateName: "القاهرة",
        areaId: "zamalek",
        areaName: "الزمالك",
        address: "شارع البرازيل",
        lat: 30.0613,
        lng: 31.2198,
        phone: "01144556677",
      }),
    });
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.isDuplicate, true);
    assert.equal(data1.match.id, "spotly/zamalek-gem");
    assert.equal(data1.match.placeUrl, "pages/place.html?id=spotly%2Fzamalek-gem");

    // 2. Duplicate OSM tile place gets &source=directory in placeUrl
    const res2 = await fetch(`${baseUrl}/api/places/check-duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nameAr: "كافية سيجما",
        category: "cafe",
        governorateId: "giza",
        governorateName: "الجيزة",
        areaId: "dokki",
        areaName: "الدقي",
        address: "شارع التحرير",
        lat: 30.03855,
        lng: 31.21152,
        phone: "01022334455",
      }),
    });
    const data2 = await res2.json();
    assert.equal(data2.isDuplicate, true);
    assert.equal(data2.match.id, "node/99887766");
    assert.equal(data2.match.placeUrl, "pages/place.html?id=node%2F99887766&source=directory");

    // 3. Hidden/trashed place must not trigger duplicate block
    const res3 = await fetch(`${baseUrl}/api/places/check-duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nameAr: "مكان محذوف",
        category: "park",
        governorateId: "cairo",
        governorateName: "القاهرة",
        areaId: "maadi",
        areaName: "المعادي",
        address: "شارع 9 المعادي",
        lat: 29.96,
        lng: 31.25,
        phone: "01555554444",
      }),
    });
    const data3 = await res3.json();
    assert.equal(data3.isDuplicate, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("buildPlaceCardUrl produces working pages/place.html links for all sources", () => {
  assert.equal(buildPlaceCardUrl({ id: "curated/water-park-6-october" }), "pages/place.html?id=curated%2Fwater-park-6-october");
  assert.equal(buildPlaceCardUrl({ id: "spotly/abc-123" }), "pages/place.html?id=spotly%2Fabc-123");
  assert.equal(buildPlaceCardUrl({ id: "node/123456" }), "pages/place.html?id=node%2F123456&source=directory");
});

test("add.js verifies duplicates before upload/submit and renders required Arabic message + place card button", () => {
  const addSrc = readFileSync(path.join(ROOT, "js", "add.js"), "utf8");
  const clientSrc = readFileSync(path.join(ROOT, "js", "supabase-client.js"), "utf8");

  assert.match(clientSrc, /\/api\/places\/check-duplicate/);
  assert.match(addSrc, /supa\.checkDuplicatePlace\(placeInput\)/);
  assert.ok(
    addSrc.indexOf("supa.checkDuplicatePlace(placeInput)") < addSrc.indexOf("supa.uploadSubmissionPhotos"),
    "Duplicate verification must happen before uploading photos or submitting place request",
  );
  assert.match(addSrc, /المكان متضاف اصلا قبل كدة يا صديقي/);
  assert.match(addSrc, /duplicate-place-card-link/);
  assert.match(addSrc, /pages\/place\.html\?id=/);
  assert.match(addSrc, /أعد ملء بيانات مكان جديد/);
});
