import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  coordinates, distanceMeters, hasValue, namesOf, readJson, similarity, siteBounds, writeJson,
} from "./place-sources.js";

const MAX_DISTANCE = 120;
const MIN_SIMILARITY = 0.85;

function scoreNames(a, b) {
  let best = 0;
  for (const x of namesOf(a)) for (const y of namesOf(b)) best = Math.max(best, similarity(x, y));
  return best;
}

export function matchPlaces(osm, overture) {
  // Index nearby Overture points to avoid comparing every pair in the city.
  const cell = 0.002;
  const grid = new Map();
  const key = (lat, lon) => Math.floor(lat / cell) + "," + Math.floor(lon / cell);
  overture.forEach((place, i) => {
    const point = coordinates(place);
    if (!point) return;
    const k = key(point.lat, point.lon);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const candidates = [];
  osm.forEach((place, i) => {
    const point = coordinates(place);
    if (!point) return;
    const latDelta = MAX_DISTANCE / 110000;
    const lonDelta = Math.min(180, latDelta / Math.max(0.000001, Math.cos(point.lat * Math.PI / 180)));
    const y0 = Math.floor((point.lat - latDelta) / cell), y1 = Math.floor((point.lat + latDelta) / cell);
    const x0 = Math.floor((point.lon - lonDelta) / cell), x1 = Math.floor((point.lon + lonDelta) / cell);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      for (const j of grid.get(y + "," + x) || []) {
        const distance = distanceMeters(point, coordinates(overture[j]));
        if (distance > MAX_DISTANCE) continue;
        const nameScore = scoreNames(place, overture[j]);
        if (nameScore >= MIN_SIMILARITY) candidates.push({ i, j, distance, nameScore });
      }
    }
  });
  // Prefer the strongest name match, then the nearest point, one-to-one.
  candidates.sort((a, b) => b.nameScore - a.nameScore || a.distance - b.distance || a.i - b.i || a.j - b.j);
  const pairs = new Map(), used = new Set();
  for (const candidate of candidates) {
    if (!pairs.has(candidate.i) && !used.has(candidate.j)) {
      pairs.set(candidate.i, candidate);
      used.add(candidate.j);
    }
  }
  const places = osm.map((place, i) => {
    const pair = pairs.get(i);
    if (!pair) return { ...place, matchSource: "osm-only", singleSource: true };
    const other = overture[pair.j];
    const merged = { ...place };
    // Fill missing place fields without replacing existing values or identifiers.
    for (const field of ["name", "name_ar", "name_en", "category", "phone", "website", "address", "opening_hours"]) {
      if (!hasValue(merged[field]) && hasValue(other[field])) merged[field] = other[field];
    }
    if (!coordinates(merged) && coordinates(other)) {
      merged.lat = other.lat;
      merged.lon = other.lon;
    }
    return {
      ...merged, matchSource: "both", singleSource: false, overtureId: other.id ?? null,
      overtureConfidence: other.confidence ?? null,
      matchDetails: { nameSimilarity: pair.nameScore, distanceMeters: Math.round(pair.distance) },
      verification: {
        ...place.verification, verified: true, level: "high", label: "موثّق من المصدرين",
        reasons: [...(Array.isArray(place.verification?.reasons) ? place.verification.reasons : []), "مطابقة Overture"],
      },
    };
  });
  overture.forEach((place, j) => {
    if (used.has(j)) return;
    places.push({
      ...place, source: "Overture", matchSource: "overture-only", singleSource: true,
      verification: { verified: false, score: place.confidence ?? null, scoreType: "overture-confidence" },
    });
  });
  return places;
}

async function fetchOsmSnapshot(path) {
  globalThis.window ??= {};
  await import("../js/overpass.js");
  const api = window.WTPOverpass;
  const places = [], ids = new Set();
  for (const bounds of await siteBounds()) {
    const query = api.buildOverpassQuery(0, 0, 1)
      .replace(/\(around:[^)]+\)/g, "(" + bounds.osm.join(",") + ")");
    console.log("جلب OSM", bounds.id);
    const { elements } = await api.postOverpass(query);
    for (const el of elements) {
      const id = el.type + "/" + el.id;
      // Overlapping bounding boxes can return the same OSM ID.
      if (ids.has(id)) continue;
      ids.add(id);
      const tags = el.tags || {};
      const normalized = api.normalizeElement(el, null);
      // Preserve even records the site cannot normalize.
      places.push(normalized || {
        id, name: tags.name || tags["name:ar"] || tags["name:en"] || null,
        name_ar: tags["name:ar"] || tags["name:arz"] || null, name_en: tags["name:en"] || null,
        lat: el.lat ?? el.center?.lat ?? null, lon: el.lon ?? el.center?.lon ?? null,
        phone: tags.phone || null, website: tags.website || null, osmTags: tags,
        verification: api.evaluateVerification(tags),
      });
    }
  }
  await writeJson(path, places);
  return places;
}

