const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";
const EGYPT_BOUNDS = {
  minLat: 21.5,
  maxLat: 31.9,
  minLng: 24.5,
  maxLng: 37.2,
};
const MAX_QUERY_LENGTH = 240;

const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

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

export function stripHouseNumbersAndLandmarks(rawAddress) {
  let text = sanitizeTextInput(rawAddress, MAX_QUERY_LENGTH);
  if (!text) return { street: "", landmark: "" };

  let landmark = "";
  const landmarkMatch = text.match(
    /(?:^|\s)(?:بجوار|بجانب|أمام|امام|خلف|ورا|وراء|قرب|بالقرب من|ناصية|تقاطع|مقابل|قبال|فوق|تحت|داخل|أول|اول)\s+(.+)$/i,
  );
  if (landmarkMatch) {
    landmark = sanitizeTextInput(landmarkMatch[1], 120);
    text = sanitizeTextInput(text.slice(0, landmarkMatch.index), MAX_QUERY_LENGTH);
  }

  // Strip building/floor/apartment qualifiers
  text = text
    .replace(
      /(?:^|\s)(?:عمارة|عقار|برج|فيلا|قطعة|بلوك|منزل|بيت|دور|الدور|طابق|شقة|محل|مبنى|بوابة)\s*[\d\w\u0621-\u064A/-]{1,16}/gi,
      " ",
    )
    .replace(/(?:^|\s)(?:ش|ش\.)(?=\s|$)/g, " شارع ")
    .replace(/(?:^|\s)(?:م|م\.)(?=\s|$)/g, " ميدان ")
    .replace(/^\d+[\s\-\/,]*/g, " ")
    .replace(/[\s\-\/,]+\d+$/g, " ")
    .replace(/[،,؛;|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (landmark) {
    landmark = landmark
      .replace(/^\d+[\s\-\/,]*/g, " ")
      .replace(/[،,؛;|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  return { street: text, landmark };
}

export function buildGeocodeSteps({ address = "", area = "", governorate = "" } = {}) {
  const cleanAddress = sanitizeTextInput(address, MAX_QUERY_LENGTH);
  const cleanArea = sanitizeTextInput(area, 80);
  const cleanGov = sanitizeTextInput(governorate, 80);
  const locationParts = [cleanArea, cleanGov, "مصر"].filter(Boolean);
  const locationSuffix = locationParts.join(", ");

  const steps = [];
  const seenQueries = new Set();
  const pushStep = (precision, rawParts) => {
    const query = rawParts.filter(Boolean).join(", ").replace(/\s+/g, " ").trim();
    if (!query) return;
    const key = query.toLowerCase();
    if (seenQueries.has(key)) return;
    seenQueries.add(key);
    steps.push({ precision, query });
  };

  if (cleanAddress) {
    pushStep("exact", [cleanAddress, ...locationParts]);

    const { street, landmark } = stripHouseNumbersAndLandmarks(cleanAddress);
    if (street && street.length >= 3 && street.toLowerCase() !== cleanAddress.toLowerCase()) {
      pushStep("street", [street, ...locationParts]);
    }

    if (landmark && landmark.length >= 3) {
      pushStep("street", [landmark, ...locationParts]);
    }

    // Core words fallback (helps when extra floor/gate text slipped into street string)
    const tokens = (street || cleanAddress).split(/\s+/).filter((w) => w.length >= 2 && !/^\d+$/.test(w));
    if (tokens.length > 3) {
      pushStep("street", [tokens.slice(0, 3).join(" "), ...locationParts]);
    }
  }

  if (cleanArea || cleanGov) {
    pushStep("area", [locationSuffix]);
  }

  return steps;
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

function inferZoom(precision, hit = {}) {
  const cls = String(hit.class || hit.osm_key || "").toLowerCase();
  const type = String(hit.type || hit.osm_value || "").toLowerCase();
  const broadAreaTypes = new Set(["city", "town", "village", "suburb", "quarter", "neighbourhood", "administrative", "state", "county", "district"]);
  if (precision === "area" || broadAreaTypes.has(type)) {
    return precision === "area" ? 14 : 15;
  }
  if (precision === "exact") {
    if (cls === "building" || cls === "amenity" || cls === "shop" || cls === "tourism" || hit.houseNumber) {
      return 17;
    }
    return 16;
  }
  return 16;
}

function pickBestCandidate(candidates, bbox, anchorLat, anchorLng) {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  const valid = candidates.filter((c) => isWithinEgypt(c.lat, c.lng));
  if (!valid.length) return null;

  return [...valid].sort((a, b) => {
    const aInBox = isInsideBbox(a.lat, a.lng, bbox) ? 1 : 0;
    const bInBox = isInsideBbox(b.lat, b.lng, bbox) ? 1 : 0;
    if (aInBox !== bInBox) return bInBox - aInBox;

    if (Number.isFinite(anchorLat) && Number.isFinite(anchorLng)) {
      const distA = distanceSquared(a.lat, a.lng, anchorLat, anchorLng);
      const distB = distanceSquared(b.lat, b.lng, anchorLat, anchorLng);
      if (Math.abs(distA - distB) > 1e-6) return distA - distB;
    }
    return (b.importance || 0) - (a.importance || 0);
  })[0];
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
    if (typeof fetchImpl !== "function") return null;
    const params = new URLSearchParams({
      q: query,
      format: "jsonv2",
      addressdetails: "1",
      limit: "5",
      countrycodes: "eg",
      "accept-language": "ar",
    });
    if (bbox) {
      params.set("viewbox", `${bbox.west},${bbox.north},${bbox.east},${bbox.south}`);
    }
    const url = `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
    const res = await fetchWithTimeout(
      fetchImpl,
      url,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": userAgent,
        },
      },
      timeoutMs,
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.map((item) => ({
      lat: Number(item.lat),
      lng: Number(item.lon),
      displayName: String(item.display_name || "").trim(),
      class: item.class || item.category || "",
      type: item.type || "",
      houseNumber: item.address?.house_number || "",
      importance: Number(item.importance) || 0,
      source: "nominatim",
    }));
  }

  async function queryPhoton(query, anchorLat, anchorLng) {
    if (typeof fetchImpl !== "function") return null;
    const params = new URLSearchParams({
      q: query,
      limit: "5",
    });
    if (isWithinEgypt(anchorLat, anchorLng)) {
      params.set("lat", String(anchorLat));
      params.set("lon", String(anchorLng));
    }
    const url = `${PHOTON_SEARCH_URL}?${params.toString()}`;
    const res = await fetchWithTimeout(
      fetchImpl,
      url,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": userAgent,
        },
      },
      timeoutMs,
    );
    if (!res.ok) return [];
    const payload = await res.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];
    return features.map((feat) => {
      const coords = Array.isArray(feat?.geometry?.coordinates) ? feat.geometry.coordinates : [];
      const props = feat?.properties || {};
      const labelParts = [props.name, props.street, props.district || props.city, props.state].filter(Boolean);
      return {
        lat: Number(coords[1]),
        lng: Number(coords[0]),
        displayName: labelParts.join("، "),
        class: props.osm_key || "",
        type: props.osm_value || "",
        houseNumber: props.housenumber || "",
        importance: 0.4,
        source: "photon",
      };
    });
  }

  async function geocodeAddress({ address = "", area = "", governorate = "", bbox = null, anchorLat = NaN, anchorLng = NaN } = {}) {
    const cleanAddress = sanitizeTextInput(address, MAX_QUERY_LENGTH);
    const cleanArea = sanitizeTextInput(area, 80);
    const cleanGov = sanitizeTextInput(governorate, 80);

    if (!cleanAddress && !cleanArea && !cleanGov) {
      return {
        ok: false,
        found: false,
        status: 400,
        message: "اكتب العنوان التفصيلي أو اختار المحافظة والمنطقة أولًا.",
      };
    }

    const parsedBbox = typeof bbox === "string" ? parseBboxParam(bbox) : bbox;
    const steps = buildGeocodeSteps({ address: cleanAddress, area: cleanArea, governorate: cleanGov });

    for (const step of steps) {
      let candidates = [];
      try {
        candidates = (await queryNominatim(step.query, parsedBbox)) || [];
      } catch {
        candidates = [];
      }

      if (!candidates.length) {
        try {
          candidates = (await queryPhoton(step.query, anchorLat, anchorLng)) || [];
        } catch {
          candidates = [];
        }
      }

      const best = pickBestCandidate(candidates, parsedBbox, anchorLat, anchorLng);
      if (best) {
        return {
          ok: true,
          found: true,
          precision: step.precision,
          lat: Number(best.lat.toFixed(6)),
          lng: Number(best.lng.toFixed(6)),
          zoom: inferZoom(step.precision, best),
          displayName: best.displayName || step.query,
          matchedQuery: step.query,
          source: best.source,
        };
      }
    }

    if (isWithinEgypt(anchorLat, anchorLng)) {
      return {
        ok: true,
        found: true,
        precision: "area",
        lat: Number(anchorLat.toFixed(6)),
        lng: Number(anchorLng.toFixed(6)),
        zoom: cleanArea ? 14 : 12,
        displayName: [cleanArea, cleanGov].filter(Boolean).join("، ") || "الموقع المختار",
        matchedQuery: [cleanArea, cleanGov].filter(Boolean).join(", "),
        source: "area-fallback",
      };
    }

    return {
      ok: true,
      found: false,
      precision: "none",
      message: "تعذر تحديد موقع هذا العنوان تلقائيًا. حرّك الخريطة واضغط لتثبيت الدبوس يدويًا.",
    };
  }

  return {
    geocodeAddress,
    buildGeocodeSteps,
    stripHouseNumbersAndLandmarks,
  };
}
