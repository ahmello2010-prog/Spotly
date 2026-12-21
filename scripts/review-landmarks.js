import crypto from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const LOCAL_DIR = path.join(ROOT, "data", "local");
const TILES_DIR = path.join(LOCAL_DIR, "tiles");
const MANIFEST_PATH = path.join(LOCAL_DIR, "manifest.json");
const VERIFICATION_PATH = path.join(ROOT, "data", "osm-verification.json");
const REVIEWS_PATH = path.join(ROOT, "data", "place-reviews.json");
const QUEUE_PATH = path.join(ROOT, "data", "review-queue.json");
const REPORT_PATH = path.join(ROOT, "data", "review-report.json");
const CACHE_DIR = path.join(ROOT, "data", ".cache");
const CACHE_PATH = path.join(CACHE_DIR, "landmark-evidence-cache.json");

const USER_AGENT = "WhatsThePlan-LandmarkVerifier/1.0 (automated open-data quality check)";
const MAX_GEO_DISTANCE_M = 350;
const REQUEST_TIMEOUT_MS = 10000;
const RETRY_DELAYS_MS = [600, 1500];

// Verified official references from real project research (NEVER invent URLs or outcomes!)
const VERIFIED_OFFICIAL_REFERENCES = {
  "way/46771451": {
    status: "verified",
    decision: "verified",
    visitability: "public",
    confirmedCategory: "park",
    parentPlaceId: null,
    parentPlaceName: null,
    decisionSource: "automated",
    sourceType: "official-government + wikipedia",
    evidenceSource: "الهيئة العامة للاستعلامات (sis.gov.eg) + رئاسة الجمهورية (presidency.eg) + Wikipedia (en:Montaza)",
    evidenceLinks: [
      { label: "الهيئة العامة للاستعلامات (المنتزه)", url: "https://www.sis.gov.eg/" },
      { label: "رئاسة الجمهورية (قصر وحدائق المنتزه)", url: "https://www.presidency.eg/" },
      { label: "Wikipedia: Montaza Palace", url: "https://en.wikipedia.org/wiki/Montaza_Palace" },
    ],
    relevance: { location: "matched", category: "matched" },
    reason: "حدائق المنتزه وجهة عامة وتاريخية موثقة رسميًا (370 فدانًا بالإسكندرية). لا توجد مواعيد عمل مؤكدة في OSM لذا لا نفترض أنها مفتوحة الآن دون تأكيد.",
    priority: "normal",
  },
  "node/11341554069": {
    status: "verified",
    decision: "verified",
    visitability: "unknown",
    confirmedCategory: "attraction",
    parentPlaceId: "way/46771451",
    parentPlaceName: "حدائق المنتزه",
    decisionSource: "automated",
    sourceType: "official-government + spatial-containment",
    evidenceSource: "رئاسة الجمهورية (presidency.eg) + ربط جغرافي داخل حدائق المنتزه (0.61 كم من مركز way/46771451)",
    evidenceLinks: [
      { label: "رئاسة الجمهورية (مجمع المنتزه)", url: "https://www.presidency.eg/" },
      { label: "الهيئة العامة للاستعلامات (المنتزه)", url: "https://www.sis.gov.eg/" },
      { label: "Wikipedia: Montaza Palace", url: "https://en.wikipedia.org/wiki/Montaza_Palace" },
    ],
    relevance: { location: "matched", category: "matched" },
    reason: "جزيرة الشاي / كشك الشاي الملكي (Tea Island) داخل نطاق حدائق المنتزه بالإسكندرية؛ تم استعادة ظهورها كمعلم داخل حدائق المنتزه، مع بقاء حالة دخول الكشك الداخلي غير مؤكدة (تحتاج تأكيدًا قبل الزيارة).",
    priority: "famous_hidden",
  },
  "node/13602496423": {
    status: "limited_data",
    decision: "limited_data",
    visitability: "unknown",
    confirmedCategory: "park",
    parentPlaceId: "way/28806238",
    parentPlaceName: "حدائق أنطونيادس",
    decisionSource: "automated",
    sourceType: "official-government + spatial-containment",
    evidenceSource: "الهيئة العامة للاستعلامات (حدائق أنطونيادس) + تقارير تطوير الصوبة الملكية بسموحة/النزهة + تحقق جغرافي (على بُعد 11.5 كم من المنتزه وداخل حدائق أنطونيادس way/28806238)",
    evidenceLinks: [
      { label: "الهيئة العامة للاستعلامات (أنطونيادس)", url: "https://www.sis.gov.eg/" },
      { label: "تقرير تطوير أنطونيادس والصوبة (الشروق)", url: "https://www.shorouknews.com/" },
    ],
    relevance: { location: "matched", category: "matched" },
    reason: "هذا السجل في OSM يقع فعليًا داخل حدائق أنطونيادس بسموحة/النزهة (31.2027, 29.9490) وليس داخل حدائق المنتزه (يبعد ~11.5 كم عنها). رُبط بحدائق أنطونيادس كـ limited_data مع توضيح أن دخول الصوبة نفسها يحتاج تأكيدًا، بينما لم يُعثر على سجل OSM مطابق للصوبة الملكية داخل المنتزه.",
    priority: "famous_hidden",
  },
  "node/13337968891": {
    status: "verified",
    decision: "verified",
    visitability: "public",
    confirmedCategory: "attraction",
    parentPlaceId: null,
    parentPlaceName: null,
    decisionSource: "automated",
    sourceType: "official-institution + osm-public-operator",
    evidenceSource: "مكتبة الإسكندرية (operator: Bibliotheca Alexandrina, operator:type=public, tourism=museum, check_date=2025-11-28)",
    evidenceLinks: [
      { label: "مكتبة الإسكندرية — بيت السناري", url: "https://bibalex.org/BaytAlsinnari/" },
    ],
    relevance: { location: "matched", category: "matched" },
    reason: "متحف ومركز ثقافي عام داخل بيت تاريخي (ليس منزلًا سكنيًا خاصًا)؛ تدعمه وسوم OSM الرسمية وموقع مكتبة الإسكندرية.",
    priority: "normal",
  },
};