function option(args, flag, fallback) {
  const index = args.indexOf(flag);
  if (index < 0) return fallback;
  if (!args[index + 1] || args[index + 1].startsWith("--")) throw new Error("مسار مطلوب بعد " + flag);
  return args[index + 1];
}

async function main() {
  const args = process.argv.slice(2);
  const osmPath = option(args, "--osm-file", "data/osm-places.json");
  const overturePath = option(args, "--overture-file", "data/overture-places.json");
  const output = option(args, "--output", "data/matched-places.json");
  const indexPath = option(args, "--verification-index",
    args.includes("--osm-file") || args.includes("--overture-file") || args.includes("--output")
      ? null : "data/osm-verification.json");
  const destinations = [output, indexPath].filter(Boolean).map(path => resolve(path));
  if (new Set(destinations).size !== destinations.length ||
      [osmPath, overturePath].some(path => destinations.includes(resolve(path)))) {
    throw new Error("يجب أن يختلف ملف الناتج عن ملفات المصدر");
  }
  const overture = await readJson(overturePath);
  let osm;
  try {
    await access(osmPath);
    osm = await readJson(osmPath);
  } catch (error) {
    if (error.code !== "ENOENT" || args.includes("--osm-file")) throw error;
    osm = await fetchOsmSnapshot(osmPath);
  }
  osm = Array.isArray(osm) ? osm : osm.places;
  if (!Array.isArray(osm) || !Array.isArray(overture)) throw new Error("ملفات المصادر يجب أن تحتوي على مصفوفات أماكن");
  const places = matchPlaces(osm, overture);
  await writeJson(output, places);
  if (indexPath) {
    const index = Object.fromEntries(places.filter(p => p.matchSource === "both" && p.id)
      .map(p => [p.id, {
        name: p.name, name_ar: p.name_ar, name_en: p.name_en,
        lat: p.lat, lon: p.lon ?? p.lng, phone: p.phone, website: p.website,
        overtureId: p.overtureId,
      }]));
    await writeJson(indexPath, index);
  }
  const count = source => places.filter(p => p.matchSource === source).length;
  console.log("مطابق:", count("both"), "OSM فقط:", count("osm-only"), "Overture فقط:", count("overture-only"));
  console.log("عينة حتى 20 سجلًا من مصدر واحد:");
  const osmOnly = places.filter(p => p.matchSource === "osm-only");
  const overtureOnly = places.filter(p => p.matchSource === "overture-only");
  const sample = [...osmOnly.slice(0, 10), ...overtureOnly.slice(0, 10)];
  const chosen = new Set(sample);
  for (const p of [...osmOnly, ...overtureOnly]) {
    if (sample.length >= 20) break;
    if (!chosen.has(p)) { sample.push(p); chosen.add(p); }
  }
  console.table(sample.map(({ id, name, matchSource }) => ({ id, name, matchSource })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error("تعذرت المطابقة:", error.message);
    process.exitCode = 1;
  });
}
