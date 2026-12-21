import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createEngine() {
  const verificationIdx = JSON.parse(readFileSync(path.join(ROOT, "data", "osm-verification.json"), "utf8"));
  const reviewsFile = path.join(ROOT, "data", "place-reviews.json");
  const reviewsData = existsSync(reviewsFile) ? JSON.parse(readFileSync(reviewsFile, "utf8")) : { reviews: {} };
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };

  const context = {
    window: {},
    document: { currentScript: { src: "https://audit.local/js/overpass.js" } },
    navigator: { onLine: true },
    URL,
    URLSearchParams,
    Headers,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    localStorage: storage,
    sessionStorage: storage,
    fetch: async (url) => {
      const s = String(url);
      if (s.endsWith("osm-verification.json")) {
        return { ok: true, status: 200, json: async () => verificationIdx };
      }
      if (s.endsWith("place-reviews.json")) {
        return { ok: true, status: 200, json: async () => reviewsData };
      }
      throw new Error(`Unexpected fetch in audit: ${s}`);
    },
  };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "overpass.js"), "utf8"), context);
  return {
    api: context.window.WTPOverpass,
    reviews: reviewsData.reviews || {},
  };
}

function loadAllLocalPlaces() {
  const tilesDir = path.join(ROOT, "data", "local", "tiles");
  const seen = new Set();
  const places = [];
  let totalTileEntries = 0;
  let tileCount = 0;
  for (const file of readdirSync(tilesDir).sort()) {
    if (!file.endsWith(".json")) continue;
    tileCount++;
    const json = JSON.parse(readFileSync(path.join(tilesDir, file), "utf8"));
    for (const p of json.places || []) {
      totalTileEntries++;
      if (!p?.id || seen.has(p.id)) continue;
      seen.add(p.id);
      places.push(p);
    }
  }
  return { places, totalTileEntries, tileCount };
}

function legacyWouldHide(p) {
  const t = p.osm_tags || {};
  const nameText = [p.name, p.name_ar, p.name_en].filter(Boolean).join(" ");
  if (p.id === "node/7820448185" || p.id === "node/13893200002") return true;
  if (p.access_private || t.access === "private" || t.access === "no") return true;
  if (/(للبيع|للإيجار|عقارات|انهيا\s*ر\s*عقار|abandoned|مهجور)/i.test(nameText)) return true;
  if (/^(شارع|ش\.|حارة|زقاق)\s+/i.test(p.name || "") && (p.category === "attraction" || p.category === "park")) return true;
  if (p.category === "attraction" && t.tourism !== "museum" && !t.museum && p.subcategory !== "متحف") {
    const hasStrong = Boolean(
      t.operator === "Bibliotheca Alexandrina" ||
      t["operator:type"] === "public" ||
      p.wikidata || p.wikipedia || p.opening_hours || t.fee,
    );
    if (!hasStrong && p.subcategory !== "إطلالة") return true;
  }
  return false;
}

