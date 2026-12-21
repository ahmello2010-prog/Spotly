import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { hasValue, readJson, siteBounds, writeJson } from "./place-sources.js";

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("الاستخدام: node scripts/import-osm-pbf.js path/to/egypt.osm.pbf");
  globalThis.window ??= {};
  await import("../js/overpass.js");
  const api = window.WTPOverpass;
  const bounds = (await siteBounds()).map(b => b.osm);
  const reader = fileURLToPath(new URL("./read-osm-pbf.py", import.meta.url));
  const child = spawn(process.env.PYTHON || "python", [reader, path, JSON.stringify(bounds)], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const completed = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(new Error("فشل قارئ PBF: " + code)));
  });
  // Attach a rejection handler immediately while stdout is being consumed.
  completed.catch(() => {});
  const places = new Map();
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    const el = JSON.parse(line);
    const id = el.type + "/" + el.id;
    const tags = el.tags || {};
    places.set(id, api.normalizeElement(el, null) || {
      id, name: tags.name || tags["name:ar"] || tags["name:en"] || null,
      name_ar: tags["name:ar"] || tags["name:arz"] || null, name_en: tags["name:en"] || null,
      lat: el.lat ?? el.center?.lat ?? null, lon: el.lon ?? el.center?.lon ?? null,
      phone: tags.phone || null, website: tags.website || null, osmTags: tags,
      verification: api.evaluateVerification(tags),
    });
  }
  await completed;
  // Keep earlier records and fill empty fields from the previous snapshot.
  let previous = [];
  try { previous = await readJson("data/osm-places.json"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const old of previous) {
    const current = places.get(old.id);
    if (!current) places.set(old.id, old);
    else for (const [key, value] of Object.entries(old)) {
      if (!hasValue(current[key]) && hasValue(value)) current[key] = value;
    }
  }
  await writeJson("data/osm-places.json", [...places.values()]);
  console.log("سجلات OSM المحفوظة:", places.size);
}

main().catch(error => {
  console.error("تعذر استيراد OSM:", error.message);
  process.exitCode = 1;
});
