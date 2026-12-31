import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createGeminiPlaceFilter, isObviousResidentialRoundabout } from "./gemini-place-filter.js";
import { isBannedCompanyMarketOrCenter } from "./place-exclusions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const DEFAULT_SUPABASE_URL = "https://zjcoinnqrfpmlmdzwqep.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_RXXRu81y0h4dmvPPGMtC1g_5tx1CZaJ";

const CACHE_TTL_MS = 60 * 1000;
const BATCH_DURATION_MS = 24 * 60 * 60 * 1000;
const REPEAT_PROBABILITY = 0.01; // 1% probability for a previously seen place to reappear
const MAX_CITY_DISTANCE_KM = 30;
const OVERPASS_TIMEOUT_MS = 4500;
const OVERPASS_BATCH_AREAS = 5;

const EGYPT_BOUNDS = {
  minLat: 21.5,
  maxLat: 31.9,
  minLng: 24.5,
  maxLng: 37.2,
};

const SUPPORTED_CATEGORIES = new Set([
  "cafe",
  "cafe_complex",
  "restaurant",
  "park",
  "attraction",
  "entertainment",
  "cinema",
  "theater",
  "mall",
  "sports",
]);

const GENERIC_OR_UNSUITABLE_NAME_RE =
  /^(?:مطعم|كافيه|كافية|مقهى|مقهي|قهوة|قهوه|ملعب(?:\s*تدريب)?(?:\s*\d+)?|مركز\s*شباب|نادي\s*رياضي|حديقة|حديقه|سوق|مول|سينما|مسرح|حالة\s*\d*|test|unnamed|cafe|coffee|coffee\s*shop|restaurant|cafeteria|snack\s*bar|pool\s*bar|beach\s*bar|main\s*restaurant|lobby\s*bar|bakery|small\s*shop|small\s*cafe|local\s*market|open\s*market|shopping\s*center|shopping\s*centre|juice\s*bar|gym|health\s*club(?:\s*&\s*gym)?|olympic\s*swimming\s*pool|egyptian\s*cafe|italian\s*restaurant|chinese\s*restaurant|grill\s*restaurant|fast\s*food|kids\s*area|swimming\s*pool|bar|lounge)$/i;

const OFFSHORE_OR_HAZARD_RE =
  /(?:\bdive\s*(?:site|spot|cent(?:re|er)|club)\b|\bdivers\b|\bwreck\b|\breef\b|\bdugong\b|\bshaab\b|\babu\s*dabab\b|\bgotta\s*abu\s*ramada\b|\belphinstone\b|\bras\s*bob\b|موقع\s*الغوص)/i;

const HARD_EXCLUDED_REASONS_RE =
  /(صرف|محطة\s*محولات|مدفن|مقابر|مخر\s*سيل|سحارة|ماسورة|مزلقان|سفارة|قنصلية|\bembassy\b|\bconsulate\b|\bhospital\b|مستشفى|مستشفي|ديوان\s*محافظة|قسم\s*شرطة|مرور|محكمة|نيابة|إسمنت|خضروات|فواكه|لحوم|بيع\s*الحيوانات)/i;

const HOTEL_ONLY_NAME_RE = /^(?:hotel|resort|فندق|منتجع)\b|\b(?:hotel|resort)\s*$/i;

function readSupabaseDefaults(rootDir) {
  const envUrl = String(process.env.SUPABASE_URL || "").trim();
  const envKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  if (envUrl && envKey) {
    return { url: envUrl.replace(/\/+$/, ""), anonKey: envKey };
  }
  try {
    const cfgPath = path.join(rootDir, "js", "supabase-config.js");
    const src = fs.readFileSync(cfgPath, "utf8");
    const urlMatch = src.match(/url:\s*["']([^"']+)["']/);
    const keyMatch = src.match(/anonKey:\s*["']([^"']+)["']/);
    return {
      url: String(urlMatch?.[1] || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, ""),
      anonKey: String(keyMatch?.[1] || DEFAULT_SUPABASE_ANON_KEY).trim(),
    };
  } catch {
    return {
      url: DEFAULT_SUPABASE_URL,
      anonKey: DEFAULT_SUPABASE_ANON_KEY,
    };
  }
}

export function isWithinEgyptBounds(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= EGYPT_BOUNDS.minLat &&
    lat <= EGYPT_BOUNDS.maxLat &&
    lng >= EGYPT_BOUNDS.minLng &&
    lng <= EGYPT_BOUNDS.maxLng
  );
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return Infinity;
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function cryptoRandomFloat() {
  return crypto.randomInt(0, 1_000_000) / 1_000_000;
}

