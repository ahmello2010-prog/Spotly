const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";
const OVERPASS_API_URL = "https://overpass-api.de/api/interpreter";

const EGYPT_BOUNDS = {
  minLat: 21.5,
  maxLat: 31.9,
  minLng: 24.5,
  maxLng: 37.2,
};
const MAX_QUERY_LENGTH = 240;

const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

const STOPWORDS = new Set([
  "شارع",
  "ش",
  "طريق",
  "محور",
  "ميدان",
  "م",
  "كورنيش",
  "بجوار",
  "بجانب",
  "امام",
  "خلف",
  "ورا",
  "وراء",
  "قرب",
  "بالقرب",
  "من",
  "ناصيه",
  "ناصية",
  "تقاطع",
  "مقابل",
  "قبال",
  "فوق",
  "تحت",
  "داخل",
  "اول",
  "اخر",
  "عند",
  "الي",
  "على",
  "في",
  "عماره",
  "عمارة",
  "عقار",
  "برج",
  "فيلا",
  "قطعه",
  "قطعة",
  "بلوك",
  "منزل",
  "بيت",
  "دور",
  "الدور",
  "طابق",
  "شقه",
  "شقة",
  "محل",
  "مبني",
  "مبنى",
  "بوابه",
  "بوابة",
  "رقم",
  "حي",
  "مجاورة",
  "مجاوره",
  "الحي",
  "مدينه",
  "مدينة",
  "منطقه",
  "منطقة",
  "محافظه",
  "محافظة",
  "مصر",
  "egypt",
  "st",
  "street",
  "rd",
  "road",
  "ave",
  "sq",
  "square",
  "near",
  "beside",
  "next",
  "front",
  "building",
  "floor",
  "apt",
]);

export function toAsciiDigits(text) {
  return String(text ?? "").replace(/[٠-٩۰-۹]/g, (ch) => {
    const idx1 = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (idx1 !== -1) return String(idx1);
    const idx2 = EASTERN_ARABIC_DIGITS.indexOf(ch);
    return idx2 !== -1 ? String(idx2) : ch;
  });
}