async function main() {
  const { api, reviews } = createEngine();
  const { places: rawPlaces, totalTileEntries, tileCount } = loadAllLocalPlaces();
  const evaluated = await api.applySourceVerification(rawPlaces);

  const verified = evaluated.filter((p) => p.quality?.status === "verified");
  const limitedData = evaluated.filter((p) => p.quality?.status === "limited_data");
  const suitable = evaluated.filter((p) => p.quality?.suitableForOuting);
  const needsReview = evaluated.filter((p) => p.quality?.status === "needs_review");
  const excluded = evaluated.filter((p) => p.quality?.status === "excluded");
  const categoryConflicts = evaluated.filter((p) => p.quality?.conflicts?.some((c) => c.type === "category"));
  const locationConflicts = evaluated.filter(
    (p) =>
      p.quality?.conflicts?.some((c) => c.type === "location" || c.type === "address") ||
      (p.quality?.review?.status === "needs_review" && /موقع|google maps/i.test(p.quality?.review?.reason || "")),
  );
  const automatedReviews = Object.values(reviews).filter((r) => r.decisionSource === "automated").length;
  const humanReviews = Object.values(reviews).filter((r) => r.decisionSource === "human").length;

  const legacyHidden = evaluated.filter(legacyWouldHide);
  const recovered = legacyHidden.filter((p) => p.quality?.suitableForOuting).length;
  const stillHidden = legacyHidden.length - recovered;

  const visitCounts = { public: 0, restricted: 0, unknown: 0, closed: 0 };
  for (const p of evaluated) {
    const vs = p.quality?.visitability?.status;
    if (vs && vs in visitCounts) visitCounts[vs]++;
  }

  console.log("=== تقرير جودة الأماكن الشامل (محافظات مصر الـ27 — دون حذف أي سجل أصلي) ===");
  console.log(JSON.stringify({
    "عدد المربعات الجغرافية": tileCount,
    "إجمالي السجلات داخل المربعات الجغرافية": totalTileEntries,
    "إجمالي الأماكن الفريدة": evaluated.length,
    "موثّقة (verified)": verified.length,
    "بيانات محدودة (limited_data)": limitedData.length,
    "ظاهرة افتراضيًا (verified + limited_data)": suitable.length,
    "تظهر مع فلتر الموثّقة فقط": verified.length,
    "تحتاج مراجعة (مخفية افتراضيًا)": needsReview.length,
    "مستبعدة (excluded)": excluded.length,
    "تعارضات التصنيف": categoryConflicts.length,
    "تعارضات/بلاغات الموقع": locationConflicts.length,
    "حالات حُسمت/سُجلت آليًا": automatedReviews,
    "حالات مسجّلة ببلاغ بشري": humanReviews,
    "المتبقية للمراجعة البشرية": needsReview.length,
    "حالة الزيارة المستقلة": visitCounts,
  }, null, 2));

  console.log("\n=== مقارنة قبل وبعد تطبيق القواعد ===");
  console.log(JSON.stringify({
    "قبل: مخفية بالقاعدة القديمة (تشمل الحجب الجماعي للمعالم)": legacyHidden.length,
    "بعد: أماكن استُعيد ظهورها": recovered,
    "بعد: أماكن بقيت مخفية (مراجعة أو مستبعدة)": stillHidden,
    "قبل: الظاهرة افتراضيًا مع تفعيل verifiedOnly": 2084,
    "بعد: الظاهرة افتراضيًا بدون إخفاء بيانات ناقصة": suitable.length,
  }, null, 2));

  const examples = [
    "way/46771451",
    "node/11341554069",
    "node/13602496423",
    "node/7820448185",
    "node/13893200002",
    "node/13337968891",
    "way/556429401",
  ];
  console.log("\n=== فحص الأمثلة المرجعية وأمثلة المنتزه ===");
  console.log(JSON.stringify(examples.map((id) => {
    const p = evaluated.find((x) => x.id === id);
    if (!p) return { id, found: false };
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      status: p.quality.status,
      statusLabel: p.quality.statusLabel,
      suitable: p.quality.suitableForOuting,
      visitability: p.quality.visitability.status,
      parentPlaceName: p.quality.parentPlaceName,
      completeness: `${p.quality.dataCompleteness.score}/${p.quality.dataCompleteness.maxScore}`,
      existence: p.quality.existenceConfidence.label,
      location: p.quality.locationConfidence.label,
      categoryConf: p.quality.categoryConfidence.label,
      decisionSource: p.quality.review?.decisionSource || "rule",
      evidence: p.quality.review?.evidenceSource || p.osm_url,
    };
  }), null, 2));

  const sample = [
    ...excluded.slice(0, 6),
    ...needsReview.slice(0, 6),
    ...verified.filter((p) => p.quality?.review?.sourceType || p.quality?.parentPlaceName).slice(0, 4),
    ...limitedData.filter((p) => p.category === "attraction").slice(0, 4),
  ].slice(0, 20);

  console.log("\n=== عينة 20 مكانًا مع القرار والسبب والدليل ===");
  console.log(JSON.stringify(sample.map((p) => ({
    id: p.id,
    name: p.name,
    status: p.quality.status,
    visitability: p.quality.visitability.status,
    reason: p.quality.outingSuitability.reasons[0] || "—",
    evidence: p.quality.review?.evidenceSource || p.osm_url,
  })), null, 2));
}

main().catch((err) => {
  console.error("فشل تقرير جودة الأماكن:", err.message);
  process.exitCode = 1;
});
