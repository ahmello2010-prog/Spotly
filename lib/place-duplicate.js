import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { normalizeSearch } from "../js/search-matching.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const GENERIC_VENUE_WORDS = new Set([
  "كافيه",
  "كافية",
  "كافي",
  "قهوه",
  "قهوة",
  "مطعم",
  "مطاعم",
  "مول",
  "سنتر",
  "مجمع",
  "مركز",
  "حديقه",
  "حديقة",
  "منتزه",
  "متنزه",
  "نادي",
  "سينما",
  "مسرح",
  "فرع",
  "لاونج",
  "لونج",
  "cafe",
  "coffee",
  "restaurant",
  "rest",
  "mall",
  "center",
  "centre",
  "park",
  "club",
  "cinema",
  "theater",
  "theatre",
  "lounge",
  "bar",
  "grill",
  "kitchen",
  "house",
  "spot",
  "place",
  "branch",
]);

const ADDRESS_STOPWORDS = new Set([
  "شارع",
  "ش",
  "طريق",
  "محور",
  "ميدان",
  "م",
  "كورنيش",
  "عماره",
  "عمارة",
  "عقار",
  "برج",
  "فيلا",
  "قطعه",
  "قطعة",
  "بلوك",
  "دور",
  "الدور",
  "طابق",
  "شقه",
  "شقة",
  "محل",
  "مبني",
  "مبنى",
  "بوابه",
  "بوابة",
  "رقم",
  "حي",
  "مدينه",
  "مدينة",
  "منطقه",
  "منطقة",
  "محافظه",
  "محافظة",
  "قسم",
  "اول",
  "ثاني",
  "تاني",
  "بجوار",
  "بجانب",
  "امام",
  "خلف",
  "داخل",
  "قرب",
  "مصر",
  "egypt",
  "st",
  "street",
  "rd",
  "road",
  "ave",
  "avenue",
  "floor",
  "no",
]);

const CATEGORY_COMPATIBILITY = new Map([
  ["cafe", new Set(["cafe", "cafe_complex", "restaurant"])],
  ["cafe_complex", new Set(["cafe_complex", "cafe", "restaurant", "mall", "entertainment"])],
  ["restaurant", new Set(["restaurant", "cafe", "cafe_complex", "fast_food"])],
  ["fast_food", new Set(["fast_food", "restaurant", "cafe"])],
  ["mall", new Set(["mall", "cafe_complex", "entertainment"])],
  ["entertainment", new Set(["entertainment", "park", "sports", "attraction", "cinema", "theater", "mall", "cafe_complex"])],
  ["park", new Set(["park", "entertainment", "attraction", "sports"])],
  ["cinema", new Set(["cinema", "theater", "entertainment", "mall"])],
  ["theater", new Set(["theater", "cinema", "entertainment", "attraction"])],
  ["attraction", new Set(["attraction", "park", "entertainment", "theater"])],
  ["sports", new Set(["sports", "entertainment", "park"])],
]);

export function normalizeDuplicateText(value) {
  return normalizeSearch(
    String(value || "")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي"),
  );
}

function stripGenericWords(normText) {
  const tokens = String(normText || "").split(" ").filter(Boolean);
  const filtered = tokens.filter((t) => {
    const bare = t.startsWith("ال") && t.length > 4 ? t.slice(2) : t;
    return !GENERIC_VENUE_WORDS.has(t) && !GENERIC_VENUE_WORDS.has(bare);
  });
  return filtered.join(" ").trim();
}

function extractAddressTokens(text) {
  const norm = normalizeDuplicateText(text);
  if (!norm) return [];
  const words = norm.split(" ").filter(Boolean);
  const tokens = words.filter((w) => {
    if (w.length < 2 || ADDRESS_STOPWORDS.has(w)) return false;
    const bare = w.startsWith("ال") && w.length > 4 ? w.slice(2) : w;
    return !ADDRESS_STOPWORDS.has(bare);
  });
  return [...new Set(tokens)];
}

function extractNameTokens(text) {
  const norm = stripGenericWords(normalizeDuplicateText(text)) || normalizeDuplicateText(text);
  if (!norm) return [];
  const tokens = norm.split(" ").filter((t) => t.length >= 2);
  return [...new Set(tokens)];
}

