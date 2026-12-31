/**
 * Spotly — Gemini 2.5 Flash Outing Place Filter (Vanilla ES6 + fetch)
 *
 * Filters OpenStreetMap / Overpass place arrays using Gemini 2.5 Flash (`fetch`)
 * and returns a clean JSON array of `id`s for genuine public outing venues,
 * excluding residential roundabouts, neighborhood green medians, and local services.
 */

import { isBannedCompanyMarketOrCenter } from "./place-exclusions.js";

export const GEMINI_MODEL = "gemini-2.5-flash";
export const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_CACHE_ENTRIES = 10000;

const OBVIOUS_ROUNDABOUT_OR_MEDIAN_RE =
  /(?:^|\s)(?:دوار|صيني[ةه]|صينيه|تقاطع|مفترق|جزير[ةه]\s*خضراء|مسطح\s*أخضر|مساح[ةه]\s*خضراء|حديق[ةه]\s*(?:المجاور[ةه]|الحي\s*(?:ال)?[\d٠-٩]+|العمارات|العمارة|البلوك|المربع)|roundabout|traffic\s*(?:circle|island)|rotary|green\s*(?:belt|median|island)|median\s*strip)(?:\s|$)/i;

const SYSTEM_PROMPT = `You are a strict Egyptian outing-destination quality filter for Spotly (a social outings discovery app in Egypt).
You receive a JSON array of candidate places fetched from OpenStreetMap (Overpass API).

Your task: Return ONLY a clean JSON array of string IDs (e.g. ["node/123", "way/456"]) for places that are GENUINE, real-world public outing and leisure destinations.

KEEP (include the place id):
- Cafes, specialty coffee shops, dessert lounges, juice/ice-cream spots, cafe complexes (كافيهات ومجمعات كافيهات)
- Sit-down restaurants and popular dining spots suitable for an outing (مطاعم حقيقية للخروج)
- Shopping malls ONLY (مولات حقيقية للخروج والترفيه مثل مول العرب، كايرو فستيفال سيتي مول، سيتي سنتر ألماظة)
- Major recreational parks, botanical gardens, amusement/theme parks, public Nile corniche promenades (حدائق ترفيهية كبرى ومتنزهات وملاهي وممشى/كورنيش حقيقي)
- Cinemas, theaters, opera houses, cultural & art centers (سينمات ومسارح ومراكز ثقافية)
- Museums, historic monuments, genuine tourist attractions & landmarks (متاحف ومعالم سياحية وأثرية حقيقية)
- Entertainment venues, bowling, escape rooms, gaming lounges, zoos, aquariums, public sports/activity complexes (أماكن ترفيه وأنشطة رياضية مناسبة للخروج)

STRICTLY EXCLUDE (omit the place id):
- Companies and corporate entities of ANY kind, including anything whose name contains "شركة" or its derivatives (شركة / شركات / للشركة / لشركة / شركة قابضة / مقاولات / توريدات / تبريد / معدات كهربائية / إسكان وتعمير / Company / Corp / LLC / Ltd / Co.), even if tagged as a park, attraction, restaurant, or shop
- ALL markets, souks, bazaars, supermarkets, hypermarkets, groceries, wholesale markets, and department stores (الأسواق عامة، سوق، أسواق، سويقة، بازار، ماركت، هايبر، كارفور، التوحيد والنور، عمر أفندي، تاجر جملة) — Spotly is an outings app, NOT a markets/shopping directory
- Commercial centers and neighborhood shopping centers that are NOT genuine outing malls (المراكز التجارية، مركز تجاري، مجمع تجاري، سنتر تجاري، سنتر محلي، Shopping Center / Shopping Area / Shopping Arcade / Department Store) — allow genuine outing Malls (المولات) ONLY
- Residential roundabouts, traffic circles, street medians, and small green patches/circles inside residential compounds or between apartment blocks (ميادين ودوائر خضراء داخل الأحياء السكنية، صينية، دوار، مسطح أخضر أمام عمارات، حديقة مجاورة/حي سكني بدون طابع ترفيهي حقيقي)
- Residential buildings, apartment blocks, villas, compounds, streets, bridges, intersections
- Local errands & non-outing services: pharmacies, clinics, hospitals, medical labs, banks, ATMs, gas stations, car washes, mechanics, garages, barbers/salons, tailors, dry cleaners, bakeries without outing seating, schools, nurseries, government/municipal offices, ordinary neighborhood mosques/churches (unless famous tourist/historic monuments), corporate offices, warehouses, parking lots, and utility/infrastructure sites.

When in doubt about a park/garden in a residential neighborhood whose name sounds like a block number, street roundabout, or small neighborhood median rather than a real recreational park, EXCLUDE it.
Respond ONLY with a JSON array of approved string IDs.`;

