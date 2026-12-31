/**
 * Spotly — Unified Deterministic Exclusions
 *
 * Strictly bans:
 * 1. Companies & corporate entities ("شركة" and all Arabic/English derivatives)
 * 2. Markets, souks, bazaars, supermarkets, hypermarkets ("الأسواق عامة")
 * 3. Commercial centers / department stores / non-mall shopping centers ("المراكز التجارية" -> Malls ONLY)
 */

export const ARABIC_COMPANY_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|ك|و|ف|وال|بال|كال|لل|فلل)?شرك(?:ة|ه|ات|ت[يكنه]?)(?=[\s\-_/().,،؛"']|$)/iu;

export const ARABIC_CORPORATE_TERMS_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ش\.?\s*م\.?\s*م|ذ\.?\s*م\.?\s*م|القابض[ةه]|المساهم[ةه]|للمقاولات|للتوريدات|للاستيراد|للتصدير|للمعدات\s*الكهربائي[ةه]|لخيوط\s*المكرمي[ةه]|للتبريد|لل[إا]سكان\s*والتعمير|للت[أا]مين|تأمينات|مجمع\s*البنوك|بيزنس\s*بارك|بزنس\s*بارك)(?=[\s\-_/().,،؛"']|$)/iu;

export const ENGLISH_CORPORATE_TERMS_RE =
  /\b(?:companies|corp\.?|corporation|llc|ltd\.?|inc\.?|co\.\s*ltd|holding|holdings|industries|industrial|contracting|business\s*park|dive\s*cent(?:re|er)|divers)\b/i;

export const ENGLISH_COMPANY_WORD_RE = /\bcompany\b/i;
export const COFFEESHOP_COMPANY_BRAND_RE = /\bcoffe+e?\s*shop\s+company\b/i;

export const ARABIC_MARKET_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|و)?(?:سوق|أسواق|اسواق|سويقة|سويقه|شادر|حلقة|حلقات|بازار|سوبر\s*ماركت|هايبر\s*ماركت|هايبر\s*وان|ماركت|تاجر\s*جملة|تجارة\s*جملة|كارفور|التوحيد\s*والنور|عمر\s*[أا]فندي)(?=[\s\-_/().,،؛"']|$)/iu;

export const ENGLISH_MARKET_RE =
  /\b(?:market|markets|marketplace|souk|souq|bazar|bazaar|supermarket|hypermarket|mini\s*market|minimarket|grocery|wholesale|duty\s*free|soo2\w*)\b/i;

export const EXPLICIT_MALL_WORD_RE = /(?:^|[\s\-_/().,،؛"'])(?:ال)?مول(?=[\s\-_/().,،؛"']|$)|\bmall\b/iu;

export const ARABIC_COMMERCIAL_CENTER_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|و)?(?:مركز(?:ين)?\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|مراكز\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجاري[ةه]|مجمع\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|سنتر\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|السوق\s*التجار[يى])(?=[\s\-_/().,،؛"']|$)/iu;

export const ENGLISH_COMMERCIAL_CENTER_RE =
  /\b(?:shopping\s*(?:cent(?:re|er)|area|arcade|street)|commercial\s*(?:cent(?:re|er)|market|complex)|convention\s*cent(?:re|er)|dive\s*cent(?:re|er))\b/i;

export const LOCAL_CENTER_NAME_RE = /(?:^|[\s\-_/().,،؛"'])(?:ال)?سنتر(?=\s|$|\p{L})|\bcent(?:re|er)\b/iu;
export const BRANDED_CITY_CENTRE_RE = /(?:سيتي\s*سنتر|city\s*cent(?:re|er))/i;

const BANNED_SHOP_TYPES = new Set([
  "department_store",
  "supermarket",
  "convenience",
  "grocery",
  "greengrocer",
  "butcher",
  "wholesale",
  "kiosk",
  "variety_store",
  "hardware",
  "furniture",
  "car",
  "car_repair",
  "car_parts",
  "mobile_phone",
  "duty_free",
]);

function collectPlaceNames(place) {
  if (!place || typeof place !== "object") return "";
  return [
    place.name,
    place.name_ar,
    place.name_en,
    ...(Array.isArray(place.aliases) ? place.aliases : []),
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
}

export function isBannedCompanyName(place) {
  if (!place || typeof place !== "object") return false;
  const tags = place.osm_tags || place.tags || {};
  const category = String(place.category || "").toLowerCase();

  if (tags.company) return true;
  if (tags.office && !tags.amenity && !tags.leisure && tags.tourism !== "museum") return true;
  if (tags.industrial && !tags.amenity && !tags.leisure && tags.tourism !== "museum") return true;

  const text = collectPlaceNames(place);
  if (!text) return false;

  if (ARABIC_COMPANY_RE.test(text) || ARABIC_CORPORATE_TERMS_RE.test(text)) return true;
  if (ENGLISH_CORPORATE_TERMS_RE.test(text)) return true;
  if (ENGLISH_COMPANY_WORD_RE.test(text)) {
    const isCafeChain = category === "cafe" && COFFEESHOP_COMPANY_BRAND_RE.test(text);
    if (!isCafeChain) return true;
  }
  return false;
}

export function isBannedMarketPlace(place) {
  if (!place || typeof place !== "object") return false;
  const tags = place.osm_tags || place.tags || {};
  const amenity = String(tags.amenity || "").toLowerCase();
  const shop = String(tags.shop || "").toLowerCase();
  const building = String(tags.building || "").toLowerCase();
  const sub = String(place.subcategory || "");
  const nameText = collectPlaceNames(place);

  if (amenity === "marketplace") return true;
  if (BANNED_SHOP_TYPES.has(shop)) return true;
  if (building === "supermarket" && !(shop === "mall" && EXPLICIT_MALL_WORD_RE.test(nameText))) {
    return true;
  }
  if (/سوق|تاجر\s*جملة|متجر\s*كبير/.test(sub)) return true;
  if (nameText && (ARABIC_MARKET_RE.test(nameText) || ENGLISH_MARKET_RE.test(nameText))) {
    return true;
  }
  return false;
}

export function isBannedCommercialCenter(place) {
  if (!place || typeof place !== "object") return false;
  const tags = place.osm_tags || place.tags || {};
  const category = String(place.category || "").toLowerCase();
  const shop = String(tags.shop || "").toLowerCase();
  const building = String(tags.building || "").toLowerCase();
  const sub = String(place.subcategory || "");
  const nameText = collectPlaceNames(place);

  if (shop === "department_store") return true;
  if (/مركز\s*تجاري|مجمع\s*تجاري|متجر\s*كبير/.test(sub)) return true;
  if (category === "mall" && building === "construction") return true;
  if (/\bcar\s*parking\s*area\b/i.test(nameText)) return true;

  if (ARABIC_COMMERCIAL_CENTER_RE.test(nameText)) return true;
  if (ENGLISH_COMMERCIAL_CENTER_RE.test(nameText) && !EXPLICIT_MALL_WORD_RE.test(nameText)) {
    return true;
  }

  if (category === "mall") {
    if (shop === "shopping_centre" && !EXPLICIT_MALL_WORD_RE.test(nameText)) {
      return true;
    }
    if (
      LOCAL_CENTER_NAME_RE.test(nameText) &&
      !EXPLICIT_MALL_WORD_RE.test(nameText) &&
      !BRANDED_CITY_CENTRE_RE.test(nameText)
    ) {
      return true;
    }
  }

  return false;
}

export function isBannedCompanyMarketOrCenter(place) {
  return (
    isBannedCompanyName(place) ||
    isBannedMarketPlace(place) ||
    isBannedCommercialCenter(place)
  );
}