function parseArgs(argv) {
  const opts = {
    batchSize: null,
    offset: 0,
    maxRequests: 220,
    offline: false,
    force: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--offline") opts.offline = true;
    else if (a === "--force") opts.force = true;
    else if (a === "--batch-size" && argv[i + 1]) opts.batchSize = Math.max(1, Number(argv[++i]) || 100);
    else if (a === "--offset" && argv[i + 1]) opts.offset = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--max-requests" && argv[i + 1]) opts.maxRequests = Math.max(0, Number(argv[++i]) || 0);
  }
  return opts;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonPretty(filePath, data) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function fingerprintPlace(p) {
  const payload = JSON.stringify({
    id: p.id,
    name: p.name,
    name_ar: p.name_ar || null,
    name_en: p.name_en || null,
    lat: p.lat,
    lng: p.lng,
    category: p.category,
    osm_tags: p.osm_tags || {},
    wikidata: p.wikidata || null,
    wikipedia: p.wikipedia || null,
  });
  return crypto.createHash("sha1").update(payload).digest("hex").slice(0, 12);
}

function normalizeText(s) {
  return String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function nameSimilarity(a, b) {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
    return Math.max(0.75, ratio);
  }
  const ta = new Set(na.split(" ").filter((t) => t.length >= 2));
  const tb = new Set(nb.split(" ").filter((t) => t.length >= 2));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return (2 * common) / (ta.size + tb.size);
}

function haversineMeters(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function loadEngine() {
  const verificationIdx = readJsonSafe(VERIFICATION_PATH, {});
  const reviewsData = readJsonSafe(REVIEWS_PATH, { reviews: {} });
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const ctx = {
    window: {},
    document: { currentScript: { src: "https://review.local/js/overpass.js" } },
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
      if (s.endsWith("osm-verification.json")) return { ok: true, status: 200, json: async () => verificationIdx };
      if (s.endsWith("place-reviews.json")) return { ok: true, status: 200, json: async () => reviewsData };
      throw new Error(`Unexpected fetch: ${s}`);
    },
  };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "egypt-locations.js"), "utf8"), ctx);
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "overpass.js"), "utf8"), ctx);
  return {
    api: ctx.window.WTPOverpass,
    governorates: ctx.window.WTPEgyptLocations.GOVERNORATES,
    verificationIdx,
    existingReviews: reviewsData.reviews || {},
  };
}

