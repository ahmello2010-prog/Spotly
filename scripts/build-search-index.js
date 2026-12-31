import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isBannedCompanyMarketOrCenter } from "../lib/place-exclusions.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tileDir = path.join(root, "data/local/tiles");
const places = new Map();
function add(place) {
  if (!place?.id || !place.name || place.access_private || place.verification?.hardRejected ||
      place.quality?.suitableForOuting === false || ["excluded", "needs_review"].includes(place.quality?.status)) return;
  if (isBannedCompanyMarketOrCenter(place)) return;
  const keys = ["id", "name", "name_ar", "name_en", "aliases", "category", "subcategory", "cuisine",
    "address", "district", "city", "governorateName", "lat", "lng", "source", "coordinatesVerified"];
  places.set(place.id, Object.fromEntries(keys.filter(key => place[key] != null).map(key => [key, place[key]])));
}
for (const file of fs.readdirSync(tileDir).filter(name => name.endsWith(".json")).sort()) {
  const tile = JSON.parse(fs.readFileSync(path.join(tileDir, file), "utf8"));
  (tile.places || []).forEach(add);
}
const curated = JSON.parse(fs.readFileSync(path.join(root, "data/curated-places.json"), "utf8"));
(curated.places || []).forEach(add);
fs.writeFileSync(path.join(root, "data/search-index.json"), JSON.stringify({
  updatedAt: new Date().toISOString(), places: [...places.values()],
}));
console.log(`Indexed ${places.size} places`);
