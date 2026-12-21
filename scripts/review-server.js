import crypto from "node:crypto";
import express from "express";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const ALLOWED_CATEGORIES = new Set([
  "restaurant", "cafe", "cafe_complex", "park", "cinema", "theater",
  "mall", "entertainment", "attraction", "sports",
]);
const ALLOWED_VISITABILITY = new Set(["public", "restricted", "unknown", "closed"]);
const CATEGORY_LABELS = {
  restaurant: "مطعم",
  cafe: "كافيه",
  cafe_complex: "مجمع كافيهات",
  park: "حديقة ومتنزه",
  cinema: "سينما",
  theater: "مسرح / مركز ثقافي",
  mall: "مركز تسوق",
  entertainment: "ترفيه",
  attraction: "معلم سياحي",
  sports: "رياضة",
};

function readJsonSafe(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmpPath, filePath);
}

function normalizeArabic(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();
}

function sanitizeHttpUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function fingerprintPlace(p) {
  return crypto
    .createHash("sha1")
    .update(JSON.stringify({
      id: p.id,
      name: p.name,
      name_ar: p.name_ar || null,
      name_en: p.name_en || null,
      lat: p.lat,
      lng: p.lng,
      category: p.category,
      osm_tags: p.osm_tags || {},
      wikidata: p.wikidata || null,
      wikipedia: p.wikipedia || null,
    }))
    .digest("hex")
    .slice(0, 12);
}

function loadGovernorates() {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "egypt-locations.js"), "utf8"), ctx);
  return ctx.window.WTPEgyptLocations?.GOVERNORATES || [];
}

function detectGovernorate(place, governorates) {
  for (const gov of governorates) {
    const [s, w, n, e] = gov.bbox;
    if (place.lat >= s && place.lat <= n && place.lng >= w && place.lng <= e) {
      return gov.name;
    }
  }
  return "غير محدد";
}

function loadLocalPlacesMap(tilesDir) {
  const map = new Map();
  if (!existsSync(tilesDir)) return map;
  for (const file of readdirSync(tilesDir).sort()) {
    if (!file.endsWith(".json")) continue;
    const json = readJsonSafe(path.join(tilesDir, file), { places: [] });
    for (const p of json.places || []) {
      if (p?.id && !map.has(p.id)) {
        map.set(p.id, p);
      }
    }
  }
  return map;
}