export function normalizePhoneList(raw) {
  const text = String(raw || "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (!text.trim()) return [];
  const parts = text.split(/[,;/|\n]+/).map((p) => p.trim()).filter(Boolean);
  const results = new Set();

  for (const part of parts) {
    let digits = part.replace(/\D/g, "");
    if (!digits) continue;
    if (digits.startsWith("0020")) digits = digits.slice(4);
    else if (digits.startsWith("20") && digits.length >= 11) digits = digits.slice(2);

    if (/^1[0125]\d{8}$/.test(digits)) {
      digits = `0${digits}`;
    } else if (/^[23]\d{7,8}$/.test(digits)) {
      digits = `0${digits}`;
    }

    if (digits.length >= 5) {
      results.add(digits);
    }
  }
  return [...results];
}

const SOCIAL_ROOT_HOSTS = new Set([
  "facebook.com",
  "m.facebook.com",
  "fb.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "youtube.com",
  "linkedin.com",
  "maps.app.goo.gl",
  "goo.gl",
  "google.com",
]);

export function normalizeWebsiteKey(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  let parsed = null;
  try {
    parsed = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (!host || !host.includes(".")) return null;
  const cleanPath = parsed.pathname.replace(/\/+$/, "").toLowerCase();
  const isSocialRoot = SOCIAL_ROOT_HOSTS.has(host) && (!cleanPath || cleanPath === "/");
  if (isSocialRoot) return null;
  const fullKey = cleanPath ? `${host}${cleanPath}` : host;
  return {
    host,
    path: cleanPath,
    fullKey,
    hasSpecificPath: Boolean(cleanPath && cleanPath.length > 1),
  };
}

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const nLat1 = Number(lat1);
  const nLng1 = Number(lng1);
  const nLat2 = Number(lat2);
  const nLng2 = Number(lng2);
  if (![nLat1, nLng1, nLat2, nLng2].every(Number.isFinite)) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(nLat2 - nLat1);
  const dLng = toRad(nLng2 - nLng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(nLat1)) * Math.cos(toRad(nLat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function tokenOverlapScore(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return 0;
  const setB = new Set(tokensB);
  let matches = 0;
  for (const tok of tokensA) {
    const alt = tok.startsWith("ال") && tok.length > 4 ? tok.slice(2) : `ال${tok}`;
    if (setB.has(tok) || setB.has(alt)) {
      matches += 1;
      continue;
    }
    if (tok.length >= 4 && tokensB.some((b) => b.length >= 4 && (b.includes(tok) || tok.includes(b)))) {
      matches += 0.85;
    }
  }
  const unionSize = new Set([...tokensA, ...tokensB]).size || 1;
  const containment = matches / Math.min(tokensA.length, tokensB.length);
  const jaccard = matches / unionSize;
  return Math.max(jaccard, containment * 0.85);
}

function categoriesAreCompatible(catA, catB) {
  const a = String(catA || "").trim().toLowerCase();
  const b = String(catB || "").trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  return CATEGORY_COMPATIBILITY.get(a)?.has(b) || CATEGORY_COMPATIBILITY.get(b)?.has(a) || false;
}

export function buildPlaceCardUrl(place) {
  const id = String(place?.id || "").trim();
  if (!id) return "main.html";
  if (id.startsWith("spotly/") || id.startsWith("curated/")) {
    return `pages/place.html?id=${encodeURIComponent(id)}`;
  }
  return `pages/place.html?id=${encodeURIComponent(id)}&source=directory`;
}

export function loadRichPlacesCatalog(rootDir = ROOT_DIR) {
  const byId = new Map();

  const mergeEntry = (raw, sourceHint) => {
    if (!raw || typeof raw !== "object") return;
    const id = String(raw.id || "").trim();
    const name = String(raw.name || raw.name_ar || raw.name_en || "").trim();
    if (!id || !name) return;

    const existing = byId.get(id);
    const merged = existing
      ? {
          ...existing,
          ...raw,
          aliases: Array.isArray(raw.aliases) && raw.aliases.length ? raw.aliases : existing.aliases || [],
          phone: raw.phone || existing.phone || raw.osm_tags?.phone || raw.osm_tags?.["contact:phone"] || null,
          website: raw.website || existing.website || raw.osm_tags?.website || raw.osm_tags?.["contact:website"] || null,
          source: raw.source || existing.source || sourceHint,
        }
      : {
          ...raw,
          id,
          name,
          aliases: Array.isArray(raw.aliases) ? raw.aliases : [],
          phone: raw.phone || raw.osm_tags?.phone || raw.osm_tags?.["contact:phone"] || null,
          website: raw.website || raw.osm_tags?.website || raw.osm_tags?.["contact:website"] || null,
          source: raw.source || sourceHint,
        };
    byId.set(id, merged);
  };

  // 1. Curated places (including area-scoped curated entries without exact lat/lng)
  try {
    const curatedPath = path.join(rootDir, "data", "curated-places.json");
    if (fs.existsSync(curatedPath)) {
      const parsed = JSON.parse(fs.readFileSync(curatedPath, "utf8"));
      const curated = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.places) ? parsed.places : [];
      curated.forEach((p) => mergeEntry(p, "curated"));
    }
  } catch {
    // Ignore malformed curated file
  }

  // 2. Local tiles (contain complete phone, website, address, name_ar, name_en, tags)
  try {
    const tilesDir = path.join(rootDir, "data", "local", "tiles");
    if (fs.existsSync(tilesDir)) {
      const files = fs.readdirSync(tilesDir).filter((f) => f.endsWith(".json"));
      for (const file of files) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(tilesDir, file), "utf8"));
          const items = Array.isArray(parsed?.places) ? parsed.places : [];
          items.forEach((p) => mergeEntry(p, "directory"));
        } catch {
          // Skip broken tile
        }
      }
    }
  } catch {
    // Ignore missing tiles dir
  }

  // 3. Search index (for any summary fields like district/city/governorateName)
  try {
    const indexPath = path.join(rootDir, "data", "search-index.json");
    if (fs.existsSync(indexPath)) {
      const parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.places) ? parsed.places : [];
      items.forEach((p) => mergeEntry(p, "directory"));
    }
  } catch {
    // Ignore malformed search index
  }

  return [...byId.values()];
}