function createOverpassEngine(rootDir) {
  const verificationPath = path.join(rootDir, "data", "osm-verification.json");
  const reviewsPath = path.join(rootDir, "data", "place-reviews.json");
  const verificationIdx = fs.existsSync(verificationPath)
    ? JSON.parse(fs.readFileSync(verificationPath, "utf8"))
    : {};
  const reviewsData = fs.existsSync(reviewsPath)
    ? JSON.parse(fs.readFileSync(reviewsPath, "utf8"))
    : { reviews: {} };
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };

  const context = {
    window: {},
    document: { currentScript: { src: "https://spotly.local/js/overpass.js" } },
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
    fetch: async (url) => {
      const s = String(url);
      if (s.endsWith("osm-verification.json")) {
        return { ok: true, status: 200, json: async () => verificationIdx };
      }
      if (s.endsWith("place-reviews.json")) {
        return { ok: true, status: 200, json: async () => reviewsData };
      }
      throw new Error(`Unexpected fetch in verification engine: ${s}`);
    },
  };

  vm.runInNewContext(fs.readFileSync(path.join(rootDir, "js", "overpass.js"), "utf8"), context);
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, "js", "egypt-locations.js"), "utf8"), context);

  return {
    overpassApi: context.window.WTPOverpass,
    governorates: context.window.WTPEgyptLocations?.GOVERNORATES || [],
  };
}

export function resolveGovernorateAndArea(lat, lng, governorates, existingGovName = "", existingAreaName = "") {
  const cleanGov = String(existingGovName || "").trim();
  const cleanArea = String(existingAreaName || "").trim();

  let bestGov = null;
  let bestArea = null;
  let bestAreaDistKm = Infinity;

  for (const gov of governorates) {
    const areas = Array.isArray(gov.areas) ? gov.areas : [];
    for (const area of areas) {
      const d = haversineKm(lat, lng, Number(area.lat), Number(area.lng));
      if (d < bestAreaDistKm) {
        bestAreaDistKm = d;
        bestArea = area;
        bestGov = gov;
      }
    }
    if (!areas.length) {
      const d = haversineKm(lat, lng, Number(gov.lat), Number(gov.lng));
      if (d < bestAreaDistKm) {
        bestAreaDistKm = d;
        bestGov = gov;
      }
    }
  }

  // If point is inside a governorate's bbox and nearest area belongs to another gov border, prefer matching gov
  if (bestGov && Array.isArray(bestGov.bbox)) {
    const [s, w, n, e] = bestGov.bbox;
    if (!(lat >= s && lat <= n && lng >= w && lng <= e)) {
      const insideGov = governorates.find((g) => {
        if (!Array.isArray(g.bbox)) return false;
        const [gs, gw, gn, ge] = g.bbox;
        return lat >= gs && lat <= gn && lng >= gw && lng <= ge;
      });
      if (insideGov) {
        let localBest = null;
        let localDist = Infinity;
        for (const a of insideGov.areas || []) {
          const d = haversineKm(lat, lng, Number(a.lat), Number(a.lng));
          if (d < localDist) {
            localDist = d;
            localBest = a;
          }
        }
        if (localBest && localDist <= MAX_CITY_DISTANCE_KM) {
          bestGov = insideGov;
          bestArea = localBest;
          bestAreaDistKm = localDist;
        }
      }
    }
  }

  return {
    governorateName: cleanGov || bestGov?.name || "مصر",
    areaName: cleanArea || bestArea?.name || bestGov?.name || "وسط المدينة",
    nearestAreaDistKm: bestAreaDistKm,
  };
}

export function resolveGovernorateFromCoords(lat, lng, governorates) {
  if (!isWithinEgyptBounds(lat, lng) || !Array.isArray(governorates) || !governorates.length) {
    return null;
  }
  let bestGov = null;
  let bestDistKm = Infinity;

  for (const gov of governorates) {
    const areas = Array.isArray(gov.areas) ? gov.areas : [];
    for (const area of areas) {
      const d = haversineKm(lat, lng, Number(area.lat), Number(area.lng));
      if (d < bestDistKm) {
        bestDistKm = d;
        bestGov = gov;
      }
    }
    if (!areas.length) {
      const d = haversineKm(lat, lng, Number(gov.lat), Number(gov.lng));
      if (d < bestDistKm) {
        bestDistKm = d;
        bestGov = gov;
      }
    }
  }

  if (bestGov && Array.isArray(bestGov.bbox)) {
    const [s, w, n, e] = bestGov.bbox;
    if (!(lat >= s && lat <= n && lng >= w && lng <= e)) {
      const insideGov = governorates.find((g) => {
        if (!Array.isArray(g.bbox)) return false;
        const [gs, gw, gn, ge] = g.bbox;
        return lat >= gs && lat <= gn && lng >= gw && lng <= ge;
      });
      if (insideGov && bestDistKm > 12) {
        bestGov = insideGov;
      }
    }
  }

  return bestGov;
}

