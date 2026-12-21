// Run the same query and processing code used by the browser.
import { readFile } from "node:fs/promises";
globalThis.window = {};
await import("../js/overpass.js");
const { buildOverpassQuery, postOverpass, processElements } = window.WTPOverpass;

const args = process.argv.slice(2);
const fileIndex = args.indexOf("--osm-file");
const osmFile = fileIndex < 0 ? null : args.splice(fileIndex, 2)[1];
const [lat = 30.0444, lng = 31.2357, radiusKm = 5] = args.map(Number);
if (![lat, lng, radiusKm].every(Number.isFinite) ||
    Math.abs(lat) > 90 || Math.abs(lng) > 180 || radiusKm <= 0) {
  console.error("الاستخدام: node scripts/verify-places.js [lat lng radiusKm]");
  process.exit(1);
}

// Read an OSM XML map extract when explicitly supplied. This mode filters
// candidates locally and does not issue an Overpass request.
function readOsmElements(xml) {
  const decode = value => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    if (entity.startsWith("#x")) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(Number(entity.slice(1)));
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[entity];
  });
  const attrs = text => Object.fromEntries(
    [...text.matchAll(/([\w:]+)="([^"]*)"/g)].map(m => [m[1], decode(m[2])]));
  const elements = [];
  for (const match of xml.matchAll(/<(node|way|relation)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g)) {
    const [, type, attributes, body = ""] = match;
    const a = attrs(attributes);
    const tags = Object.fromEntries([...body.matchAll(/<tag\b([^>]*?)\/>/g)]
      .map(m => attrs(m[1])).map(t => [t.k, t.v]));
    const refs = [...body.matchAll(/<(nd|member)\b([^>]*?)\/>/g)].map(m => {
      const r = attrs(m[2]);
      return (m[1] === "nd" ? "node" : r.type) + "/" + r.ref;
    });
    elements.push({ type, id: a.id, lat: a.lat === undefined ? undefined : Number(a.lat),
      lon: a.lon === undefined ? undefined : Number(a.lon), tags, refs });
  }
  const index = new Map(elements.map(e => [e.type + "/" + e.id, e]));
  function bounds(e, visited = new Set()) {
    const key = e.type + "/" + e.id;
    if (visited.has(key)) return [];
    visited.add(key);
    if (Number.isFinite(e.lat) && Number.isFinite(e.lon)) return [[e.lat, e.lon]];
    return e.refs.flatMap(ref => index.has(ref) ? bounds(index.get(ref), visited) : []);
  }
  const categories = {
    amenity: /^(restaurant|fast_food|cafe|cinema|theatre|arts_centre|concert_hall|music_venue|food_court|ice_cream|marketplace)$/,
    leisure: /^(park|garden|bowling_alley|escape_game|amusement_arcade|sports_centre|fitness_centre|swimming_pool|stadium|water_park|playground)$/,
    tourism: /^(theme_park|attraction|museum|viewpoint|zoo|aquarium)$/,
    shop: /^(mall|department_store|shopping_centre)$/,
    building: /^(theatre|retail|commercial)$/,
    historic: /^monument$/,
  };
  return elements.filter(e => Object.keys(categories).some(k => categories[k].test(e.tags[k] || ""))).map(e => {
    if (e.type !== "node") {
      const points = bounds(e);
      if (points.length) {
        const lats = points.map(p => p[0]), lons = points.map(p => p[1]);
        e.center = { lat: (Math.min(...lats) + Math.max(...lats)) / 2,
          lon: (Math.min(...lons) + Math.max(...lons)) / 2 };
      }
    }
    return e;
  });
}

try {
  if (fileIndex >= 0 && !osmFile) throw new Error("مسار ملف OSM مطلوب");
  const payload = osmFile
    ? { elements: readOsmElements(await readFile(osmFile, "utf8")) }
    : await postOverpass(buildOverpassQuery(lat, lng, radiusKm * 1000));
  if (osmFile) console.log("المصدر: ملف OSM XML محلي. الفئات فقط قبل المعالجة؛ تُصفّى الأسماء والإغلاقات محليًا:", osmFile);
  const { places, dropped } = processElements(payload.elements, { lat, lng });
  console.log("إجمالي المسترجع:", payload.elements.length);
  console.log("المحتفظ به:", places.length);
  console.log("المستبعد:", dropped.length);
  console.log("الموثق:", places.filter(p => p.verification.verified).length);
  const reasons = {};
  for (const item of dropped) reasons[item.reason] = (reasons[item.reason] || 0) + 1;
  console.log("أسباب الاستبعاد:", reasons);
  console.log("عينة من أول 20 مكانًا مستبعدًا:");
  const sample = osmFile
    ? [...dropped].sort((a, b) => Number(a.name === "بدون اسم") - Number(b.name === "بدون اسم"))
    : dropped;
  console.table(sample.slice(0, 20));
  console.log("جميع الأماكن المستبعدة وأسبابها:");
  for (const item of dropped) console.log(item.id, item.name, "—", item.reason);
} catch (error) {
  console.error("تعذر إكمال التقرير:", error.message);
  process.exitCode = 1;
}
