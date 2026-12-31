const categoryTerms = {
  cafe: "كافيه كافيهات قهوة coffee cafe",
  cafe_complex: "كافيهات مجمع قهوة coffee cafe",
  restaurant: "مطعم مطاعم restaurant food",
  park: "حديقة حدائق متنزه منتزه park garden",
  cinema: "سينما cinema movie",
  theater: "مسرح مسارح theater theatre",
  mall: "مول مولات mall",
  entertainment: "ترفيه العاب entertainment",
  attraction: "معالم سياحة متحف museum attraction",
  sports: "رياضة رياضي gym sports",
};

const BANNED_COMPANY_AR_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|ك|و|ف|وال|بال|كال|لل|فلل)?شرك(?:ة|ه|ات|ت[يكنه]?)(?=[\s\-_/().,،؛"']|$)/iu;
const BANNED_CORPORATE_AR_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ش\.?\s*م\.?\s*م|ذ\.?\s*م\.?\s*م|القابض[ةه]|المساهم[ةه]|للمقاولات|للتوريدات|للاستيراد|للتصدير|للمعدات\s*الكهربائي[ةه]|لخيوط\s*المكرمي[ةه]|للتبريد|لل[إا]سكان\s*والتعمير|للت[أا]مين|تأمينات|مجمع\s*البنوك|بيزنس\s*بارك|بزنس\s*بارك)(?=[\s\-_/().,،؛"']|$)/iu;
const BANNED_CORPORATE_EN_RE =
  /\b(?:companies|corp\.?|corporation|llc|ltd\.?|inc\.?|co\.\s*ltd|holding|holdings|industries|industrial|contracting|business\s*park|dive\s*cent(?:re|er)|divers)\b/i;
const BANNED_MARKET_AR_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|و)?(?:سوق|أسواق|اسواق|سويقة|سويقه|شادر|حلقة|حلقات|بازار|سوبر\s*ماركت|هايبر\s*ماركت|هايبر\s*وان|ماركت|تاجر\s*جملة|تجارة\s*جملة|كارفور|التوحيد\s*والنور|عمر\s*[أا]فندي)(?=[\s\-_/().,،؛"']|$)/iu;
const BANNED_MARKET_EN_RE =
  /\b(?:market|markets|marketplace|souk|souq|bazar|bazaar|supermarket|hypermarket|mini\s*market|minimarket|grocery|wholesale|duty\s*free|soo2\w*)\b/i;
const BANNED_COMMERCIAL_CENTER_AR_RE =
  /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|و)?(?:مركز(?:ين)?\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|مراكز\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجاري[ةه]|مجمع\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|سنتر\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|السوق\s*التجار[يى])(?=[\s\-_/().,،؛"']|$)/iu;
const BANNED_COMMERCIAL_CENTER_EN_RE =
  /\b(?:shopping\s*(?:cent(?:re|er)|area|arcade|street)|commercial\s*(?:cent(?:re|er)|market|complex)|convention\s*cent(?:re|er)|dive\s*cent(?:re|er))\b/i;
const EXPLICIT_MALL_WORD_RE = /(?:^|[\s\-_/().,،؛"'])(?:ال)?مول(?=[\s\-_/().,،؛"']|$)|\bmall\b/iu;
const LOCAL_CENTER_NAME_RE = /(?:^|[\s\-_/().,،؛"'])(?:ال)?سنتر(?=\s|$|\p{L})|\bcent(?:re|er)\b/iu;
const BRANDED_CITY_CENTRE_RE = /(?:سيتي\s*سنتر|city\s*cent(?:re|er))/i;

export function isBannedSearchPlace(place) {
  if (!place || typeof place !== "object") return true;
  const category = String(place.category || "").toLowerCase();
  const sub = String(place.subcategory || "");
  const nameText = [place.name, place.name_ar, place.name_en, ...(place.aliases || [])]
    .filter(Boolean)
    .join(" ")
    .trim();
  const tags = place.osm_tags || place.tags || {};
  const shop = String(tags.shop || "").toLowerCase();
  const amenity = String(tags.amenity || "").toLowerCase();

  if (amenity === "marketplace" || shop === "department_store" || tags.company) return true;
  if (/سوق|تاجر\s*جملة|متجر\s*كبير|مركز\s*تجاري|مجمع\s*تجاري/.test(sub)) return true;
  if (!nameText) return true;

  if (BANNED_COMPANY_AR_RE.test(nameText) || BANNED_CORPORATE_AR_RE.test(nameText)) return true;
  if (BANNED_CORPORATE_EN_RE.test(nameText)) return true;
  if (/\bcompany\b/i.test(nameText) && !(category === "cafe" && /\bcoffe+e?\s*shop\s+company\b/i.test(nameText))) {
    return true;
  }
  if (BANNED_MARKET_AR_RE.test(nameText) || BANNED_MARKET_EN_RE.test(nameText)) return true;
  if (/\bcar\s*parking\s*area\b/i.test(nameText)) return true;
  if (BANNED_COMMERCIAL_CENTER_AR_RE.test(nameText)) return true;
  if (BANNED_COMMERCIAL_CENTER_EN_RE.test(nameText) && !EXPLICIT_MALL_WORD_RE.test(nameText)) return true;

  if (category === "mall") {
    if (shop === "shopping_centre" && !EXPLICIT_MALL_WORD_RE.test(nameText)) return true;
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

export function normalizeSearch(text) {
  return String(text || "").toLowerCase().normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

export function searchPlaces(places, query, limit = 60) {
  const q = normalizeSearch(query);
  if (!q) return [];
  const words = q.split(" ").filter(word => !["في", "فى", "ب", "near", "in"].includes(word))
    .map(word => word.startsWith("ال") && word.length > 4 ? word.slice(2) : word);
  if (!words.length) return [];
  return places.flatMap(place => {
    if (isBannedSearchPlace(place)) return [];
    const names = [place.name, place.name_ar, place.name_en, ...(place.aliases || [])]
      .filter(Boolean).map(normalizeSearch);
    const extra = normalizeSearch([place.address, place.district, place.city, place.governorateName,
      place.subcategory, place.cuisine, categoryTerms[place.category]].filter(Boolean).join(" "));
    const haystack = names.join(" ") + " " + extra;
    if (!words.every(word => haystack.includes(word))) return [];
    const primary = [place.name, place.name_ar, place.name_en].filter(Boolean).map(normalizeSearch);
    const score = primary.includes(q) ? 0 :
      names.includes(q) ? 1 :
      primary.some(name => name.startsWith(q)) ? 2 :
      names.some(name => name.includes(q)) ? 3 :
      words.every(word => names.join(" ").includes(word)) ? 4 : 5;
    return [{ place, score }];
  }).sort((a, b) => a.score - b.score || String(a.place.name).localeCompare(String(b.place.name), "ar"))
    .slice(0, limit).map(item => item.place);
}
