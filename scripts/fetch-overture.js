import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { readJson, siteBounds, writeJson } from "./place-sources.js";

const run = promisify(execFile);

function objectValue(value) {
  if (typeof value !== "string") return value || {};
  try { return JSON.parse(value); } catch { return {}; }
}

function firstText(value) {
  const values = Array.isArray(value) ? value : [value];
  return values.find(v => typeof v === "string" && v.trim())?.trim() || null;
}

function toPlace(feature) {
  const p = feature.properties || {};
  const names = objectValue(p.names);
  const taxonomy = objectValue(p.taxonomy);
  const common = objectValue(names.common);
  const rules = Array.isArray(names.rules) ? names.rules : [];
  const languageName = language => firstText(common[language]) ||
    rules.find(rule => String(rule.language || "").split("-")[0] === language && firstText(rule.value))?.value || null;
  const primary = firstText(names.primary) || firstText(p.name);
  const [lon, lat] = feature.geometry?.type === "Point" ? feature.geometry.coordinates : [];
  return {
    id: feature.id || p.id || null,
    name: primary,
    name_ar: languageName("ar") || (primary && /[\u0600-\u06FF]/.test(primary) ? primary : null),
    name_en: languageName("en"),
    category: firstText(p.basic_category) || firstText(taxonomy.primary) ||
      firstText(objectValue(p.categories).primary),
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    phone: firstText(p.phones) || firstText(p.phone),
    website: firstText(p.websites) || firstText(p.website),
    confidence: Number.isFinite(p.confidence) ? p.confidence : null,
  };
}

async function main() {
  const cacheArg = process.argv.indexOf("--cache-dir");
  if (cacheArg >= 0 && !process.argv[cacheArg + 1]) throw new Error("مسار مطلوب بعد --cache-dir");
  const cacheDir = cacheArg >= 0 ? process.argv[cacheArg + 1] : null;
  const dir = cacheDir || await mkdtemp(join(tmpdir(), "wtp-overture-"));
  await mkdir(dir, { recursive: true });
  const places = [], ids = new Set();
  try {
    for (const bounds of await siteBounds()) {
      const output = join(dir, bounds.id + ".geojson");
      const args = ["download", "--bbox=" + bounds.overture.join(","), "--type=place", "-f", "geojson", "-o", output];
      console.log("تنزيل Overture", bounds.id, bounds.overture.join(","));
      let cached = false;
      if (cacheDir) {
        try { await access(output); cached = true; } catch {}
      }
      if (!cached) await run("overturemaps", args, { maxBuffer: 10 * 1024 * 1024 });
      const data = await readJson(output);
      if (!Array.isArray(data.features)) throw new Error("استجابة GeoJSON غير صالحة");
      for (const feature of data.features) {
        const place = toPlace(feature);
        // Site bounds overlap. The same Overture ID is one record.
        if (place.id && ids.has(place.id)) continue;
        if (place.id) ids.add(place.id);
        places.push(place);
      }
    }
    // Preserve records from earlier downloads that are absent in this release.
    let previous = [];
    try { previous = await readJson("data/overture-places.json"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    for (const place of previous) {
      if (!place.id || !ids.has(place.id)) {
        places.push(place);
        if (place.id) ids.add(place.id);
      }
    }
    await writeJson("data/overture-places.json", places);
    console.log("عدد سجلات Overture المحفوظة:", places.length);
  } finally {
    if (!cacheDir) await rm(dir, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error.code === "ENOENT"
    ? "أداة overturemaps غير متاحة. ثبّتها باستخدام python -m pip install overturemaps."
    : "تعذر تنزيل Overture:", error.message);
  process.exitCode = 1;
});