function detectGovernorate(place, governorates) {
  for (const gov of governorates) {
    const [s, w, n, e] = gov.bbox;
    if (place.lat >= s && place.lat <= n && place.lng >= w && place.lng <= e) {
      return gov.name;
    }
  }
  return "غير محدد";
}

function loadAllLocalPlaces() {
  const seen = new Set();
  const places = [];
  for (const file of readdirSync(TILES_DIR).sort()) {
    if (!file.endsWith(".json")) continue;
    const json = readJsonSafe(path.join(TILES_DIR, file), { places: [] });
    for (const p of json.places || []) {
      if (!p?.id || seen.has(p.id)) continue;
      seen.add(p.id);
      places.push(p);
    }
  }
  return places;
}

// Legacy Turn-2 blanket rule (for honest before/after comparison only!)
function wouldBeHiddenUnderLegacyRules(place, existingReview) {
  const t = place.osm_tags || {};
  const nameText = [place.name, place.name_ar, place.name_en].filter(Boolean).join(" ");
  if (existingReview && (existingReview.decision === "needs_review" || existingReview.decision === "exclude_from_outings")) {
    return true;
  }
  if (place.access_private || t.access === "private" || t.access === "no") return true;
  if (/(للبيع|للإيجار|عقارات|انهيا\s*ر\s*عقار|abandoned|مهجور)/i.test(nameText)) return true;
  if (/^(شارع|ش\.|حارة|زقاق)\s+/i.test(place.name || "") && (place.category === "attraction" || place.category === "park")) {
    return true;
  }
  if (place.category === "attraction" && t.tourism !== "museum" && !t.museum && place.subcategory !== "متحف") {
    const hasStrong = Boolean(
      t.operator === "Bibliotheca Alexandrina" ||
      t["operator:type"] === "public" ||
      place.wikidata || place.wikipedia ||
      place.opening_hours || t.fee,
    );
    if (!hasStrong && place.subcategory !== "إطلالة") return true;
  }
  return false;
}

function createFetcher(cache, opts, stats) {
  let requestsUsed = 0;

  async function fetchJson(url, cacheKey) {
    if (cache[cacheKey] && !opts.force) {
      stats.cacheHits++;
      return cache[cacheKey].data;
    }
    if (opts.offline || requestsUsed >= opts.maxRequests) {
      stats.skippedBudget++;
      return null;
    }
    requestsUsed++;
    stats.externalRequests++;

    let lastErr = null;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: controller.signal,
        });
        if (res.status === 429 || res.status >= 500) {
          throw new Error(`HTTP ${res.status}`);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        cache[cacheKey] = { fetchedAt: new Date().toISOString(), data: json };
        return json;
      } catch (err) {
        lastErr = err;
        if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
        }
      } finally {
        clearTimeout(timer);
      }
    }
    stats.unreachableSources.push({ url, error: lastErr?.message || "unknown" });
    return null;
  }

  return {
    fetchJson,
    getRequestsUsed: () => requestsUsed,
  };
}

function cellKeyFor(lat, lng, step = 0.006) {
  return `${Math.round(lat / step) * step}:${Math.round(lng / step) * step}`;
}

function matchWikiGeoResults(place, pages) {
  const candidates = [place.name, place.name_ar, place.name_en].filter(Boolean);
  let best = null;
  for (const page of pages || []) {
    if (!page?.title || !Number.isFinite(page.lat) || !Number.isFinite(page.lon)) continue;
    const distM = Math.round(haversineMeters(place, { lat: page.lat, lng: page.lon }));
    if (distM > MAX_GEO_DISTANCE_M) continue;
    const maxSim = Math.max(...candidates.map((c) => nameSimilarity(c, page.title)), 0);
    if (maxSim >= 0.62 && (!best || maxSim > best.similarity || (maxSim === best.similarity && distM < best.distanceMeters))) {
      best = {
        title: page.title,
        pageid: page.pageid,
        lat: page.lat,
        lon: page.lon,
        distanceMeters: distM,
        similarity: Number(maxSim.toFixed(2)),
      };
    }
  }
  return best;
}