function evaluateNameMatch(submitted, candidate) {
  const subNorms = [submitted.nameAr, submitted.nameEn]
    .map(normalizeDuplicateText)
    .filter((v) => v.length >= 2);
  if (!subNorms.length) {
    return { exactPrimary: false, exactAlias: false, exactStripped: false, tokenScore: 0, containsStrong: false };
  }

  const subStripped = subNorms.map(stripGenericWords).filter((v) => v.length >= 3);
  const subTokens = [...new Set(subNorms.flatMap(extractNameTokens))];

  const parentNorm = normalizeDuplicateText(String(candidate.parentPlaceName || "").replace(/\([^)]*\)/g, " "));
  const candPrimaryNorms = [candidate.name, candidate.name_ar, candidate.name_en]
    .map(normalizeDuplicateText)
    .filter((v) => v.length >= 2);
  const candAliasNorms = (Array.isArray(candidate.aliases) ? candidate.aliases : [])
    .map(normalizeDuplicateText)
    .filter((v) => v.length >= 2 && v !== parentNorm && !candPrimaryNorms.includes(v));

  const candAllNorms = [...new Set([...candPrimaryNorms, ...candAliasNorms])];
  const candStripped = candPrimaryNorms.map(stripGenericWords).filter((v) => v.length >= 3);
  const candTokens = [...new Set(candPrimaryNorms.flatMap(extractNameTokens))];

  const exactPrimary = subNorms.some((s) => candPrimaryNorms.includes(s));
  const exactAlias = !exactPrimary && subNorms.some((s) => candAliasNorms.includes(s));
  const exactStripped =
    !exactPrimary &&
    subStripped.length > 0 &&
    subStripped.some((s) => candStripped.includes(s));

  let containsStrong = false;
  for (const s of subStripped.length ? subStripped : subNorms) {
    for (const c of candStripped.length ? candStripped : candAllNorms) {
      const shorter = Math.min(s.length, c.length);
      const longer = Math.max(s.length, c.length);
      if (shorter >= 5 && shorter / longer >= 0.6 && (s.includes(c) || c.includes(s))) {
        containsStrong = true;
        break;
      }
    }
    if (containsStrong) break;
  }

  const tokenScore = tokenOverlapScore(subTokens, candTokens);

  return {
    exactPrimary,
    exactAlias,
    exactStripped,
    containsStrong,
    tokenScore,
  };
}