export function sanitizeTextInput(value, maxLen = MAX_QUERY_LENGTH) {
  const cleaned = toAsciiDigits(value)
    .replace(/[\u0000-\u001F\u007F<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLen).trim();
}

export function normalizeArabicForMatch(text) {
  return toAsciiDigits(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^\u0621-\u064Aa-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractSignificantTokens(text) {
  const normalized = normalizeArabicForMatch(text);
  if (!normalized) return [];
  const tokens = normalized.split(" ").filter((word) => {
    if (!word || /^\d+$/.test(word)) return false;
    if (word.length < 2) return false;
    if (STOPWORDS.has(word)) return false;
    const bare = word.startsWith("ال") && word.length > 4 ? word.slice(2) : word;
    if (STOPWORDS.has(bare)) return false;
    return true;
  });
  return [...new Set(tokens)];
}

export function stripHouseNumbersAndLandmarks(rawAddress) {
  let text = sanitizeTextInput(rawAddress, MAX_QUERY_LENGTH);
  if (!text) return { street: "", landmark: "", clauses: [] };

  let landmark = "";
  const landmarkMatch = text.match(
    /(?:^|\s)(?:بجوار|بجانب|أمام|امام|خلف|ورا|وراء|قرب|بالقرب من|ناصية|ناصيه|تقاطع|مقابل|قبال|فوق|تحت|داخل|عند)\s+(.+)$/i,
  );
  if (landmarkMatch) {
    landmark = sanitizeTextInput(landmarkMatch[1], 120);
    text = sanitizeTextInput(text.slice(0, landmarkMatch.index), MAX_QUERY_LENGTH);
  }

  const cleanPart = (part) =>
    String(part || "")
      .replace(
        /(?:^|\s)(?:عمارة|عماره|عقار|برج|فيلا|قطعة|قطعه|بلوك|منزل|بيت|دور|الدور|طابق|شقة|شقه|محل|مبنى|مبني|بوابة|بوابه|رقم)\s*[\d\w\u0621-\u064A/-]{1,16}/gi,
        " ",
      )
      .replace(/(?:^|\s)(?:ش|ش\.)(?=\s|$)/g, " شارع ")
      .replace(/(?:^|\s)(?:م|م\.)(?=\s|$)/g, " ميدان ")
      .replace(/^\d+[\s\-\/,]*/g, " ")
      .replace(/[\s\-\/,]+\d+$/g, " ")
      .replace(/[،,؛;|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const rawClauses = sanitizeTextInput(rawAddress, MAX_QUERY_LENGTH)
    .split(/[،,\n؛;|]+|(?:\s-\s)/)
    .map((c) => cleanPart(c))
    .filter((c) => c.length >= 3);

  const street = cleanPart(text);
  landmark = cleanPart(landmark);

  return { street, landmark, clauses: [...new Set(rawClauses)] };
}

export function extractTypedEntities(rawAddress) {
  const clean = sanitizeTextInput(rawAddress, MAX_QUERY_LENGTH)
    .replace(/(?:^|\s)(?:ش|ش\.)(?=\s|$)/g, " شارع ")
    .replace(/(?:^|\s)(?:م|م\.)(?=\s|$)/g, " ميدان ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];

  const patterns = [
    /(?:شارع|طريق|محور|ميدان|كورنيش|ممشي|ممشى|كوبري|كوبرى|نفق)\s+[\u0621-\u064AA-Za-z0-9]{2,}(?:\s+[\u0621-\u064AA-Za-z0-9]{2,}){0,3}/gi,
    /(?:مول|مستشفى|مستشفي|نادي|نادى|جامعة|جامعه|مسجد|كنيسة|كنيسه|محطة|محطه|فندق|حديقة|حديقه|ابراج|أبراج|كمبوند|سنتر|سيتي)\s+[\u0621-\u064AA-Za-z0-9]{2,}(?:\s+[\u0621-\u064AA-Za-z0-9]{2,}){0,2}/gi,
  ];

  const stopAfterPreposition = /\s+(?:بجوار|بجانب|أمام|امام|خلف|ورا|وراء|قرب|ناصية|ناصيه|مقابل|داخل|عند)\b.*$/i;
  const found = [];
  for (const re of patterns) {
    for (const match of clean.matchAll(re)) {
      const phrase = match[0].replace(stopAfterPreposition, "").trim();
      if (phrase.length >= 4) found.push(phrase);
    }
  }
  return [...new Set(found)];
}

export function buildWrittenSearchQueries({ address = "", governorate = "" } = {}) {
  const cleanAddress = sanitizeTextInput(address, MAX_QUERY_LENGTH);
  if (!cleanAddress) return [];

  const cleanGov = sanitizeTextInput(governorate, 80);
  const { street, landmark, clauses } = stripHouseNumbersAndLandmarks(cleanAddress);
  const entities = extractTypedEntities(cleanAddress);

  const queries = [];
  const seen = new Set();
  const pushQuery = (precision, text, withGov = false) => {
    const base = sanitizeTextInput(text, MAX_QUERY_LENGTH);
    if (!base || extractSignificantTokens(base).length === 0) return;
    const q = withGov && cleanGov && !normalizeArabicForMatch(base).includes(normalizeArabicForMatch(cleanGov))
      ? `${base}, ${cleanGov}`
      : base;
    const key = normalizeArabicForMatch(q);
    if (!key || seen.has(key)) return;
    seen.add(key);
    queries.push({ precision, query: q, basePhrase: base });
  };

  // 1. Primary street/landmark entities extracted from what the user actually wrote
  if (street) {
    pushQuery("exact", street, true);
    pushQuery("street", street, false);
  }
  for (const entity of entities) {
    pushQuery("street", entity, true);
    pushQuery("street", entity, false);
  }
  for (const clause of clauses) {
    pushQuery("street", clause, true);
    pushQuery("street", clause, false);
  }
  if (landmark) {
    pushQuery("street", landmark, true);
    pushQuery("street", landmark, false);
  }

  // 2. Full raw address (after minor sanitization) in case it contains a unique building + road
  pushQuery("exact", cleanAddress, true);
  pushQuery("exact", cleanAddress, false);

  // 3. Fallback: meaningful written phrases with top words (handles district + landmark without noise)
  const coreTokens = extractSignificantTokens(street || cleanAddress);
  if (coreTokens.length >= 2) {
    const shortPhrase = (street || cleanAddress)
      .split(/\s+/)
      .filter((w) => !/^\d+$/.test(w))
      .slice(0, 4)
      .join(" ");
    if (shortPhrase) {
      pushQuery("street", shortPhrase, true);
      pushQuery("street", shortPhrase, false);
    }
  }

  return queries.slice(0, 8);
}

export function isWithinEgypt(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= EGYPT_BOUNDS.minLat &&
    lat <= EGYPT_BOUNDS.maxLat &&
    lng >= EGYPT_BOUNDS.minLng &&
    lng <= EGYPT_BOUNDS.maxLng
  );
}

export function parseBboxParam(bboxRaw) {
  if (!bboxRaw) return null;
  const parts = String(bboxRaw)
    .split(",")
    .map((n) => Number(n.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [south, west, north, east] = parts;
  if (south >= north || west >= east) return null;
  if (!isWithinEgypt(south, west) && !isWithinEgypt(north, east)) return null;
  return { south, west, north, east };
}

function isInsideBbox(lat, lng, bbox) {
  if (!bbox) return false;
  return lat >= bbox.south && lat <= bbox.north && lng >= bbox.west && lng <= bbox.east;
}

function distanceSquared(lat1, lng1, lat2, lng2) {
  if (!Number.isFinite(lat2) || !Number.isFinite(lng2)) return Number.POSITIVE_INFINITY;
  const dLat = lat1 - lat2;
  const dLng = lng1 - lng2;
  return dLat * dLat + dLng * dLng;
}

function inferZoomAndPrecision(basePrecision, hit = {}) {
  const cls = String(hit.class || hit.osm_key || "").toLowerCase();
  const type = String(hit.type || hit.osm_value || "").toLowerCase();
  const specificTypes = new Set([
    "house",
    "building",
    "apartments",
    "commercial",
    "retail",
    "cafe",
    "restaurant",
    "mall",
    "hospital",
    "university",
    "hotel",
    "station",
    "attraction",
  ]);
  const streetClasses = new Set(["highway", "amenity", "shop", "tourism", "leisure", "building", "railway"]);
  const broadAdminTypes = new Set(["administrative", "state", "governorate", "city", "town", "suburb", "quarter", "neighbourhood"]);

  if (hit.houseNumber || specificTypes.has(type) || cls === "building" || cls === "amenity" || cls === "shop") {
    return { zoom: 17, precision: basePrecision === "exact" ? "exact" : "street" };
  }
  if (streetClasses.has(cls) || hit.streetName) {
    return { zoom: 16, precision: "street" };
  }
  if (broadAdminTypes.has(type)) {
    return { zoom: 15, precision: "street" };
  }
  return { zoom: 16, precision: basePrecision === "exact" ? "street" : basePrecision };
}

export function scoreWrittenCandidate(candidate, writtenTokens, { bbox = null, anchorLat = NaN, anchorLng = NaN } = {}) {
  if (!candidate || !isWithinEgypt(candidate.lat, candidate.lng)) return null;

  const candidatePrimaryText = normalizeArabicForMatch(
    [candidate.primaryName, candidate.streetName].filter(Boolean).join(" "),
  );
  const candidateFullText = normalizeArabicForMatch(
    [candidate.primaryName, candidate.streetName, candidate.displayName].filter(Boolean).join(" "),
  );
  const candidateWords = new Set(candidateFullText.split(" ").filter(Boolean));
  const primaryWords = new Set(candidatePrimaryText.split(" ").filter(Boolean));

  let matchedCount = 0;
  let primaryMatchedCount = 0;
  for (const token of writtenTokens) {
    const alt = token.startsWith("ال") && token.length > 4 ? token.slice(2) : `ال${token}`;
    const inFull =
      candidateWords.has(token) ||
      candidateWords.has(alt) ||
      (token.length >= 4 && candidateFullText.includes(token));
    if (inFull) {
      matchedCount += 1;
      const inPrimary =
        primaryWords.has(token) ||
        primaryWords.has(alt) ||
        (token.length >= 4 && candidatePrimaryText.includes(token));
      if (inPrimary) primaryMatchedCount += 1;
    }
  }

  // Must match at least one meaningful word written by the user!
  // This guarantees we NEVER return a generic district/city when the user typed a specific street/landmark.
  if (writtenTokens.length > 0 && matchedCount === 0) return null;

  // Reject pure city/governorate-level hits when the user wrote multi-word specific street/landmark text
  const type = String(candidate.type || "").toLowerCase();
  const cls = String(candidate.class || "").toLowerCase();
  const isBroadPlace = (cls === "boundary" || (cls === "place" && ["city", "town", "state", "governorate"].includes(type))) && !candidate.streetName;
  if (isBroadPlace && writtenTokens.length >= 2 && primaryMatchedCount === 0) {
    return null;
  }

  const ratio = writtenTokens.length ? matchedCount / writtenTokens.length : 0;
  const primaryRatio = writtenTokens.length ? primaryMatchedCount / writtenTokens.length : 0;
  const isStreetOrPoi =
    Boolean(candidate.streetName) ||
    ["highway", "building", "amenity", "shop", "tourism", "leisure", "railway"].includes(cls);
  const insideBox = isInsideBbox(candidate.lat, candidate.lng, bbox) ? 1 : 0;

  let proximityBoost = 0;
  if (Number.isFinite(anchorLat) && Number.isFinite(anchorLng)) {
    const d2 = distanceSquared(candidate.lat, candidate.lng, anchorLat, anchorLng);
    proximityBoost = 1 / (1 + d2 * 25);
  }

  const score =
    primaryMatchedCount * 12 +
    matchedCount * 6 +
    primaryRatio * 8 +
    ratio * 4 +
    (isStreetOrPoi ? 4 : 0) +
    insideBox * 2.5 +
    proximityBoost * 2 +
    (candidate.importance || 0);

  return {
    ...candidate,
    matchedCount,
    primaryMatchedCount,
    score,
  };
}

function buildArabicRegexPattern(phrase) {
  const norm = normalizeArabicForMatch(phrase);
  if (!norm) return "";
  return norm
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/ا/g, "[أإآا]")
    .replace(/ه/g, "[هة]")
    .replace(/ي/g, "[يى]");
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function createGeocodeService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs) || 4500;
  const userAgent = options.userAgent || "SpotlyEgypt/1.0 (+https://spotly.app)";

  async function queryNominatim(query, bbox) {
    if (typeof fetchImpl !== "function") return [];
    const params = new URLSearchParams({
      q: query,
      format: "jsonv2",
      addressdetails: "1",
      limit: "6",
      countrycodes: "eg",
      "accept-language": "ar",
    });
    if (bbox) {
      params.set("viewbox", `${bbox.west},${bbox.north},${bbox.east},${bbox.south}`);
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      `${NOMINATIM_SEARCH_URL}?${params.toString()}`,
      { headers: { Accept: "application/json", "User-Agent": userAgent } },
      timeoutMs,
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.map((item) => {
      const addr = item.address || {};
      const streetName = addr.road || addr.pedestrian || addr.footway || addr.neighbourhood || "";
      const primaryName =
        item.name ||
        addr.amenity ||
        addr.shop ||
        addr.tourism ||
        addr.mall ||
        streetName ||
        addr.suburb ||
        addr.city_district ||
        "";
      return {
        lat: Number(item.lat),
        lng: Number(item.lon),
        primaryName: String(primaryName).trim(),
        streetName: String(streetName).trim(),
        displayName: String(item.display_name || "").trim(),
        class: item.class || item.category || "",
        type: item.type || "",
        houseNumber: addr.house_number || "",
        importance: Number(item.importance) || 0,
        source: "nominatim",
      };
    });
  }

  async function queryPhoton(query, anchorLat, anchorLng) {
    if (typeof fetchImpl !== "function") return [];
    const params = new URLSearchParams({
      q: query,
      limit: "6",
      bbox: `${EGYPT_BOUNDS.minLng},${EGYPT_BOUNDS.minLat},${EGYPT_BOUNDS.maxLng},${EGYPT_BOUNDS.maxLat}`,
    });
    if (isWithinEgypt(anchorLat, anchorLng)) {
      params.set("lat", String(anchorLat));
      params.set("lon", String(anchorLng));
      params.set("location_bias_scale", "0.35");
    }
    const res = await fetchWithTimeout(
      fetchImpl,
      `${PHOTON_SEARCH_URL}?${params.toString()}`,
      { headers: { Accept: "application/json", "User-Agent": userAgent } },
      timeoutMs,
    );
    if (!res.ok) return [];
    const payload = await res.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];
    return features.map((feat) => {
      const coords = Array.isArray(feat?.geometry?.coordinates) ? feat.geometry.coordinates : [];
      const props = feat?.properties || {};
      const labelParts = [props.name, props.street, props.district || props.locality || props.city, props.state].filter(Boolean);
      return {
        lat: Number(coords[1]),
        lng: Number(coords[0]),
        primaryName: String(props.name || props.street || props.district || "").trim(),
        streetName: String(props.street || "").trim(),
        displayName: labelParts.join("، "),
        class: props.osm_key || "",
        type: props.osm_value || "",
        houseNumber: props.housenumber || "",
        importance: 0.45,
        source: "photon",
      };
    });
  }

  async function queryOverpassByText(phrase, anchorLat, anchorLng, bbox) {
    if (typeof fetchImpl !== "function") return [];
    const regex = buildArabicRegexPattern(phrase);
    if (!regex || regex.length < 3) return [];

    let areaFilter = "";
    if (isWithinEgypt(anchorLat, anchorLng)) {
      areaFilter = `(around:35000,${anchorLat},${anchorLng})`;
    } else if (bbox) {
      areaFilter = `(${bbox.south},${bbox.west},${bbox.north},${bbox.east})`;
    } else {
      return [];
    }

    const ql = `[out:json][timeout:5];(way["highway"]["name"~"${regex}",i]${areaFilter};nwr["name"~"${regex}",i]["highway"!~"."]${areaFilter};);out center 5;`;
    const res = await fetchWithTimeout(
      fetchImpl,
      OVERPASS_API_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": userAgent,
        },
        body: `data=${encodeURIComponent(ql)}`,
      },
      timeoutMs,
    );
    if (!res.ok) return [];
    const payload = await res.json();
    const elements = Array.isArray(payload?.elements) ? payload.elements : [];
    return elements
      .map((el) => {
        const lat = Number(el.lat ?? el.center?.lat);
        const lng = Number(el.lon ?? el.center?.lon);
        const name = String(el.tags?.["name:ar"] || el.tags?.name || "").trim();
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return {
          lat,
          lng,
          primaryName: name,
          streetName: el.tags?.highway ? name : String(el.tags?.["addr:street"] || "").trim(),
          displayName: [name, el.tags?.["addr:district"] || el.tags?.["addr:suburb"], el.tags?.["addr:city"]].filter(Boolean).join("، "),
          class: el.tags?.highway ? "highway" : el.tags?.amenity ? "amenity" : "place",
          type: el.tags?.highway || el.tags?.amenity || el.tags?.shop || "",
          houseNumber: el.tags?.["addr:housenumber"] || "",
          importance: 0.55,
          source: "overpass",
        };
      })
      .filter(Boolean);
  }

  async function geocodeAddress({ address = "", area = "", governorate = "", bbox = null, anchorLat = NaN, anchorLng = NaN } = {}) {
    const cleanAddress = sanitizeTextInput(address, MAX_QUERY_LENGTH);
    const cleanArea = sanitizeTextInput(area, 80);
    const cleanGov = sanitizeTextInput(governorate, 80);

    if (!cleanAddress) {
      return {
        ok: false,
        found: false,
        status: 400,
        message: "اكتب العنوان التفصيلي (اسم الشارع أو أقرب معلم) أولًا.",
      };
    }

    const parsedBbox = typeof bbox === "string" ? parseBboxParam(bbox) : bbox;
    const steps = buildWrittenSearchQueries({ address: cleanAddress, governorate: cleanGov });
    const writtenTokens = extractSignificantTokens(cleanAddress);

    // Also compute area exclusion context only for scoring, NEVER forcing area-only hits
    const scoredPool = [];
    const seenCoords = new Set();

    const addCandidates = (rawList, precision) => {
      for (const cand of rawList) {
        const scored = scoreWrittenCandidate(cand, writtenTokens, {
          bbox: parsedBbox,
          anchorLat,
          anchorLng,
        });
        if (!scored) continue;
        const coordKey = `${scored.lat.toFixed(4)},${scored.lng.toFixed(4)}`;
        if (seenCoords.has(coordKey)) continue;
        seenCoords.add(coordKey);
        scoredPool.push({ ...scored, stepPrecision: precision });
      }
    };

    for (const step of steps) {
      const [nomRes, photonRes] = await Promise.all([
        queryNominatim(step.query, parsedBbox).catch(() => []),
        queryPhoton(step.query, anchorLat, anchorLng).catch(() => []),
      ]);
      addCandidates([...nomRes, ...photonRes], step.precision);

      // Stop early once we have a high-confidence street/POI match
      const topSoFar = [...scoredPool].sort((a, b) => b.score - a.score)[0];
      if (topSoFar && topSoFar.primaryMatchedCount >= Math.min(2, writtenTokens.length)) {
        break;
      }
    }

    // Overpass fallback on extracted Arabic street/landmark phrases when Nominatim & Photon didn't hit a clear match
    const bestPreOverpass = [...scoredPool].sort((a, b) => b.score - a.score)[0];
    if (!bestPreOverpass || bestPreOverpass.primaryMatchedCount === 0) {
      const { street, landmark } = stripHouseNumbersAndLandmarks(cleanAddress);
      const entities = extractTypedEntities(cleanAddress);
      const overpassTargets = [
        ...entities,
        ...(street ? [street] : []),
        ...(landmark ? [landmark] : []),
      ]
        .map((t) => sanitizeTextInput(t, 80))
        .filter((t) => extractSignificantTokens(t).length >= 1)
        .slice(0, 2);

      for (const phrase of overpassTargets) {
        const opHits = await queryOverpassByText(phrase, anchorLat, anchorLng, parsedBbox).catch(() => []);
        addCandidates(opHits, "street");
        if (scoredPool.length) break;
      }
    }

    scoredPool.sort((a, b) => b.score - a.score);
    const best = scoredPool[0];

    if (best) {
      const { zoom, precision } = inferZoomAndPrecision(best.stepPrecision, best);
      const candidates = scoredPool.slice(0, 3).map((item) => {
        const info = inferZoomAndPrecision(item.stepPrecision, item);
        return {
          lat: Number(item.lat.toFixed(6)),
          lng: Number(item.lng.toFixed(6)),
          zoom: info.zoom,
          precision: info.precision,
          displayName: item.displayName || item.primaryName || cleanAddress,
          source: item.source,
        };
      });

      return {
        ok: true,
        found: true,
        precision,
        lat: Number(best.lat.toFixed(6)),
        lng: Number(best.lng.toFixed(6)),
        zoom,
        displayName: best.displayName || best.primaryName || cleanAddress,
        source: best.source,
        candidates,
      };
    }

    return {
      ok: true,
      found: false,
      precision: "none",
      message: `لم نجد شارعًا أو معلمًا مطابقًا لـ «${cleanAddress.slice(0, 60)}». جرّب كتابة اسم الشارع الرئيسي أو أقرب معلم مشهور، أو حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.${cleanArea ? ` (المنطقة المختارة: ${cleanArea})` : ""}`,
    };
  }

  return {
    geocodeAddress,
    buildWrittenSearchQueries,
    stripHouseNumbersAndLandmarks,
    extractTypedEntities,
    extractSignificantTokens,
    scoreWrittenCandidate,
  };
}