export function isStrictlyVerifiedChallengePlace(place, nearestAreaDistKm = 0) {
  if (!place || typeof place !== "object") return false;
  const id = String(place.id || "").trim();
  const name = String(place.name || place.name_ar || place.name_en || "").trim();
  const lat = Number(place.lat);
  const lng = Number(place.lng);
  const category = String(place.category || "").trim().toLowerCase();

  if (!id || id.toLowerCase().startsWith("custom:")) return false;
  if (!name || name.length < 3) return false;
  if (!SUPPORTED_CATEGORIES.has(category)) return false;
  if (!isWithinEgyptBounds(lat, lng)) return false;
  if (nearestAreaDistKm > MAX_CITY_DISTANCE_KM) return false;
  if (place.access_private === true || place.verification?.hardRejected === true) return false;

  const allNames = [place.name, place.name_ar, place.name_en].filter(Boolean).join(" ").trim();
  if (GENERIC_OR_UNSUITABLE_NAME_RE.test(name) || /^nice\s+view\s+towards\b/i.test(name)) return false;
  if (OFFSHORE_OR_HAZARD_RE.test(allNames)) return false;
  if (HARD_EXCLUDED_REASONS_RE.test(allNames)) return false;
  if (isObviousResidentialRoundabout(place)) return false;
  if (isBannedCompanyMarketOrCenter(place)) return false;

  const tags = place.osm_tags || {};
  if (
    tags.amenity === "dive_centre" ||
    ((tags.tourism === "hotel" || tags.tourism === "resort" || HOTEL_ONLY_NAME_RE.test(name)) && category !== "entertainment")
  ) {
    return false;
  }

  const isCuratedVerified =
    place.sourceType === "verified-curated" ||
    (String(place.source || "").toLowerCase().includes("curated") && place.coordinatesVerified === true);
  const isCommunityVerified = place.source === "community" && Boolean(place.id) && isWithinEgyptBounds(lat, lng);

  if (isCuratedVerified) {
    return place.coordinatesVerified === true;
  }
  if (isCommunityVerified) {
    return true;
  }

  // OpenStreetMap / Overpass places:
  // Accept strictly verified places OR Spotly's validated public outing places (limited_data with suitableForOuting=true,
  // medium/high existence confidence, zero conflicts, and no closed/restricted/unconfirmed access)
  const qualityStatus = place.quality?.status;
  if (qualityStatus !== "verified" && qualityStatus !== "limited_data") return false;
  if (place.quality?.suitableForOuting !== true) return false;
  if (place.quality?.existenceConfidence?.level === "low") return false;

  const visitStatus = place.quality?.visitability?.status;
  if (visitStatus === "closed" || visitStatus === "restricted") return false;

  if (qualityStatus !== "verified" && visitStatus === "unknown") {
    const hasConfirmingDetail = Boolean(
      place.address ||
      place.website ||
      place.phone ||
      place.opening_hours ||
      tags.check_date ||
      tags.historic ||
      tags.tourism === "museum" ||
      tags.tourism === "viewpoint",
    );
    if (!hasConfirmingDetail) return false;
  }

  return true;
}

export function selectRandomChallengePlaces(pool, seenSet, count = 4, randomFloat = cryptoRandomFloat) {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const targetCount = Math.min(count, pool.length);
  const unseen = [];
  const seen = [];

  for (const place of pool) {
    if (seenSet && seenSet.has(place.id)) {
      seen.push(place);
    } else {
      unseen.push(place);
    }
  }

  const picked = [];
  const pickedIds = new Set();

  for (let i = 0; i < targetCount; i++) {
    let sourceArr = null;
    const roll = randomFloat();

    if (unseen.length > 0 && (seen.length === 0 || roll >= REPEAT_PROBABILITY)) {
      sourceArr = unseen;
    } else if (seen.length > 0) {
      sourceArr = seen;
    } else if (unseen.length > 0) {
      sourceArr = unseen;
    }

    if (!sourceArr || sourceArr.length === 0) break;

    const idx = Math.floor(randomFloat() * sourceArr.length);
    const chosen = sourceArr.splice(Math.min(idx, sourceArr.length - 1), 1)[0];
    if (chosen && !pickedIds.has(chosen.id)) {
      pickedIds.add(chosen.id);
      picked.push(chosen);
    }
  }

  return picked;
}

function inferDifficulty(place) {
  const cat = String(place.category || "").toLowerCase();
  if (cat === "attraction" || cat === "sports" || cat === "park") {
    return place.verification?.reasons?.includes("wikidata") ? "medium" : "hard";
  }
  if (cat === "cafe" || cat === "restaurant") return "easy";
  return "medium";
}

function buildPlaceAddress(place, areaName, governorateName) {
  const explicit = String(place.address || place.fullAddress || "").trim();
  if (explicit) return explicit;
  const parts = [areaName, governorateName].filter(Boolean);
  return [...new Set(parts)].join("، ") || "مصر";
}