/**
 * Fast deterministic check for unmistakable residential roundabouts / green medians
 * tagged as parks in OpenStreetMap before spending Gemini API tokens.
 */
export function isObviousResidentialRoundabout(place) {
  if (!place || typeof place !== "object") return false;
  const tags = place.osm_tags || place.tags || {};
  const junction = String(tags.junction || "").toLowerCase();
  const landuse = String(tags.landuse || "").toLowerCase();
  const highway = String(tags.highway || "").toLowerCase();

  if (junction === "roundabout" || junction === "circular") return true;
  if (highway === "turning_circle" || highway === "mini_roundabout") return true;
  if ((landuse === "grass" || landuse === "village_green") && !tags.tourism && !tags.amenity && !tags.shop) {
    return true;
  }

  const allNames = [place.name, place.name_ar, place.name_en].filter(Boolean).join(" ").trim();
  if (!allNames) return true;

  if (OBVIOUS_ROUNDABOUT_OR_MEDIAN_RE.test(allNames)) {
    const category = String(place.category || "").toLowerCase();
    // Keep only if explicitly a real indoor venue like cafe/restaurant/mall/cinema/theater
    if (!["cafe", "cafe_complex", "restaurant", "mall", "cinema", "theater", "entertainment"].includes(category)) {
      return true;
    }
  }
  return false;
}

/**
 * Condense an Overpass/Spotly place object to the minimal fields Gemini needs.
 */
export function toCompactPlacePayload(place) {
  const tags = place.osm_tags || place.tags || {};
  const compact = {
    id: String(place.id),
    name: String(place.name || place.name_ar || place.name_en || "").trim(),
  };
  if (place.name_ar && place.name_ar !== compact.name) compact.name_ar = String(place.name_ar).trim();
  if (place.name_en && place.name_en !== compact.name) compact.name_en = String(place.name_en).trim();
  if (place.category) compact.category = String(place.category).trim();
  if (place.subcategory) compact.subcategory = String(place.subcategory).trim();
  const area = String(place.district || place.areaName || place.area || "").trim();
  if (area) compact.area = area;
  const city = String(place.city || place.governorateName || "").trim();
  if (city) compact.city = city;
  if (place.address) compact.address = String(place.address).trim();
  if (tags && typeof tags === "object" && Object.keys(tags).length > 0) {
    compact.tags = tags;
  }
  return compact;
}

/**
 * Parse Gemini's JSON text response into an array of validated string IDs.
 */