function evaluateGeoAndAddress(submitted, candidate) {
  const subLat = Number(submitted.lat);
  const subLng = Number(submitted.lng);
  const hasSubCoords = Number.isFinite(subLat) && Number.isFinite(subLng);
  const hasCandCoords = Number.isFinite(Number(candidate.lat)) && Number.isFinite(Number(candidate.lng));
  const distM = hasSubCoords && hasCandCoords ? distanceMeters(subLat, subLng, candidate.lat, candidate.lng) : null;

  const subGovId = String(submitted.governorateId || "").trim().toLowerCase();
  const candGovId = String(candidate.governorateId || candidate.governorate_id || candidate.matchArea?.governorateId || "")
    .trim()
    .toLowerCase();
  const subGovName = normalizeDuplicateText(submitted.governorateName);
  const candGovName = normalizeDuplicateText(candidate.governorateName || candidate.governorate_name);

  let sameGov = null;
  if (subGovId && candGovId) {
    sameGov = subGovId === candGovId;
  } else if (subGovName && candGovName) {
    sameGov = subGovName === candGovName;
  }

  const candRegionText = normalizeDuplicateText(
    [
      candidate.areaName,
      candidate.area_name,
      candidate.district,
      candidate.city,
      candidate.address,
      candidate.matchArea?.city,
    ]
      .filter(Boolean)
      .join(" "),
  );
  const subAreaName = normalizeDuplicateText(submitted.areaName);
  const subAreaId = String(submitted.areaId || "").trim().toLowerCase();
  const candRegionIds = Array.isArray(candidate.matchArea?.matchRegionIds) ? candidate.matchArea.matchRegionIds : [];
  const candAreaId = String(candidate.areaId || candidate.area_id || "").trim().toLowerCase();

  let areaMatch = false;
  if (subAreaId && candAreaId && subAreaId === candAreaId) {
    areaMatch = true;
  } else if (subAreaId && candRegionIds.includes(subAreaId)) {
    areaMatch = true;
  } else if (subAreaName && candRegionText) {
    const areaTokens = extractAddressTokens(subAreaName);
    areaMatch =
      candRegionText.includes(subAreaName) ||
      (areaTokens.length > 0 && areaTokens.every((tok) => candRegionText.includes(tok)));
  }

  // Fallback inside governorate bbox/matchArea for area-scoped curated places
  let insideCandScope = false;
  if (hasSubCoords && Array.isArray(candidate.matchArea?.bbox) && candidate.matchArea.bbox.length === 4) {
    const [s, w, n, e] = candidate.matchArea.bbox;
    if (subLat >= s && subLat <= n && subLng >= w && subLng <= e) {
      insideCandScope = true;
    }
  }

  const areaExcludedTokens = new Set([
    ...extractAddressTokens(submitted.areaName),
    ...extractAddressTokens(submitted.governorateName),
    "المتميز",
  ]);
  const subAddrTokens = extractAddressTokens(submitted.address).filter((t) => !areaExcludedTokens.has(t));
  const candAddrTokens = extractAddressTokens(candidate.address || "").filter((t) => !areaExcludedTokens.has(t));
  const addressOverlap = tokenOverlapScore(subAddrTokens, candAddrTokens);

  return {
    distM,
    hasCandCoords,
    sameGov,
    areaMatch,
    insideCandScope,
    addressOverlap,
  };
}