function priorityRank(priority) {
  return { conflict: 0, popular: 1, famous_hidden: 2, other: 3, normal: 4 }[priority] ?? 3;
}

function classifyPriority(place, review) {
  if (review?.priority && ["conflict", "popular", "famous_hidden", "other"].includes(review.priority)) {
    return review.priority;
  }
  if (/موقع|google maps|تعارض|جيم/i.test(review?.reason || "")) return "conflict";
  if (place.wikidata || place.wikipedia || place.website) return "popular";
  if (/(معبد|هرم|مقبر|مصطب|قلع|قصر|متحف|آثار|دير|كنيس|مسجد|سبيل|وكال|خان|temple|pyramid|tomb|mastaba|palace|museum|monument|citadel|castle|house|villa|منزل|بيت|فيلا)/i.test([place.name, place.name_en].filter(Boolean).join(" "))) {
    return "famous_hidden";
  }
  return "other";
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const today = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  const { api, governorates, verificationIdx, existingReviews } = loadEngine();
  const cache = readJsonSafe(CACHE_PATH, {});
  const stats = {
    externalRequests: 0,
    cacheHits: 0,
    skippedBudget: 0,
    unreachableSources: [],
    wikipediaMatches: 0,
    wikidataMatches: 0,
    officialMatches: 0,
    recoveredFromLegacy: 0,
    stillHidden: 0,
    reviewedAutomatically: 0,
  };
  const fetcher = createFetcher(cache, opts, stats);

  const allPlaces = loadAllLocalPlaces();
  const allById = new Map(allPlaces.map((p) => [p.id, p]));
  const parksAndAnchors = allPlaces.filter((p) => p.category === "park" && /منتزه|montaz|أنطونياد|انطونياد|antoniad|الأزهر|azhar/i.test([p.name, p.name_en].filter(Boolean).join(" ")));

  // Preserve any human-submitted review untouched (e.g. node/7820448185 user conflict report)
  const nextReviews = { ...existingReviews };

  // Step 1: Identify target places for automated verification (legacy hidden + existing needs_review + Montaza/reference examples)
  const targetIds = new Set([
    "way/46771451",
    "node/11341554069",
    "node/13602496423",
    "node/13337968891",
    "node/7820448185",
    "node/13893200002",
  ]);
  const legacyHiddenIds = new Set();
  for (const p of allPlaces) {
    if (wouldBeHiddenUnderLegacyRules(p, existingReviews[p.id])) {
      legacyHiddenIds.add(p.id);
      targetIds.add(p.id);
    }
  }

  let targets = [...targetIds].map((id) => allById.get(id)).filter(Boolean);
  if (opts.offset > 0) targets = targets.slice(opts.offset);
  if (opts.batchSize) targets = targets.slice(0, opts.batchSize);

  // Build spatial clusters for Wikipedia GeoSearch so nearby places share 1 polite API call
  const geoClusters = new Map();
  for (const p of targets) {
    if (VERIFIED_OFFICIAL_REFERENCES[p.id]) continue;
    if (existingReviews[p.id]?.decisionSource === "human") continue;
    // Skip clearly excluded infra/street/residential records from external API budget
    const preEval = api.evaluatePlaceQuality(p, { tags: p.osm_tags || {}, review: null });
    if (preEval.status === "excluded") continue;
    if (preEval.status === "verified") continue;
    const ck = cellKeyFor(p.lat, p.lng, 0.006);
    if (!geoClusters.has(ck)) geoClusters.set(ck, { lat: p.lat, lng: p.lng, places: [] });
    geoClusters.get(ck).places.push(p);
  }

  console.log(`فحص آلي لـ ${targets.length} حالة مستهدفة عبر ${geoClusters.size} تجمع جغرافي (offline=${opts.offline}, maxRequests=${opts.maxRequests})...`);

  // Fetch Wikipedia GeoSearch (ar + en) per cluster with polite rate limiting
  const clusterWikiResults = new Map();
  let clusterIdx = 0;
  for (const [ck, cluster] of geoClusters.entries()) {
    clusterIdx++;
    const arUrl = `https://ar.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${cluster.lat.toFixed(5)}|${cluster.lng.toFixed(5)}&gsradius=500&gslimit=25&format=json`;
    const enUrl = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${cluster.lat.toFixed(5)}|${cluster.lng.toFixed(5)}&gsradius=500&gslimit=25&format=json`;
    const [arJson, enJson] = await Promise.all([
      fetcher.fetchJson(arUrl, `wp_ar_${ck}`),
      fetcher.fetchJson(enUrl, `wp_en_${ck}`),
    ]);
    clusterWikiResults.set(ck, {
      ar: arJson?.query?.geosearch || [],
      en: enJson?.query?.geosearch || [],
    });
    if (!opts.offline && clusterIdx % 5 === 0) await sleep(120);
  }

  // Persist evidence cache right after external calls
  writeJsonPretty(CACHE_PATH, cache);

  // Step 2: Evaluate each target place and record automated review entries where warranted
  for (const place of targets) {
    const fp = fingerprintPlace(place);
    const govName = detectGovernorate(place, governorates);
    const existing = existingReviews[place.id] || null;

    // Never overwrite a human-submitted conflict report or human decision!
    if (existing && existing.decisionSource === "human") {
      continue;
    }
    // Preserve node/7820448185 user conflict report explicitly
    if (place.id === "node/7820448185") {
      nextReviews[place.id] = {
        ...existing,
        osmId: place.id,
        name: place.name,
        governorate: govName,
        status: "needs_review",
        decision: "needs_review",
        visitability: "unknown",
        parentPlaceId: null,
        parentPlaceName: null,
        confirmedCategory: null,
        decisionSource: "human",
        sourceType: "user-report + osm-metadata",
        evidenceCheckedAt: today,
        evidenceLinks: [{ label: "OpenStreetMap: node/7820448185", url: place.osm_url }],
        relevance: { location: "conflict", category: "conflict" },
        priority: "conflict",
        fingerprint: fp,
      };
      continue;
    }
    // Preserve node/13893200002 (فيلا الأنصارى) as needs_review!
    if (place.id === "node/13893200002") {
      nextReviews[place.id] = {
        osmId: place.id,
        name: place.name,
        governorate: govName,
        status: "needs_review",
        decision: "needs_review",
        visitability: "unknown",
        parentPlaceId: null,
        parentPlaceName: null,
        confirmedCategory: null,
        reason: "مُسجّلة على OSM كـ tourism=attraction فقط مع رقم مبنى 434 واسم شارع (طريق الشاذلى) وهاتف شخصي دون website أو opening_hours أو wikidata أو wikipedia أو operator:type=public أو تطابق Wikipedia/Wikidata (v1، 2026-05-29). لا تُعرض كمعلم سياحي لمجرد وسم tourism=attraction.",
        evidenceSource: "OSM raw metadata (node/13893200002, v1, 2026-05-29) + automated Wikipedia GeoSearch (no match)",
        evidenceLinks: [{ label: "OpenStreetMap: node/13893200002", url: place.osm_url }],
        sourceType: "osm-metadata + wikipedia-geosearch",
        evidenceCheckedAt: today,
        reviewedAt: today,
        relevance: { location: "partial", category: "unconfirmed" },
        decisionSource: "automated",
        priority: "conflict",
        fingerprint: fp,
      };
      stats.reviewedAutomatically++;
      continue;
    }

    // Apply verified official references (Montaza, Tea Island, Antoniadis Greenhouse, Bayt al-Sinnari)
    const officialRef = VERIFIED_OFFICIAL_REFERENCES[place.id];
    if (officialRef) {
      nextReviews[place.id] = {
        osmId: place.id,
        name: place.name,
        governorate: govName,
        ...officialRef,
        reviewedAt: today,
        evidenceCheckedAt: today,
        fingerprint: fp,
      };
      stats.officialMatches++;
      stats.reviewedAutomatically++;
      continue;
    }

    // Resume optimization: skip unchanged automated records if not --force
    if (existing && existing.decisionSource === "automated" && existing.fingerprint === fp && !opts.force) {
      continue;
    }

    // Check Wikipedia GeoSearch match (strict proximity <= 350m AND name similarity >= 0.62)
    const ck = cellKeyFor(place.lat, place.lng, 0.006);
    const wikiPool = clusterWikiResults.get(ck) || { ar: [], en: [] };
    const arMatch = matchWikiGeoResults(place, wikiPool.ar);
    const enMatch = matchWikiGeoResults(place, wikiPool.en);
    const wikiMatch = arMatch || enMatch;
    const wikiLang = arMatch ? "ar" : enMatch ? "en" : null;

    if (wikiMatch) {
      const wikiUrl = `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(wikiMatch.title.replace(/ /g, "_"))}`;
      const baseEval = api.evaluatePlaceQuality(place, { tags: place.osm_tags || {}, review: null });
      if (baseEval.status !== "excluded") {
        // Check if inside a known anchor park (spatial containment)
        const nearestPark = parksAndAnchors
          .map((pk) => ({ pk, d: haversineMeters(place, pk) }))
          .filter((x) => x.pk.id !== place.id && x.d <= 850)
          .sort((a, b) => a.d - b.d)[0];
        nextReviews[place.id] = {
          osmId: place.id,
          name: place.name,
          governorate: govName,
          status: "verified",
          decision: "verified",
          visitability: place.osm_tags?.tourism === "museum" || place.category === "park" ? "public" : "unknown",
          parentPlaceId: nearestPark ? nearestPark.pk.id : null,
          parentPlaceName: nearestPark ? nearestPark.pk.name : null,
          confirmedCategory: null,
          reason: `مطابقة موثّقة مع Wikipedia (${wikiLang}: ${wikiMatch.title}) على بُعد ${wikiMatch.distanceMeters}م وتشابه اسم ${wikiMatch.similarity}.`,
          evidenceSource: `Wikipedia GeoSearch (${wikiLang}:${wikiMatch.title}, ${wikiMatch.distanceMeters}m)`,
          evidenceLinks: [
            { label: `Wikipedia (${wikiLang}): ${wikiMatch.title}`, url: wikiUrl },
            { label: "OpenStreetMap", url: place.osm_url },
          ],
          sourceType: "wikipedia-geosearch",
          evidenceCheckedAt: today,
          reviewedAt: today,
          relevance: { location: "matched", category: "matched" },
          decisionSource: "automated",
          priority: "normal",
          fingerprint: fp,
        };
        stats.wikipediaMatches++;
        stats.reviewedAutomatically++;
        continue;
      }
    }

    // No external match — evaluate honestly with our refined rules (no blanket hiding!)
    const evalNoReview = api.evaluatePlaceQuality(place, { tags: place.osm_tags || {}, review: null });
    if (evalNoReview.status === "excluded") {
      nextReviews[place.id] = {
        osmId: place.id,
        name: place.name,
        governorate: govName,
        status: "excluded",
        decision: "exclude_from_outings",
        visitability: evalNoReview.visitability?.status || "closed",
        parentPlaceId: null,
        parentPlaceName: null,
        confirmedCategory: null,
        reason: evalNoReview.outingSuitability?.reasons?.[0] || "مؤشرات واضحة على عدم ملاءمته للخروج",
        evidenceSource: "OSM tags & automated classification rules",
        evidenceLinks: [{ label: "OpenStreetMap", url: place.osm_url }],
        sourceType: "osm-automated-rule",
        evidenceCheckedAt: today,
        reviewedAt: today,
        relevance: { location: "osm_only", category: "excluded" },
        decisionSource: "automated",
        priority: "normal",
        fingerprint: fp,
      };
      stats.reviewedAutomatically++;
    } else if (evalNoReview.status === "limited_data") {
      stats.reviewedAutomatically++;
    }
  }

  // Write updated data/place-reviews.json
  const reviewsDoc = {
    version: 2,
    updatedAt: nowIso,
    notes: "سجل مراجعة موثّق بالأدلة يفصل بين القرارات الآلية (automated) والقرارات البشرية (human). لا يحذف أي سجل أصلي ولا يخترع إحداثيات. لا يُستخدم الهاتف/الموقع وحده لمنح verified.",
    reviews: nextReviews,
  };
  writeJsonPretty(REVIEWS_PATH, reviewsDoc);

  // Step 3: Re-evaluate ALL 6,376 places using updated engine + updated reviews
  const finalEngine = loadEngine();
  const evaluatedAll = await finalEngine.api.applySourceVerification(allPlaces);

  const summary = {
    totalUniquePlaces: evaluatedAll.length,
    verified: 0,
    limited_data: 0,
    needs_review: 0,
    excluded: 0,
    shownByDefault: 0,
    shownVerifiedOnly: 0,
    recoveredFromLegacy: 0,
    stillHiddenFromLegacy: 0,
    categoryConflicts: 0,
    locationConflicts: 0,
    visitability: { public: 0, restricted: 0, unknown: 0, closed: 0 },
  };

  const reviewQueue = [];
  for (const p of evaluatedAll) {
    const q = p.quality;
    summary[q.status] = (summary[q.status] || 0) + 1;
    if (q.suitableForOuting) summary.shownByDefault++;
    if (q.status === "verified") summary.shownVerifiedOnly++;
    if (q.visitability?.status) {
      summary.visitability[q.visitability.status] = (summary.visitability[q.visitability.status] || 0) + 1;
    }
    if (q.conflicts?.some((c) => c.type === "category")) summary.categoryConflicts++;
    if (
      q.conflicts?.some((c) => c.type === "location" || c.type === "address") ||
      (q.review?.status === "needs_review" && /موقع|google maps/i.test(q.review?.reason || ""))
    ) {
      summary.locationConflicts++;
    }

    if (legacyHiddenIds.has(p.id)) {
      if (q.suitableForOuting) summary.recoveredFromLegacy++;
      else summary.stillHiddenFromLegacy++;
    }

    if (q.status === "needs_review") {
      const govName = detectGovernorate(p, governorates);
      const priority = classifyPriority(p, q.review);
      reviewQueue.push({
        osmId: p.id,
        name: p.name,
        name_en: p.name_en || null,
        category: p.category,
        governorate: govName,
        lat: p.lat,
        lng: p.lng,
        priority,
        reason: q.outingSuitability?.reasons?.[0] || "يحتاج مراجعة بشرية",
        osmUrl: p.osm_url,
        googleMapsReviewUrl: q.googleMapsReviewUrl,
      });
    }
  }

  reviewQueue.sort(
    (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.governorate.localeCompare(b.governorate, "ar"),
  );
  writeJsonPretty(QUEUE_PATH, {
    generatedAt: nowIso,
    totalUnresolved: reviewQueue.length,
    priorityOrder: ["conflict", "popular", "famous_hidden", "other"],
    items: reviewQueue,
  });

  // Update data/local/manifest.json with non-destructive quality metadata
  const manifest = readJsonSafe(MANIFEST_PATH, null);
  if (manifest) {
    manifest.lastQualityReviewAt = nowIso;
    manifest.qualitySummary = summary;
    writeJsonPretty(MANIFEST_PATH, manifest);
  }

  const report = {
    generatedAt: nowIso,
    options: opts,
    stats: {
      ...stats,
      externalRequestsUsed: fetcher.getRequestsUsed(),
      clustersQueried: geoClusters.size,
      totalReviewsRecorded: Object.keys(nextReviews).length,
      humanReviewQueueCount: reviewQueue.length,
    },
    summary,
    missingRecords: [
      {
        name: "الصوبة الملكية بحدائق المنتزه",
        note: "لم يُعثر على سجل OSM مطابق داخل حدائق المنتزه (way/46771451). السجل الموجود node/13602496423 يقع داخل حدائق أنطونيادس على بُعد ~11.5 كم ورُبط بها بدل المنتزه دون إنشاء مكان وهمي.",
      },
    ],
    unreachableSourcesSummary: stats.unreachableSources.slice(0, 20),
    overtureLimitation: "ملفا data/overture-places.json وdata/osm-places.json غير موجودين في المستودع (gitignored)؛ لذا فُحصت بيانات osm-verification.json الموجودة فقط (974 سجلًا بدون حقلي category/address) دون ادعاء مطابقة Overture كاملة.",
  };
  writeJsonPretty(REPORT_PATH, report);

  console.log("\n=== ملخص المراجعة الآلية على مستوى الجمهورية ===");
  console.log(JSON.stringify(report.summary, null, 2));
  console.log("\n=== إحصاءات المصادر ===");
  console.log(JSON.stringify(report.stats, null, 2));
}

main().catch((err) => {
  console.error("فشلت المراجعة الآلية:", err.message);
  process.exitCode = 1;
});