export function parseApprovedIdsFromGeminiText(rawText, validIdsSet) {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) return [];
  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) {
    throw new Error("Gemini response is not a JSON array of IDs.");
  }

  const seen = new Set();
  const out = [];
  for (const item of parsed) {
    const id = String(item || "").trim();
    if (!id || seen.has(id)) continue;
    if (validIdsSet && !validIdsSet.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Direct ES6 `fetch` call to Gemini 2.5 Flash for a single batch of Overpass places.
 * Returns a clean JSON array of approved place `id` strings.
 */
export async function fetchGeminiApprovedPlaceIds(places, options = {}) {
  if (!Array.isArray(places) || places.length === 0) return [];

  const apiKey = String(options.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY is not configured on the server.");
    err.code = "MISSING_API_KEY";
    err.status = 503;
    throw err;
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch is not available.");
  }

  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const compactPlaces = places.map(toCompactPlacePayload);
  const validIdsSet = new Set(compactPlaces.map((p) => p.id));

  const requestBody = {
    systemInstruction: {
      parts: [{ text: SYSTEM_PROMPT }],
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Filter these ${compactPlaces.length} OpenStreetMap places and return ONLY the JSON array of approved outing place IDs:\n${JSON.stringify(compactPlaces)}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
    },
  };

  let lastError = null;
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (options.signal && typeof options.signal.addEventListener === "function") {
      if (options.signal.aborted) {
        clearTimeout(timer);
        const abortErr = new Error("Request aborted.");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      const response = await fetchImpl(GEMINI_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          "User-Agent": "aistudio-build",
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      const rawBody = await response.text();
      if (!response.ok) {
        const err = new Error(`Gemini API HTTP ${response.status}: ${rawBody.slice(0, 240)}`);
        err.status = response.status;
        if ((response.status === 429 || response.status >= 500) && attempt < maxAttempts) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 600 * attempt));
          continue;
        }
        throw err;
      }

      const payload = JSON.parse(rawBody);
      const textPart = (payload?.candidates?.[0]?.content?.parts || [])
        .map((part) => part?.text || "")
        .join("")
        .trim();

      return parseApprovedIdsFromGeminiText(textPart, validIdsSet);
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      lastError = err;
      if (attempt < maxAttempts && (!err?.status || err.status >= 500)) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (options.signal && typeof options.signal.removeEventListener === "function") {
        options.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw lastError || new Error("Failed to filter places with Gemini.");
}

/**
 * Stateful cached & batched Gemini outing filter service for server endpoints & background services.
 */
export function createGeminiPlaceFilter(options = {}) {
  const batchSize = Math.max(5, Math.min(80, Number(options.batchSize) || DEFAULT_BATCH_SIZE));
  const cacheTtlMs = Number(options.cacheTtlMs) > 0 ? Number(options.cacheTtlMs) : DEFAULT_CACHE_TTL_MS;
  const cache = new Map(); // id -> { approved: boolean, ts: number }

  function getCachedDecision(id) {
    const entry = cache.get(id);
    if (!entry) return null;
    if (Date.now() - entry.ts > cacheTtlMs) {
      cache.delete(id);
      return null;
    }
    // Refresh LRU order
    cache.delete(id);
    cache.set(id, entry);
    return entry.approved;
  }

  function setCachedDecision(id, approved) {
    if (cache.has(id)) cache.delete(id);
    cache.set(id, { approved: Boolean(approved), ts: Date.now() });
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }

  function isConfigured() {
    const key = String(options.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
    return Boolean(key);
  }

  async function filterOutingPlaces(places, callOptions = {}) {
    const list = Array.isArray(places) ? places.filter((p) => p && p.id != null) : [];
    if (!list.length) {
      return {
        ok: true,
        model: GEMINI_MODEL,
        approvedIds: [],
        filteredPlaces: [],
        cachedCount: 0,
        evaluatedCount: 0,
      };
    }

    const approvedSet = new Set();
    const pendingForGemini = [];
    let cachedCount = 0;

    for (const place of list) {
      const id = String(place.id).trim();
      if (!id) continue;

      if (isObviousResidentialRoundabout(place) || isBannedCompanyMarketOrCenter(place)) {
        setCachedDecision(id, false);
        continue;
      }

      const cached = getCachedDecision(id);
      if (cached !== null) {
        cachedCount++;
        if (cached) approvedSet.add(id);
        continue;
      }

      pendingForGemini.push(place);
    }

    if (pendingForGemini.length > 0) {
      const chunks = [];
      for (let i = 0; i < pendingForGemini.length; i += batchSize) {
        chunks.push(pendingForGemini.slice(i, i + batchSize));
      }

      for (const chunk of chunks) {
        const chunkApproved = await fetchGeminiApprovedPlaceIds(chunk, {
          apiKey: callOptions.apiKey ?? options.apiKey,
          fetchImpl: callOptions.fetchImpl ?? options.fetchImpl,
          timeoutMs: callOptions.timeoutMs ?? options.timeoutMs,
          signal: callOptions.signal,
        });
        const chunkApprovedSet = new Set(chunkApproved);
        for (const item of chunk) {
          const itemId = String(item.id).trim();
          const isApproved = chunkApprovedSet.has(itemId);
          setCachedDecision(itemId, isApproved);
          if (isApproved) approvedSet.add(itemId);
        }
      }
    }

    const filteredPlaces = list.filter((p) => approvedSet.has(String(p.id).trim()));
    return {
      ok: true,
      model: GEMINI_MODEL,
      approvedIds: filteredPlaces.map((p) => String(p.id).trim()),
      filteredPlaces,
      cachedCount,
      evaluatedCount: pendingForGemini.length,
    };
  }

  return {
    model: GEMINI_MODEL,
    isConfigured,
    filterOutingPlaces,
    clearCache: () => cache.clear(),
  };
}
