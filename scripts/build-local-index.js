import { access, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, writeJson, siteBounds } from "./place-sources.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const DEFAULT_OSM_FILE = path.join(ROOT_DIR, "data", "osm-places.json");
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, "data", "local");
const TILE_SIZE_DEG = 0.25;

const LIVE_SNAPSHOT_MIRRORS = [
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

function option(args, flag, fallback) {
  const index = args.indexOf(flag);
  if (index < 0) return fallback;
  if (!args[index + 1] || args[index + 1].startsWith("--")) {
    throw new Error(`قيمة مطلوبة بعد ${flag}`);
  }
  return args[index + 1];
}

function tileKeyFor(lat, lng) {
  const y = Math.floor(lat / TILE_SIZE_DEG);
  const x = Math.floor(lng / TILE_SIZE_DEG);
  return `${y}_${x}`;
}

function tileBbox(tileKey) {
  const [y, x] = tileKey.split("_").map(Number);
  const south = Number((y * TILE_SIZE_DEG).toFixed(4));
  const west = Number((x * TILE_SIZE_DEG).toFixed(4));
  const north = Number(((y + 1) * TILE_SIZE_DEG).toFixed(4));
  const east = Number(((x + 1) * TILE_SIZE_DEG).toFixed(4));
  return [south, west, north, east];
}

function inBbox(lat, lng, [south, west, north, east]) {
  return lat >= south && lat <= north && lng >= west && lng <= east;
}

function hasText(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function normalizeSnapshotRecord(raw, api) {
  if (!raw || typeof raw !== "object") return null;

  // Case 1: Raw Overpass element
  if (raw.type && raw.tags && typeof raw.tags === "object") {
    return api.normalizeElement(raw, null);
  }

  // Case 2: Record from data/osm-places.json produced by import-osm-pbf / match-sources
  const id = typeof raw.id === "string" ? raw.id : null;
  if (!id || !/^(node|way|relation)\/\d+$/.test(id)) return null;

  const lat = Number(raw.lat);
  const lng = Number(raw.lng ?? raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }

  if (raw.osmTags && typeof raw.osmTags === "object") {
    const [type, numId] = id.split("/");
    const normalized = api.normalizeElement(
      { type, id: Number(numId), lat, lon: lng, tags: raw.osmTags },
      null,
    );
    if (normalized) {
      // Never replace an existing normalized value with an empty value
      for (const field of ["phone", "website", "address", "opening_hours", "name_ar", "name_en"]) {
        if (!hasText(normalized[field]) && hasText(raw[field])) {
          normalized[field] = raw[field].trim();
        }
      }
      return normalized;
    }
    return null;
  }

  if (!raw.category || !api.CATEGORY_META[raw.category] || raw.category === "all") return null;
  if (!hasText(raw.name)) return null;

  const verification =
    raw.verification && typeof raw.verification === "object"
      ? {
          score: Number.isFinite(raw.verification.score) ? raw.verification.score : 0,
          maxScore: Number.isFinite(raw.verification.maxScore) ? raw.verification.maxScore : 6,
          verified: Boolean(raw.verification.verified),
          level: raw.verification.verified ? "high" : "low",
          label: raw.verification.verified ? "موثّق" : "غير مؤكد",
          reasons: Array.isArray(raw.verification.reasons) ? raw.verification.reasons : [],
          missing: Array.isArray(raw.verification.missing) ? raw.verification.missing : [],
          hardRejected: false,
          rejectedReasons: [],
        }
      : {
          score: 0,
          maxScore: 6,
          verified: false,
          level: "low",
          label: "غير مؤكد",
          reasons: [],
          missing: [],
          hardRejected: false,
          rejectedReasons: [],
        };

  return {
    id,
    name: raw.name.trim(),
    name_ar: hasText(raw.name_ar) ? raw.name_ar.trim() : null,
    name_en: hasText(raw.name_en) ? raw.name_en.trim() : null,
    category: raw.category,
    subcategory: hasText(raw.subcategory) ? raw.subcategory.trim() : api.CATEGORY_META[raw.category].label,
    cuisine: hasText(raw.cuisine) ? raw.cuisine.trim() : null,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    address: hasText(raw.address) ? raw.address.trim() : null,
    opening_hours: hasText(raw.opening_hours) ? raw.opening_hours.trim() : null,
    phone: hasText(raw.phone) ? raw.phone.trim() : null,
    website: hasText(raw.website) ? raw.website.trim() : null,
    access_private: Boolean(raw.access_private),
    distance_km: null,
    image: hasText(raw.image) ? raw.image.trim() : `img/categories/${raw.category}.svg`,
    osm_image: hasText(raw.osm_image) ? raw.osm_image.trim() : null,
    wikimedia_commons: hasText(raw.wikimedia_commons) ? raw.wikimedia_commons.trim() : null,
    wikipedia: hasText(raw.wikipedia) ? raw.wikipedia.trim() : null,
    wikidata: hasText(raw.wikidata) ? raw.wikidata.trim() : null,
    source: "OpenStreetMap",
    osm_url: hasText(raw.osm_url) ? raw.osm_url.trim() : `https://www.openstreetmap.org/${id}`,
    verification,
  };
}

async function fetchBboxOverpass(bbox, api) {
  const query = api
    .buildOverpassQuery(0, 0, 1)
    .replace("[timeout:60]", "[timeout:25]")
    .replace(/\(around:[^)]+\)/g, `(${bbox.join(",")})`);

  let lastErr = null;
  for (const url of LIVE_SNAPSHOT_MIRRORS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Accept: "application/json",
          "User-Agent": "WhatsThePlan-LocalIndexBuilder/1.0",
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.trim().startsWith("{")) throw new Error("Non-JSON response");
      const json = JSON.parse(text);
      if (!Array.isArray(json.elements)) throw new Error("Missing elements array");
      if (
        typeof json.remark === "string" &&
        /runtime error|timed out|out of memory|too busy/i.test(json.remark)
      ) {
        throw new Error(`Overpass remark: ${json.remark}`);
      }
      return {
        elements: json.elements,
        timestamp: json.osm3s?.timestamp_osm_base || null,
        mirror: url,
      };
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error("All Overpass mirrors failed");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const args = process.argv.slice(2);
  const inputPath = option(args, "--input", DEFAULT_OSM_FILE);
  const outDir = option(args, "--out-dir", DEFAULT_OUT_DIR);
  const forceFetchLive = args.includes("--fetch-live");

  globalThis.window ??= {};
  await import("../js/egypt-locations.js");
  await import("../js/overpass.js");
  const api = window.WTPOverpass;
  const governorates = window.WTPEgyptLocations.GOVERNORATES;

  let sourceType = "osm-places-file";
  let rawCount = 0;
  let snapshotTimestamp = null;
  const placesById = new Map();

  let hasLocalFile = false;
  if (!forceFetchLive) {
    try {
      await access(inputPath);
      hasLocalFile = true;
    } catch {
      hasLocalFile = false;
    }
  }

  if (hasLocalFile) {
    console.log(`قراءة اللقطة المحلية من ${inputPath}...`);
    const raw = await readJson(inputPath);
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.places) ? raw.places : raw?.elements;
    if (!Array.isArray(items)) {
      throw new Error("ملف OSM المحلي يجب أن يحتوي على مصفوفة أماكن");
    }
    rawCount = items.length;
    snapshotTimestamp = raw?.osm3s?.timestamp_osm_base || raw?.generatedAt || raw?.fetchedAt || null;
    for (const item of items) {
      const normalized = normalizeSnapshotRecord(item, api);
      if (normalized && !placesById.has(normalized.id)) {
        placesById.set(normalized.id, normalized);
      }
    }
  } else {
    sourceType = "overpass-live-snapshot";
    console.log("لم يُعثر على data/osm-places.json — جاري جلب لقطة حقيقية لمحافظات مصر الـ27 من OpenStreetMap...");
    const boundsList = await siteBounds();
    const failedGovs = [];
    for (const bounds of boundsList) {
      const gov = governorates.find((g) => g.id === bounds.id);
      process.stdout.write(`  - ${gov?.name || bounds.id} ... `);
      try {
        const result = await fetchBboxOverpass(bounds.osm, api);
        rawCount += result.elements.length;
        if (result.timestamp && (!snapshotTimestamp || result.timestamp > snapshotTimestamp)) {
          snapshotTimestamp = result.timestamp;
        }
        let added = 0;
        for (const el of result.elements) {
          const normalized = api.normalizeElement(el, null);
          if (normalized && !placesById.has(normalized.id)) {
            placesById.set(normalized.id, normalized);
            added++;
          }
        }
        console.log(`${result.elements.length} عنصر (+${added} جديد) [${new URL(result.mirror).hostname}]`);
      } catch (err) {
        failedGovs.push({ id: bounds.id, name: gov?.name || bounds.id, error: err.message });
        console.log(`فشل: ${err.message}`);
      }
      await sleep(250);
    }
    if (failedGovs.length) {
      console.warn("محافظات فشل جلبها:", failedGovs.map((g) => `${g.name} (${g.error})`).join("، "));
    }
  }

  const allPlaces = [...placesById.values()];
  if (allPlaces.length === 0) {
    throw new Error("لا توجد أماكن صالحة لبناء الفهرس المحلي");
  }

  // Group into compact geographic tiles
  const tilesMap = new Map();
  for (const place of allPlaces) {
    const key = tileKeyFor(place.lat, place.lng);
    if (!tilesMap.has(key)) tilesMap.set(key, []);
    tilesMap.get(key).push(place);
  }

  const tilesDir = path.join(outDir, "tiles");
  await rm(tilesDir, { recursive: true, force: true });
  await mkdir(tilesDir, { recursive: true });

  const generatedAt = new Date().toISOString();
  const manifestTiles = {};
  for (const [key, list] of [...tilesMap.entries()].sort()) {
    list.sort((a, b) => a.lat - b.lat || a.lng - b.lng);
    const relFile = `tiles/${key}.json`;
    await writeJson(path.join(outDir, relFile), {
      tile: key,
      bbox: tileBbox(key),
      source: "OpenStreetMap",
      sourceType,
      snapshotTimestamp: snapshotTimestamp || generatedAt,
      generatedAt,
      count: list.length,
      places: list,
    });
    manifestTiles[key] = {
      file: relFile,
      bbox: tileBbox(key),
      count: list.length,
    };
  }

  const govSummary = governorates.map((gov) => {
    const tileSet = new Set();
    let count = 0;
    for (const place of allPlaces) {
      if (inBbox(place.lat, place.lng, gov.bbox)) {
        count++;
        tileSet.add(tileKeyFor(place.lat, place.lng));
      }
    }
    return {
      id: gov.id,
      name: gov.name,
      bbox: gov.bbox,
      count,
      tiles: [...tileSet].sort(),
    };
  });

  const manifest = {
    version: 1,
    source: "OpenStreetMap",
    sourceType,
    snapshotTimestamp: snapshotTimestamp || generatedAt,
    generatedAt,
    tileSizeDeg: TILE_SIZE_DEG,
    rawCount,
    totalPlaces: allPlaces.length,
    tileCount: Object.keys(manifestTiles).length,
    governorates: govSummary,
    tiles: manifestTiles,
  };

  await writeJson(path.join(outDir, "manifest.json"), manifest);

  console.log("\nتم بناء الفهرس المحلي الجغرافي بنجاح:");
  console.log(`- المصدر: ${sourceType}`);
  console.log(`- إجمالي الأماكن الفريدة: ${allPlaces.length} (من ${rawCount} عنصر)`);
  console.log(`- عدد الملفات الجغرافية: ${manifest.tileCount}`);
  console.log(`- طابع زمن اللقطة: ${manifest.snapshotTimestamp}`);
  console.log(`- المجلد: ${outDir}`);
}

main().catch((err) => {
  console.error("فشل بناء الفهرس المحلي:", err.message);
  process.exitCode = 1;
});