export function evaluateDuplicateCandidate(submitted, candidate) {
  if (!candidate || !candidate.id) return null;

  const nameMatch = evaluateNameMatch(submitted, candidate);
  const geo = evaluateGeoAndAddress(submitted, candidate);
  const categorySame =
    String(submitted.category || "").trim().toLowerCase() ===
    String(candidate.category || "").trim().toLowerCase();
  const categoryComp = categoriesAreCompatible(submitted.category, candidate.category);

  // Explicit different governorates should never match by coordinates/area unless identical unique site + exact name
  if (geo.sameGov === false && geo.distM !== null && geo.distM > 5000) {
    return null;
  }

  // Phone matching
  const subPhones = normalizePhoneList(submitted.phone);
  const candPhones = normalizePhoneList(candidate.phone);
  const matchedPhone = subPhones.find((p) => candPhones.includes(p)) || null;
  const isDirectPhoneMatch = Boolean(matchedPhone && matchedPhone.length >= 8);

  // Website matching
  const subWeb = normalizeWebsiteKey(submitted.website);
  const candWeb = normalizeWebsiteKey(candidate.website);
  const exactWebFull = Boolean(subWeb && candWeb && subWeb.fullKey === candWeb.fullKey);
  const sameWebHost = Boolean(subWeb && candWeb && subWeb.host === candWeb.host);
  const specificWebMatch = exactWebFull && (subWeb.hasSpecificPath || geo.distM === null || geo.distM <= 5000 || nameMatch.tokenScore >= 0.4 || geo.areaMatch);

  const strongName = nameMatch.exactPrimary || nameMatch.exactAlias || nameMatch.exactStripped;
  const moderateName = strongName || nameMatch.containsStrong || nameMatch.tokenScore >= 0.72;
  const partialName = moderateName || nameMatch.tokenScore >= 0.45;

  const closeByCoords = geo.distM !== null && geo.distM <= 800;
  const veryCloseByCoords = geo.distM !== null && geo.distM <= 65;
  const sameNeighborhood =
    (geo.sameGov !== false && (geo.areaMatch || geo.insideCandScope)) ||
    (geo.distM !== null && geo.distM <= 3000);

  let score = 0;
  let reason = "";

  // Rule 1: Strong name + nearby coordinates or matching area-scoped/address context
  if (strongName && (closeByCoords || (!geo.hasCandCoords && (geo.sameGov !== false) && (geo.areaMatch || geo.insideCandScope || geo.addressOverlap >= 0.35)) || (sameNeighborhood && (categoryComp || geo.addressOverlap >= 0.45)))) {
    score = nameMatch.exactPrimary ? 100 : 94;
    if (geo.distM !== null && geo.distM <= 150) score += 5;
    reason = "match_name_and_location";
  }
  // Rule 2: Direct phone match in plausible region/proximity
  else if (isDirectPhoneMatch && geo.sameGov !== false && (geo.distM === null || geo.distM <= 15000 || geo.areaMatch || partialName || categoryComp)) {
    score = 96;
    if (partialName) score += 3;
    reason = "match_phone";
  }
  // Rule 3: Specific website / social URL match
  else if ((specificWebMatch || (sameWebHost && partialName && sameNeighborhood)) && geo.sameGov !== false) {
    score = 92;
    if (partialName) score += 3;
    reason = "match_website";
  }
  // Rule 4: Moderate/fuzzy name + close proximity or category + address overlap
  else if (moderateName && ((geo.distM !== null && geo.distM <= 1200) || (sameNeighborhood && (categoryComp || geo.addressOverlap >= 0.4)))) {
    score = 86;
    if (categorySame) score += 3;
    reason = "match_similar_name_and_area";
  }
  // Rule 5: Very tight coordinates (<= 65m) + partial name similarity (or exact pinpoint <= 25m + same street + weak name match)
  else if (
    veryCloseByCoords &&
    (partialName ||
      (geo.distM <= 25 && categorySame && geo.addressOverlap >= 0.7 && nameMatch.tokenScore >= 0.25))
  ) {
    score = 82;
    if (categorySame) score += 4;
    reason = "match_coordinates_and_details";
  }
  // Rule 6: Strong address overlap in same area & category with partial name match
  else if (geo.sameGov !== false && geo.areaMatch && categoryComp && geo.addressOverlap >= 0.68 && (partialName || (geo.distM !== null && geo.distM <= 1500))) {
    score = 80;
    reason = "match_address_and_category";
  }

  if (score < 80) return null;

  // Prefer primary-name / closer matches on ties
  const distanceBonus = geo.distM !== null ? Math.max(0, 5 - Math.min(5, geo.distM / 200)) : 0;
  const finalScore = score + distanceBonus + (nameMatch.exactPrimary ? 2 : 0) + (isDirectPhoneMatch ? 1 : 0);

  return {
    score: finalScore,
    reason,
    distanceMeters: geo.distM !== null ? Math.round(geo.distM) : null,
    place: {
      id: String(candidate.id),
      name: String(candidate.name || candidate.name_ar || candidate.name_en || "").trim(),
      category: String(candidate.category || "").trim(),
      area: String(candidate.district || candidate.city || candidate.area_name || candidate.areaName || "").trim(),
      governorateName: String(candidate.governorateName || candidate.governorate_name || "").trim(),
      address: String(candidate.address || "").trim(),
      lat: Number.isFinite(Number(candidate.lat)) ? Number(candidate.lat) : null,
      lng: Number.isFinite(Number(candidate.lng)) ? Number(candidate.lng) : null,
      source: String(candidate.source || "").trim(),
      placeUrl: buildPlaceCardUrl(candidate),
      reason,
      distanceMeters: geo.distM !== null ? Math.round(geo.distM) : null,
    },
  };
}

export function findDuplicatePlace(submitted, candidates, hiddenIds = new Set()) {
  if (!submitted || typeof submitted !== "object") {
    return { isDuplicate: false, match: null };
  }

  let best = null;
  for (const candidate of candidates) {
    if (!candidate?.id || hiddenIds.has(candidate.id)) continue;
    const evaluation = evaluateDuplicateCandidate(submitted, candidate);
    if (!evaluation) continue;
    if (!best || evaluation.score > best.score) {
      best = evaluation;
    }
  }

  return best
    ? { isDuplicate: true, match: best.place }
    : { isDuplicate: false, match: null };
}
