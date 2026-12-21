// Shared helpers for the verification-only source snapshots.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export async function siteBounds() {
  globalThis.window ??= {};
  await import("../js/egypt-locations.js");
  return window.WTPEgyptLocations.GOVERNORATES
    .map(({ id, bbox: [south, west, north, east] }) => ({
      id, osm: [south, west, north, east], overture: [west, south, east, north],
    }));
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function normalizeName(value) {
  return String(value || "").normalize("NFKC").toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function namesOf(place) {
  return [...new Set([place.name, place.name_ar, place.name_en, ...(Array.isArray(place.names) ? place.names : [])]
    .filter(v => typeof v === "string" && v.trim()).map(normalizeName).filter(Boolean))];
}

export function similarity(a, b) {
  const x = Array.from(a), y = Array.from(b);
  if (!x.length || !y.length) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return 1 - row[y.length] / Math.max(x.length, y.length);
}

export function distanceMeters(a, b) {
  const rad = n => n * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function coordinates(place) {
  const lat = place.lat, lon = place.lon ?? place.lng;
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { lat, lon } : null;
}

export function hasValue(value) {
  return value !== null && value !== undefined &&
    (typeof value !== "string" || Boolean(value.trim())) &&
    (!Array.isArray(value) || value.length > 0);
}