function buildGoogleMapsUrl(place) {
  const parts = [place.name];
  if (typeof place.lat === "number" && typeof place.lng === "number") {
    parts.push(`${place.lat.toFixed(6)},${place.lng.toFixed(6)}`);
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.filter(Boolean).join(" "))}`;
}

function classifyUiStatus(review) {
  if (!review) return "pending";
  const st = review.status || review.decision;
  if (st === "verified" || st === "approved" || st === "limited_data") return "approved";
  if (st === "excluded" || st === "exclude_from_outings") return "rejected";
  return "pending";
}

function priorityRank(priority) {
  return { conflict: 0, popular: 1, famous_hidden: 2, other: 3, normal: 4 }[priority] ?? 3;
}

export function createReviewApp(options = {}) {
  const reviewsPath = options.reviewsPath || path.join(ROOT, "data", "place-reviews.json");
  const queuePath = options.queuePath || path.join(ROOT, "data", "review-queue.json");
  const tilesDir = options.tilesDir || path.join(ROOT, "data", "local", "tiles");
  const dashboardHtmlPath = options.dashboardHtmlPath || path.join(ROOT, "tools", "review-dashboard.html");

  const governorates = loadGovernorates();
  const localPlacesById = loadLocalPlacesMap(tilesDir);

  function loadState() {
    const reviewsDoc = readJsonSafe(reviewsPath, { version: 2, updatedAt: null, notes: "", reviews: {} });
    const queueDoc = readJsonSafe(queuePath, { items: [] });
    const reviews = reviewsDoc.reviews && typeof reviewsDoc.reviews === "object" ? reviewsDoc.reviews : {};
    const queueById = new Map((queueDoc.items || []).map((it) => [it.osmId, it]));

    const allIds = new Set([...queueById.keys(), ...Object.keys(reviews)]);
    const items = [];
    for (const osmId of allIds) {
      const orig = localPlacesById.get(osmId) || null;
      const qItem = queueById.get(osmId) || null;
      const rev = reviews[osmId] || null;
      const lat = orig ? orig.lat : qItem?.lat ?? null;
      const lng = orig ? orig.lng : qItem?.lng ?? null;
      const name = orig ? orig.name : rev?.name || qItem?.name || osmId;
      const nameEn = orig?.name_en || qItem?.name_en || null;
      const category = rev?.confirmedCategory || orig?.category || qItem?.category || "attraction";
      const governorate = rev?.governorate || qItem?.governorate || (orig ? detectGovernorate(orig, governorates) : "غير محدد");
      const uiStatus = classifyUiStatus(rev);
      const priority = rev?.priority || qItem?.priority || "other";
      const reason = rev?.reason || qItem?.reason || "يحتاج مراجعة يدوية";
      const decisionSource = rev?.decisionSource || null;
      const osmUrl = orig?.osm_url || qItem?.osmUrl || `https://www.openstreetmap.org/${osmId}`;
      const googleMapsUrl = buildGoogleMapsUrl({ name, lat, lng });

      items.push({
        osmId,
        name,
        nameEn,
        category,
        categoryLabel: CATEGORY_LABELS[category] || category,
        originalCategory: orig?.category || qItem?.category || category,
        governorate,
        lat,
        lng,
        address: orig?.address || null,
        osmTags: orig?.osm_tags || {},
        priority,
        status: uiStatus,
        rawStatus: rev?.status || rev?.decision || "needs_review",
        decisionSource,
        isHumanReviewed: decisionSource === "human",
        visitability: rev?.visitability || "unknown",
        parentPlaceName: rev?.parentPlaceName || null,
        reason,
        evidenceSource: rev?.evidenceSource || null,
        evidenceLinks: Array.isArray(rev?.evidenceLinks) ? rev.evidenceLinks : [],
        reviewedAt: rev?.evidenceCheckedAt || rev?.reviewedAt || null,
        osmUrl,
        googleMapsUrl,
      });
    }

    items.sort(
      (a, b) =>
        (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) ||
        priorityRank(a.priority) - priorityRank(b.priority) ||
        a.governorate.localeCompare(b.governorate, "ar") ||
        a.name.localeCompare(b.name, "ar"),
    );

    const summary = {
      total: items.length,
      pending: items.filter((i) => i.status === "pending").length,
      approved: items.filter((i) => i.status === "approved").length,
      rejected: items.filter((i) => i.status === "rejected").length,
      human: items.filter((i) => i.isHumanReviewed).length,
      totalLocalPlaces: localPlacesById.size,
      governorateCount: governorates.length,
    };

    return { reviewsDoc, queueDoc, items, summary };
  }

  function syncQueueFile(queueDoc, reviews) {
    if (!existsSync(path.dirname(queuePath))) return;
    const queueById = new Map((queueDoc.items || []).map((it) => [it.osmId, it]));
    const unresolved = [];
    const seen = new Set();

    // Keep unresolved existing queue items
    for (const item of queueDoc.items || []) {
      const rev = reviews[item.osmId];
      if (classifyUiStatus(rev) === "pending") {
        unresolved.push({
          ...item,
          reason: rev?.reason || item.reason,
          priority: rev?.priority || item.priority || "other",
        });
        seen.add(item.osmId);
      }
    }
    // Add any place explicitly returned to review by a human
    for (const [osmId, rev] of Object.entries(reviews)) {
      if (seen.has(osmId)) continue;
      if (classifyUiStatus(rev) === "pending") {
        const orig = localPlacesById.get(osmId);
        const existingQ = queueById.get(osmId);
        unresolved.push({
          osmId,
          name: orig?.name || rev.name || existingQ?.name || osmId,
          name_en: orig?.name_en || existingQ?.name_en || null,
          category: orig?.category || existingQ?.category || "attraction",
          governorate: rev.governorate || (orig ? detectGovernorate(orig, governorates) : "غير محدد"),
          lat: orig?.lat ?? existingQ?.lat ?? null,
          lng: orig?.lng ?? existingQ?.lng ?? null,
          priority: rev.priority || "conflict",
          reason: rev.reason || "مُرجع للمراجعة البشرية",
          osmUrl: orig?.osm_url || `https://www.openstreetmap.org/${osmId}`,
          googleMapsReviewUrl: buildGoogleMapsUrl({ name: orig?.name || rev.name || osmId, lat: orig?.lat, lng: orig?.lng }),
        });
      }
    }

    unresolved.sort(
      (a, b) =>
        priorityRank(a.priority) - priorityRank(b.priority) ||
        String(a.governorate || "").localeCompare(String(b.governorate || ""), "ar"),
    );

    writeJsonAtomic(queuePath, {
      generatedAt: new Date().toISOString(),
      totalUnresolved: unresolved.length,
      priorityOrder: ["conflict", "popular", "famous_hidden", "other"],
      items: unresolved,
    });
  }

  const app = express();
  app.use(express.json({ limit: "256kb" }));

  // Local-only safety check
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get("/", (_req, res) => {
    if (!existsSync(dashboardHtmlPath)) {
      res.status(500).send("تعذر العثور على ملف واجهة المراجعة tools/review-dashboard.html");
      return;
    }
    res.sendFile(dashboardHtmlPath);
  });

  app.get("/api/meta", (_req, res) => {
    const { summary } = loadState();
    res.json({
      summary,
      governorates: governorates.map((g) => g.name),
      categories: Object.entries(CATEGORY_LABELS).map(([id, label]) => ({ id, label })),
      reviewsFile: path.relative(ROOT, reviewsPath),
    });
  });

  app.get("/api/places", (req, res) => {
    const { items, summary } = loadState();
    const q = normalizeArabic(req.query.q || "");
    const statusFilter = String(req.query.status || "all");
    const govFilter = String(req.query.gov || "all");
    const catFilter = String(req.query.category || "all");
    const prioFilter = String(req.query.priority || "all");

    const filtered = items.filter((item) => {
      if (statusFilter === "human" && !item.isHumanReviewed) return false;
      if (["pending", "approved", "rejected"].includes(statusFilter) && item.status !== statusFilter) return false;
      if (govFilter !== "all" && item.governorate !== govFilter) return false;
      if (catFilter !== "all" && item.category !== catFilter && item.originalCategory !== catFilter) return false;
      if (prioFilter !== "all" && item.priority !== prioFilter) return false;
      if (!q) return true;
      const haystack = normalizeArabic([
        item.name, item.nameEn, item.osmId, item.governorate,
        item.categoryLabel, item.reason, item.evidenceSource, item.address,
      ].filter(Boolean).join(" "));
      return haystack.includes(q);
    });

    res.json({
      summary,
      totalFiltered: filtered.length,
      items: filtered,
      governorates: governorates.map((g) => g.name),
      categories: Object.entries(CATEGORY_LABELS).map(([id, label]) => ({ id, label })),
    });
  });

  app.post("/api/review", (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const osmId = String(body.osmId || "").trim();
    const action = String(body.action || "").trim();
    const reason = String(body.reason || "").trim();
    const evidenceSource = String(body.evidenceSource || "").trim();
    const evidenceUrlRaw = String(body.evidenceUrl || "").trim();
    const confirmedCategoryRaw = String(body.confirmedCategory || "").trim();
    const visitabilityRaw = String(body.visitability || "").trim();

    if (!/^(node|way|relation)\/\d+$/.test(osmId)) {
      res.status(400).json({ error: "معرّف OSM غير صالح." });
      return;
    }
    if (!["approve", "reject", "needs_review"].includes(action)) {
      res.status(400).json({ error: "الإجراء المطلوب غير صالح (approve / reject / needs_review)." });
      return;
    }
    if (reason.length < 3) {
      res.status(400).json({ error: "يرجى كتابة سبب واضح للقرار (3 أحرف على الأقل)." });
      return;
    }
    if (action === "approve" && evidenceSource.length < 3) {
      res.status(400).json({ error: "مصدر الدليل إلزامي عند قبول المكان وإظهاره." });
      return;
    }

    let safeEvidenceUrl = null;
    if (evidenceUrlRaw) {
      safeEvidenceUrl = sanitizeHttpUrl(evidenceUrlRaw);
      if (!safeEvidenceUrl) {
        res.status(400).json({ error: "رابط الدليل غير صالح (يجب أن يبدأ بـ http:// أو https://)." });
        return;
      }
    }

    const orig = localPlacesById.get(osmId);
    const { reviewsDoc, queueDoc } = loadState();
    const existing = reviewsDoc.reviews?.[osmId] || null;
    if (!orig && !existing) {
      res.status(404).json({ error: "هذا المعرّف غير موجود في البيانات المحلية — لا يمكن اختراع مكان جديد." });
      return;
    }

    const confirmedCategory =
      confirmedCategoryRaw && ALLOWED_CATEGORIES.has(confirmedCategoryRaw)
        ? confirmedCategoryRaw
        : existing?.confirmedCategory || null;
    const visitability =
      visitabilityRaw && ALLOWED_VISITABILITY.has(visitabilityRaw)
        ? visitabilityRaw
        : action === "reject"
          ? "closed"
          : action === "approve"
            ? existing?.visitability === "closed" ? "public" : existing?.visitability || "public"
            : "unknown";

    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const osmUrl = orig?.osm_url || `https://www.openstreetmap.org/${osmId}`;
    const links = [{ label: `OpenStreetMap: ${osmId}`, url: osmUrl }];
    if (safeEvidenceUrl) links.unshift({ label: "دليل المراجعة البشرية", url: safeEvidenceUrl });

    const status = action === "approve" ? "verified" : action === "reject" ? "excluded" : "needs_review";
    const decision = action === "approve" ? "approved" : action === "reject" ? "exclude_from_outings" : "needs_review";

    // NEVER invent or overwrite original name/coordinates — keep them strictly from local OSM record
    const record = {
      osmId,
      name: orig ? orig.name : existing.name,
      governorate: orig ? detectGovernorate(orig, governorates) : existing?.governorate || "غير محدد",
      status,
      decision,
      visitability,
      parentPlaceId: existing?.parentPlaceId || null,
      parentPlaceName: existing?.parentPlaceName || null,
      confirmedCategory: action === "approve" ? confirmedCategory : null,
      reason,
      evidenceSource: evidenceSource || existing?.evidenceSource || "مراجعة يدوية محلية",
      evidenceLinks: links,
      sourceType: "human-manual-review",
      evidenceCheckedAt: today,
      reviewedAt: today,
      relevance: {
        location: action === "approve" ? "matched" : action === "reject" ? "excluded" : "conflict",
        category: action === "approve" ? "matched" : action === "reject" ? "excluded" : "unconfirmed",
      },
      decisionSource: "human",
      priority: action === "needs_review" ? "conflict" : "normal",
      fingerprint: orig ? fingerprintPlace(orig) : existing?.fingerprint || null,
    };

    const nextReviewsDoc = {
      version: 2,
      updatedAt: nowIso,
      notes: reviewsDoc.notes || "سجل مراجعة موثّق بالأدلة يفصل بين القرارات الآلية (automated) والقرارات البشرية (human). للقرارات البشرية الأولوية المطلقة.",
      reviews: {
        ...(reviewsDoc.reviews || {}),
        [osmId]: record,
      },
    };

    writeJsonAtomic(reviewsPath, nextReviewsDoc);
    if (options.syncQueue !== false) {
      syncQueueFile(queueDoc, nextReviewsDoc.reviews);
    }

    const updated = loadState();
    const updatedItem = updated.items.find((i) => i.osmId === osmId) || null;
    res.json({
      ok: true,
      message: "تم حفظ القرار البشري بنجاح في data/place-reviews.json",
      item: updatedItem,
      summary: updated.summary,
    });
  });

  return app;
}

export function startReviewServer({ host = "127.0.0.1", port = Number(process.env.REVIEW_PORT) || 4173, ...opts } = {}) {
  const app = createReviewApp(opts);
  return new Promise((resolve) => {
    const server = app.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      const url = `http://${host}:${actualPort}`;
      console.log(`لوحة المراجعة اليدوية المحلية تعمل على: ${url}`);
      console.log("تحفظ القرارات مباشرة في data/place-reviews.json (decisionSource: human) — للإيقاف اضغط Ctrl+C");
      console.log("لنشر القرارات على الموقع بعد الانتهاء: شغّل npm run build ثم أعد النشر.");
      resolve({ server, url, port: actualPort });
    });
  });
}

// Only start HTTP listener when executed directly via `npm run review` / `node scripts/review-server.js`
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startReviewServer();
}