export function createMysteryChallengeService(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const defaults = readSupabaseDefaults(rootDir);
  const supabaseUrl = String(options.supabaseUrl || defaults.url).replace(/\/+$/, "");
  const supabaseAnonKey = String(options.supabaseAnonKey || defaults.anonKey);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const randomFloat = options.randomFloat || cryptoRandomFloat;
  const enableLiveOverpass = options.enableLiveOverpass !== false;
  const geminiPlaceFilter = options.geminiPlaceFilter || createGeminiPlaceFilter({ fetchImpl });
  const stateFilePath =
    options.stateFilePath === null
      ? null
      : options.stateFilePath || path.join(rootDir, "data", ".cache", "mystery-challenges-state.json");
  const overpassPoolFilePath =
    options.overpassPoolFilePath === null || options.stateFilePath === null
      ? null
      : options.overpassPoolFilePath || path.join(rootDir, "data", ".cache", "overpass-verified-pool.json");

  const { overpassApi, governorates } = createOverpassEngine(rootDir);

  let basePoolPromise = null;
  let hiddenCache = { at: 0, ids: new Set() };
  let communityCache = { at: 0, list: [] };
  const liveVerifiedPool = loadPersistedOverpassPool();

  // Persistent per-user state: { batchesByUser: { [userId]: batch }, seenByUser: { [userId]: string[] } }
  let persistedState = loadPersistedState();

  function loadPersistedOverpassPool() {
    const map = new Map();
    if (!overpassPoolFilePath) return map;
    try {
      if (fs.existsSync(overpassPoolFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(overpassPoolFilePath, "utf8"));
        const entries = Array.isArray(parsed?.places) ? parsed.places : [];
        for (const p of entries) {
          if (p?.id && isWithinEgyptBounds(Number(p.lat), Number(p.lng))) {
            map.set(String(p.id), p);
          }
        }
      }
    } catch {
      // Ignore corrupt cache file
    }
    return map;
  }

  function savePersistedOverpassPool() {
    if (!overpassPoolFilePath) return;
    try {
      fs.mkdirSync(path.dirname(overpassPoolFilePath), { recursive: true });
      fs.writeFileSync(
        overpassPoolFilePath,
        JSON.stringify({
          updatedAt: new Date().toISOString(),
          count: liveVerifiedPool.size,
          places: [...liveVerifiedPool.values()],
        }),
      );
    } catch {
      // Ignore ephemeral write failures
    }
  }

  function loadPersistedState() {
    if (!stateFilePath) return { batchesByUser: {}, seenByUser: {} };
    try {
      if (fs.existsSync(stateFilePath)) {
        const raw = JSON.parse(fs.readFileSync(stateFilePath, "utf8"));
        return {
          batchesByUser: raw?.batchesByUser && typeof raw.batchesByUser === "object" ? raw.batchesByUser : {},
          seenByUser: raw?.seenByUser && typeof raw.seenByUser === "object" ? raw.seenByUser : {},
        };
      }
    } catch {
      // Ignore corrupt cache file and start clean
    }
    return { batchesByUser: {}, seenByUser: {} };
  }

  function savePersistedState() {
    if (!stateFilePath) return;
    try {
      fs.mkdirSync(path.dirname(stateFilePath), { recursive: true });
      fs.writeFileSync(stateFilePath, JSON.stringify(persistedState));
    } catch {
      // Ignore ephemeral write failures
    }
  }

  async function supaFetch(apiPath, { method = "GET", token = "", body = undefined } = {}) {
    if (typeof fetchImpl !== "function") {
      return { ok: false, status: 500, data: null };
    }
    const headers = {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token || supabaseAnonKey}`,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const response = await fetchImpl(`${supabaseUrl}${apiPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { ok: response.ok, status: response.status, data: json };
  }

  async function authenticateUser(accessToken) {
    const token = String(accessToken || "").trim();
    if (!token) return null;
    const res = await supaFetch("/auth/v1/user", { method: "GET", token });
    if (!res.ok || !res.data?.id) return null;
    return res.data;
  }

  async function getHiddenPlaceIds() {
    if (Date.now() - hiddenCache.at < CACHE_TTL_MS) {
      return new Set(hiddenCache.ids);
    }
    try {
      const res = await supaFetch("/rest/v1/rpc/get_public_hidden_place_ids", {
        method: "POST",
        body: {},
      });
      if (res.ok && Array.isArray(res.data)) {
        const ids = new Set(res.data.map((r) => String(r?.place_id || "")).filter(Boolean));
        hiddenCache = { at: Date.now(), ids };
        return new Set(ids);
      }
    } catch {
      // Keep stale/empty cache on transient network issue
    }
    return new Set(hiddenCache.ids);
  }

  async function getCommunityVerifiedPlaces() {
    if (Date.now() - communityCache.at < CACHE_TTL_MS) {
      return communityCache.list;
    }
    try {
      const res = await supaFetch(
        "/rest/v1/places?select=id,name_ar,name_en,category,governorate_name,area_name,address,lat,lng&is_trashed=eq.false&order=created_at.desc&limit=500",
      );
      if (res.ok && Array.isArray(res.data)) {
        const mapped = [];
        for (const row of res.data) {
          const lat = Number(row.lat);
          const lng = Number(row.lng);
          const name = String(row.name_ar || row.name_en || "").trim();
          const id = String(row.id || "").trim();
          if (!id || !name || !isWithinEgyptBounds(lat, lng)) continue;
          const loc = resolveGovernorateAndArea(lat, lng, governorates, row.governorate_name, row.area_name);
          const candidate = {
            id,
            name,
            name_ar: row.name_ar || null,
            name_en: row.name_en || null,
            category: String(row.category || "").trim().toLowerCase(),
            lat,
            lng,
            address: buildPlaceAddress({ address: row.address }, loc.areaName, loc.governorateName),
            governorateName: loc.governorateName,
            areaName: loc.areaName,
            source: "community",
            verified: true,
          };
          if (isStrictlyVerifiedChallengePlace(candidate, loc.nearestAreaDistKm)) {
            mapped.push(candidate);
          }
        }
        communityCache = { at: Date.now(), list: mapped };
      }
    } catch {
      // Keep previous cache
    }
    return communityCache.list;
  }

  async function getUserPassportVisitedIds(userId, token) {
    if (!userId || !token) return [];
    try {
      const res = await supaFetch(
        `/rest/v1/passport_visits?select=place_id&user_id=eq.${encodeURIComponent(userId)}&limit=1000`,
        { token },
      );
      if (res.ok && Array.isArray(res.data)) {
        return res.data.map((r) => String(r?.place_id || "")).filter(Boolean);
      }
    } catch {
      // Optional enrichment
    }
    return [];
  }

  async function buildBaseVerifiedPool() {
    if (options.verifiedPool) {
      return options.verifiedPool;
    }

    const rawTiles = [];
    const seenIds = new Set();
    const tilesDir = path.join(rootDir, "data", "local", "tiles");

    if (fs.existsSync(tilesDir)) {
      for (const file of fs.readdirSync(tilesDir).sort()) {
        if (!file.endsWith(".json")) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(tilesDir, file), "utf8"));
          for (const p of parsed.places || []) {
            if (!p?.id || seenIds.has(p.id)) continue;
            seenIds.add(p.id);
            rawTiles.push(p);
          }
        } catch {
          // Ignore malformed tile
        }
      }
    }

    const evaluatedOsm = await overpassApi.applySourceVerification(rawTiles);
    const verifiedList = [];

    for (const p of evaluatedOsm) {
      const lat = Number(p.lat);
      const lng = Number(p.lng);
      const loc = resolveGovernorateAndArea(lat, lng, governorates, p.governorateName, p.district || p.city);
      if (!isStrictlyVerifiedChallengePlace(p, loc.nearestAreaDistKm)) continue;
      verifiedList.push({
        id: String(p.id),
        name: String(p.name || p.name_ar || p.name_en).trim(),
        category: String(p.category).toLowerCase(),
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        governorateName: loc.governorateName,
        areaName: loc.areaName,
        address: buildPlaceAddress(p, loc.areaName, loc.governorateName),
        difficulty: inferDifficulty(p),
        source: p.source || "OpenStreetMap",
        ...(p.osm_tags && Object.keys(p.osm_tags).length ? { osm_tags: p.osm_tags } : {}),
      });
    }

    // Add strictly verified curated places (coordinatesVerified === true)
    const curatedPath = path.join(rootDir, "data", "curated-places.json");
    if (fs.existsSync(curatedPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(curatedPath, "utf8"));
        const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.places) ? parsed.places : [];
        for (const c of items) {
          if (!c?.id || seenIds.has(c.id)) continue;
          const lat = Number(c.lat);
          const lng = Number(c.lng);
          if (!isWithinEgyptBounds(lat, lng) || c.coordinatesVerified !== true) continue;
          const loc = resolveGovernorateAndArea(lat, lng, governorates, c.governorateName, c.district || c.city);
          if (!isStrictlyVerifiedChallengePlace(c, loc.nearestAreaDistKm)) continue;
          seenIds.add(c.id);
          verifiedList.push({
            id: String(c.id),
            name: String(c.name || c.name_ar || c.name_en).trim(),
            category: String(c.category).toLowerCase(),
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            governorateName: loc.governorateName,
            areaName: loc.areaName,
            address: buildPlaceAddress(c, loc.areaName, loc.governorateName),
            difficulty: inferDifficulty(c),
            source: "Curated Directory",
          });
        }
      } catch {
        // Ignore malformed curated file
      }
    }

    return verifiedList;
  }

  async function getBaseVerifiedPool() {
    if (!basePoolPromise) {
      basePoolPromise = buildBaseVerifiedPool();
    }
    return basePoolPromise;
  }

  async function queryOverpassArea(pick, mirrorUrl, timeoutMs) {
    const query = overpassApi.buildOverpassQuery(pick.area.lat, pick.area.lng, 7500);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(mirrorUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Accept: "application/json",
          "User-Agent": "SpotlyEgypt/1.0 (+https://spotly.app)",
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const text = await res.text();
      if (!text.trim().startsWith("{")) return [];
      const json = JSON.parse(text);
      if (!Array.isArray(json?.elements) || /runtime error|timed out|too busy/i.test(json.remark || "")) {
        return [];
      }
      const processed = overpassApi.processElements(json.elements, { lat: pick.area.lat, lng: pick.area.lng });
      const evaluated = await overpassApi.applySourceVerification(processed.places || []);
      const verified = [];
      for (const p of evaluated) {
        const lat = Number(p.lat);
        const lng = Number(p.lng);
        const loc = resolveGovernorateAndArea(lat, lng, governorates, pick.gov.name, pick.area.name);
        if (!isStrictlyVerifiedChallengePlace(p, loc.nearestAreaDistKm)) continue;
        const entry = {
          id: String(p.id),
          name: String(p.name || p.name_ar || p.name_en).trim(),
          category: String(p.category).toLowerCase(),
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          governorateName: loc.governorateName,
          areaName: loc.areaName,
          address: buildPlaceAddress(p, loc.areaName, loc.governorateName),
          difficulty: inferDifficulty(p),
          source: "OpenStreetMap Live",
          ...(p.osm_tags && Object.keys(p.osm_tags).length ? { osm_tags: p.osm_tags } : {}),
        };
        verified.push(entry);
      }
      if (verified.length > 0 && geminiPlaceFilter?.isConfigured?.()) {
        try {
          const filtered = await geminiPlaceFilter.filterOutingPlaces(verified);
          return filtered.filteredPlaces;
        } catch {
          return verified;
        }
      }
      return verified;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchLiveVerifiedOverpassPlaces({ targetGov = null } = {}) {
    if (!enableLiveOverpass || typeof fetchImpl !== "function" || !governorates.length) {
      return [];
    }

    const govList = targetGov ? [targetGov] : governorates;
    const allAreas = [];
    for (const gov of govList) {
      for (const area of gov.areas || []) {
        allAreas.push({ gov, area });
      }
    }
    if (!allAreas.length) return [];

    // Pick up to 5 distinct random areas within the target governorate (or across Egypt)
    const picks = [];
    const usedKeys = new Set();
    const areaCount = Math.min(OVERPASS_BATCH_AREAS, allAreas.length);
    let attempts = 0;
    while (picks.length < areaCount && attempts < areaCount * 6) {
      attempts++;
      const candidate = allAreas[Math.floor(randomFloat() * allAreas.length)];
      const key = `${candidate.gov.name}:${candidate.area.name}`;
      if (!usedKeys.has(key)) {
        usedKeys.add(key);
        picks.push(candidate);
      }
    }

    const mirrors = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.openstreetmap.fr/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
    ];

    const results = await Promise.all(
      picks.map((pick, idx) => queryOverpassArea(pick, mirrors[idx % mirrors.length], OVERPASS_TIMEOUT_MS)),
    );

    const added = [];
    let dirty = false;
    for (const list of results) {
      for (const entry of list) {
        if (!liveVerifiedPool.has(entry.id)) {
          dirty = true;
        }
        liveVerifiedPool.set(entry.id, entry);
        added.push(entry);
      }
    }

    if (dirty) {
      savePersistedOverpassPool();
    }

    return added;
  }

  function formatBatchForClient(batch) {
    if (!batch) return null;
    const expiresMs = Date.parse(batch.expires_at);
    const remHours = Math.max(1, Math.ceil(Math.max(0, expiresMs - Date.now()) / (60 * 60 * 1000)));
    return {
      id: batch.id,
      status: batch.status,
      chosen_challenge_id: batch.chosen_challenge_id || null,
      completion_post_id: batch.completion_post_id || null,
      activated_at: batch.activated_at,
      expires_at: batch.expires_at,
      retry_after_hours: remHours,
      challenges: (batch.items || []).map((item) => {
        const isChosen = batch.chosen_challenge_id === item.id;
        const isLocked = Boolean(batch.chosen_challenge_id && batch.chosen_challenge_id !== item.id);
        const isCompleted = batch.status === "completed" && isChosen;
        return {
          id: item.id,
          category: item.category,
          area_name: item.area_name,
          governorate_name: item.governorate_name,
          difficulty: item.difficulty,
          xp_reward: 100,
          is_chosen: isChosen,
          is_locked: isLocked,
          is_completed: isCompleted,
          // Reveal coordinates ONLY after the user chooses this card
          revealed: isChosen
            ? {
                place_id: item.place_id,
                lat: item.lat,
                lng: item.lng,
              }
            : null,
        };
      }),
    };
  }

  function getActiveBatchForUser(userId) {
    const batch = persistedState.batchesByUser[userId];
    if (!batch) return null;
    if (Date.parse(batch.expires_at) <= Date.now()) {
      return null;
    }
    return batch;
  }

  async function getChallengeState({ accessToken } = {}) {
    const user = await authenticateUser(accessToken);
    if (!user) {
      return {
        status: 200,
        body: {
          authenticated: false,
          can_activate: true,
          retry_after_hours: 0,
          active_batch: null,
        },
      };
    }

    const active = getActiveBatchForUser(user.id);
    if (!active) {
      return {
        status: 200,
        body: {
          authenticated: true,
          can_activate: true,
          retry_after_hours: 0,
          active_batch: null,
        },
      };
    }

    const formatted = formatBatchForClient(active);
    return {
      status: 200,
      body: {
        authenticated: true,
        can_activate: false,
        retry_after_hours: formatted.retry_after_hours,
        active_batch: formatted,
      },
    };
  }

  async function activateBatch({ accessToken, lat = null, lng = null } = {}) {
    const user = await authenticateUser(accessToken);
    if (!user) {
      return {
        status: 401,
        body: {
          ok: false,
          code: "unauthenticated",
          message: "سجّل دخولك أولًا لتفعيل تحدي الأماكن الغامضة.",
        },
      };
    }

    const existing = getActiveBatchForUser(user.id);
    if (existing) {
      const formatted = formatBatchForClient(existing);
      return {
        status: 200,
        body: {
          ok: false,
          code: "cooldown",
          retry_after_hours: formatted.retry_after_hours,
          active_batch: formatted,
          message: `أعد المحاولة بعد ${formatted.retry_after_hours} ساعة.`,
        },
      };
    }

    const nLat = lat === null || lat === undefined || lat === "" ? NaN : Number(lat);
    const nLng = lng === null || lng === undefined || lng === "" ? NaN : Number(lng);
    const userGov = resolveGovernorateFromCoords(nLat, nLng, governorates);
    if (!userGov) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "location_required",
          message: "لازم تسمح بتحديد موقعك الجغرافي داخل مصر علشان نعرف محافظتك ونختار لك 4 خروجات فيها.",
        },
      };
    }

    const [basePool, hiddenIds, communityPlaces, passportIds] = await Promise.all([
      getBaseVerifiedPool(),
      getHiddenPlaceIds(),
      getCommunityVerifiedPlaces(),
      getUserPassportVisitedIds(user.id, accessToken),
      fetchLiveVerifiedOverpassPlaces({ targetGov: userGov }).catch(() => []),
    ]);

    const mergedById = new Map();
    for (const pl of [...liveVerifiedPool.values(), ...communityPlaces, ...basePool]) {
      if (!pl?.id || hiddenIds.has(pl.id) || mergedById.has(pl.id)) continue;
      if (String(pl.governorateName || "").trim() !== userGov.name) continue;
      mergedById.set(pl.id, pl);
    }

    const verifiedPool = [...mergedById.values()];
    if (verifiedPool.length === 0) {
      return {
        status: 503,
        body: {
          ok: false,
          message: `لا توجد أماكن موثقة متاحة حاليًا في محافظة ${userGov.name}، أعد المحاولة بعد قليل.`,
        },
      };
    }

    const seenArr = Array.isArray(persistedState.seenByUser[user.id]) ? persistedState.seenByUser[user.id] : [];
    const seenSet = new Set([...seenArr, ...passportIds]);

    let picked = [];
    if (geminiPlaceFilter?.isConfigured?.()) {
      const candidateBatch = selectRandomChallengePlaces(verifiedPool, seenSet, 24, randomFloat);
      const curatedOrCommunity = new Set(
        candidateBatch
          .filter((p) => String(p.id || "").startsWith("curated/") || p.source === "community")
          .map((p) => p.id),
      );
      const osmCandidates = candidateBatch.filter((p) => !curatedOrCommunity.has(p.id));
      try {
        const aiResult = osmCandidates.length
          ? await geminiPlaceFilter.filterOutingPlaces(osmCandidates)
          : { approvedIds: [] };
        const approvedOsmIds = new Set(aiResult.approvedIds || []);
        picked = candidateBatch
          .filter((p) => curatedOrCommunity.has(p.id) || approvedOsmIds.has(p.id))
          .slice(0, 4);

        if (picked.length < 4 && verifiedPool.length > candidateBatch.length) {
          const triedIds = new Set(candidateBatch.map((p) => p.id));
          const remainingPool = verifiedPool.filter((p) => !triedIds.has(p.id));
          const extraBatch = selectRandomChallengePlaces(remainingPool, seenSet, 24, randomFloat);
          const extraOsm = extraBatch.filter(
            (p) => !String(p.id || "").startsWith("curated/") && p.source !== "community",
          );
          const extraAi = extraOsm.length
            ? await geminiPlaceFilter.filterOutingPlaces(extraOsm)
            : { approvedIds: [] };
          const extraApproved = new Set(extraAi.approvedIds || []);
          for (const cand of extraBatch) {
            if (picked.length >= 4) break;
            const isCuratedOrComm = String(cand.id || "").startsWith("curated/") || cand.source === "community";
            if (isCuratedOrComm || extraApproved.has(cand.id)) {
              picked.push(cand);
            }
          }
        }
      } catch {
        // Fallback to deterministically verified candidates if Gemini API is temporarily unavailable
        picked = candidateBatch.slice(0, 4);
      }
      if (!picked.length) {
        picked = candidateBatch.slice(0, 4);
      }
    } else {
      picked = selectRandomChallengePlaces(verifiedPool, seenSet, 4, randomFloat);
    }

    if (!picked.length) {
      return {
        status: 503,
        body: { ok: false, message: "تعذر اختيار أماكن عشوائية موثقة حاليًا." },
      };
    }

    for (const p of picked) {
      seenSet.add(p.id);
    }
    persistedState.seenByUser[user.id] = [...seenSet];

    const nowMs = Date.now();
    const batch = {
      id: crypto.randomUUID(),
      user_id: user.id,
      governorate_name: userGov.name,
      status: "active",
      chosen_challenge_id: null,
      completion_post_id: null,
      activated_at: new Date(nowMs).toISOString(),
      expires_at: new Date(nowMs + BATCH_DURATION_MS).toISOString(),
      items: picked.map((p) => ({
        id: crypto.randomUUID(),
        place_id: p.id,
        place_name: p.name,
        category: p.category,
        area_name: p.areaName,
        governorate_name: p.governorateName,
        address: p.address,
        lat: p.lat,
        lng: p.lng,
        difficulty: p.difficulty,
        source: p.source,
      })),
    };

    persistedState.batchesByUser[user.id] = batch;
    savePersistedState();

    const formatted = formatBatchForClient(batch);
    return {
      status: 200,
      body: {
        ok: true,
        retry_after_hours: 24,
        governorate_name: userGov.name,
        verified_pool_size: verifiedPool.length,
        active_batch: formatted,
        message: `تم تحديد محافظتك (${userGov.name}) واختيار 4 أماكن موثقة عشوائيًا في نطاق المحافظة من بين ${verifiedPool.length.toLocaleString("en-US")} مكان!`,
      },
    };
  }

  async function chooseChallenge({ accessToken, batchId, challengeId } = {}) {
    const user = await authenticateUser(accessToken);
    if (!user) {
      return {
        status: 401,
        body: { ok: false, code: "unauthenticated", message: "سجّل دخولك أولًا." },
      };
    }

    const batch = getActiveBatchForUser(user.id);
    if (!batch || (batchId && batch.id !== String(batchId).trim())) {
      return {
        status: 404,
        body: { ok: false, message: "انتهت مدة هذه التشكيلة أو غير موجودة. فعّل تحديًا جديدًا." },
      };
    }

    const targetId = String(challengeId || "").trim();
    const targetItem = (batch.items || []).find((it) => it.id === targetId);
    if (!targetItem) {
      return {
        status: 400,
        body: { ok: false, message: "هذا المكان لا ينتمي للتشكيلة الحالية." },
      };
    }

    if (batch.chosen_challenge_id && batch.chosen_challenge_id !== targetId) {
      return {
        status: 409,
        body: { ok: false, message: "تم قفل باقي الأماكن بعد اختيارك الأول حتى انتهاء الـ 24 ساعة." },
      };
    }

    if (!batch.chosen_challenge_id) {
      batch.chosen_challenge_id = targetId;
      batch.status = "chosen";
      batch.chosen_at = new Date().toISOString();
      persistedState.batchesByUser[user.id] = batch;
      savePersistedState();
    }

    return {
      status: 200,
      body: {
        ok: true,
        active_batch: formatBatchForClient(batch),
        message: "تم كشف الإحداثيات وإغلاق باقي الأماكن! زُره وانشر صوره في بوست جديد لكسب +100 نقطة.",
      },
    };
  }

  function getVerifiedChosenChallenge({ userId, batchId, challengeId } = {}) {
    if (!userId || !challengeId) return null;
    const batch = persistedState.batchesByUser[userId];
    if (!batch) return null;
    if (batchId && batch.id !== String(batchId).trim()) return null;
    if (batch.chosen_challenge_id !== String(challengeId).trim()) return null;
    const item = (batch.items || []).find((it) => it.id === batch.chosen_challenge_id);
    if (!item) return null;
    return {
      batch,
      item,
      canonicalPlace: {
        id: item.place_id,
        name: item.place_name,
        address: item.address,
        lat: item.lat,
        lng: item.lng,
        category: item.category,
        subcategory: item.category,
        area: item.area_name,
        governorateName: item.governorate_name,
        source: item.source || "OpenStreetMap",
        verified: true,
      },
    };
  }

  function markBatchCompleted({ userId, batchId, postId } = {}) {
    if (!userId) return false;
    const batch = persistedState.batchesByUser[userId];
    if (!batch) return false;
    if (batchId && batch.id !== String(batchId).trim()) return false;
    batch.status = "completed";
    batch.completion_post_id = postId || batch.completion_post_id || null;
    batch.completed_at = new Date().toISOString();
    persistedState.batchesByUser[userId] = batch;
    savePersistedState();
    return true;
  }

  return {
    getChallengeState,
    activateBatch,
    chooseChallenge,
    getVerifiedChosenChallenge,
    markBatchCompleted,
    getBaseVerifiedPool,
  };
}
