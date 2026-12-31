/* ===== WHAT'S THE PLAN? — Live OpenStreetMap / Overpass Discovery Service ===== */
(() => {
  const CACHE_KEY = "wtp_osm_cache_v7";
  const HIDDEN_PLACES_KEY = "wtp_hidden_places_v1";
  const FAVORITE_SNAPSHOTS_KEY = "wtp_favorite_places_v1";
  const SESSION_PLACES_KEY = "wtp_live_places_session";
  const SESSION_USER_LOC_KEY = "wtp_user_location_session";
  const SESSION_GPS_KEY = "wtp_real_gps_session";
  const CACHE_TTL_MS = 25 * 60 * 1000; // 25 دقيقة لكاش نتائج Overpass الحية فقط
  const TOTAL_LIVE_TIMEOUT_MS = 10000; // مهلة إجمالية صارمة (10 ثوانٍ) تشمل قراءة كامل الاستجابة
  const HEDGE_DELAY_MS = 1200; // بدء مرآة بديلة بشكل محدود ومتوازن عند بطء المرآة الأولى
  const MAX_CONCURRENT_MIRRORS = 2; // الحد الأقصى للطلبات المتوازية على مرايا Overpass
  const LOCAL_FETCH_TIMEOUT_MS = 6000;
  const LOCAL_TILE_CACHE_LIMIT = 24;

  const scriptSrc = typeof document !== "undefined" && document.currentScript?.src
    ? document.currentScript.src
    : null;
  const verificationIndexUrl = scriptSrc
    ? new URL("../data/osm-verification.json", scriptSrc).href
    : null;
  const placeReviewsUrl = scriptSrc
    ? new URL("../data/place-reviews.json", scriptSrc).href
    : null;
  const localDataBaseUrl = scriptSrc
    ? new URL("../data/local/", scriptSrc).href
    : null;
  const curatedPlacesUrl = scriptSrc
    ? new URL("../data/curated-places.json", scriptSrc).href
    : null;

  let verificationIndexPromise = null;
  let placeReviewsPromise = null;
  let localManifestPromise = null;
  let curatedPlacesPromise = null;
  const localTileCache = new Map();
  const GEMINI_FILTER_CACHE_KEY = "wtp_gemini_outing_decisions_v1";
  const geminiDecisionCache = new Map();
  let geminiCacheHydrated = false;

  // مرايا Overpass API المجانية مرتبة حسب السرعة والتوافق (الأسرع والأحدث أولًا)
  const OVERPASS_MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];

  // مراكز مدن ومناطق للاختيار اليدوي فقط عند رفض/تعذر تحديد الموقع (وليست قائمة أماكن)
  const MANUAL_AREAS = [
    { id: "hadayek-october", label: "حدائق أكتوبر، الجيزة", lat: 29.935812, lng: 31.046938 },
    { id: "6-october", label: "6 أكتوبر، الجيزة", lat: 29.9721, lng: 31.0177 },
    { id: "sheikh-zayed", label: "الشيخ زايد، الجيزة", lat: 30.0365, lng: 31.0081 },
    { id: "dokki", label: "الدقي، الجيزة", lat: 30.0385, lng: 31.2122 },
    { id: "zamalek", label: "الزمالك، القاهرة", lat: 30.0616, lng: 31.2194 },
    { id: "downtown-cairo", label: "وسط البلد، القاهرة", lat: 30.0444, lng: 31.2357 },
    { id: "maadi", label: "المعادي، القاهرة", lat: 29.9614, lng: 31.2582 },
    { id: "nasr-city", label: "مدينة نصر، القاهرة", lat: 30.0561, lng: 31.3301 },
    { id: "heliopolis", label: "مصر الجديدة، القاهرة", lat: 30.091, lng: 31.3216 },
    { id: "new-cairo", label: "التجمع الخامس، القاهرة", lat: 30.0286, lng: 31.4079 },
    { id: "alex-center", label: "وسط الإسكندرية", lat: 31.2001, lng: 29.9187 },
  ];

  const CATEGORY_META = {
    all: { label: "الكل", order: 0, color: "#14224a" },
    restaurant: { label: "مطاعم", order: 1, color: "#ff7136" },
    cafe: { label: "كافيهات", order: 2, color: "#0fb6da" },
    cafe_complex: { label: "مجمع كافيهات", order: 3, color: "#0891b2" },
    park: { label: "حدائق ومتنزهات", order: 4, color: "#059669" },
    cinema: { label: "سينما", order: 5, color: "#9b2390" },
    theater: { label: "مسارح", order: 6, color: "#be123c" },
    mall: { label: "مولات", order: 7, color: "#1d4ed8" },
    entertainment: { label: "أماكن ترفيهية", order: 8, color: "#8a4dff" },
    attraction: { label: "معالم سياحية", order: 9, color: "#db2777" },
    sports: { label: "أنشطة رياضية", order: 10, color: "#0284c7" },
  };

  const toRad = (deg) => (deg * Math.PI) / 180;

  function haversineKm(a, b) {
    if (
      !a ||
      !b ||
      typeof a.lat !== "number" ||
      typeof a.lng !== "number" ||
      typeof b.lat !== "number" ||
      typeof b.lng !== "number" ||
      !Number.isFinite(a.lat) ||
      !Number.isFinite(a.lng) ||
      !Number.isFinite(b.lat) ||
      !Number.isFinite(b.lng)
    ) {
      return null;
    }
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h =
      sinLat * sinLat +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function formatDistance(km) {
    if (typeof km !== "number" || !Number.isFinite(km)) return "المسافة غير متاحة";
    if (km < 1) {
      return `${Math.max(10, Math.round(km * 1000))} م`;
    }
    return `${km.toFixed(1)} كم`;
  }

  function buildOverpassQuery(lat, lng, radiusMeters) {
    const r = Math.round(radiusMeters);
    const around = `(around:${r},${lat.toFixed(6)},${lng.toFixed(6)})`;
    const named = '[~"^name(:ar|:arz|:en)?$"~"."]';
    const categories = [
      "[\"amenity\"~\"^(restaurant|fast_food|cafe|cinema|theatre|arts_centre|concert_hall|music_venue|food_court|ice_cream)$\"]",
      "[\"leisure\"~\"^(park|garden|bowling_alley|escape_game|amusement_arcade|sports_centre|fitness_centre|swimming_pool|stadium|water_park|playground)$\"]",
      "[\"tourism\"~\"^(theme_park|attraction|museum|viewpoint|zoo|aquarium)$\"]",
      "[\"shop\"~\"^(mall|shopping_centre)$\"]",
      "[\"building\"~\"^(theatre|retail|commercial)$\"]",
      "[\"historic\"=\"monument\"]",
    ];
    return [
      "[out:json][timeout:9];", "(",
      ...categories.map(category => "  nwr" + category + named + around + ";"),
      ")->.candidates;", "(",
      '  nwr.candidates[~"^(disused|abandoned|was|construction):"~".*"];',
      '  nwr.candidates["operational_status"="closed"];',
      '  nwr.candidates["end_date"];',
      ")->.excluded;", "(.candidates; - .excluded;);", "out center;",
    ].join("\n");
  }

  function cleanText(value) {
    return typeof value === "string" && value.trim() ? value.trim() : null;
  }

  function pickName(tags) {
    const arabicRe = /[\u0600-\u06FF]/;
    const candidates = [
      tags["name:ar"],
      tags["name:arz"],
      tags.name,
      tags.loc_name,
      tags.short_name,
      tags["name:en"],
    ].map(cleanText);
    const ar = candidates.find((c) => c && arabicRe.test(c));
    return ar || cleanText(tags["name:en"]) ||
      candidates.find(c => c && /[a-zA-Z]/.test(c)) || null;
  }

  const MALL_BUILDING_NAME_RE =
    /(?:^|[\s\-_/().,،؛"'])(?:ال)?(?:مول|أوتلت|اوتلت)(?=[\s\-_/().,،؛"']|$)|\b(?:mall|outlet)\b/iu;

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
  const EXPLICIT_MALL_WORD_RE = /(?:^|[\s\-_/().,،؛"'])(?:ال)?مول(?=[\s\-_/().,،؛"']|$)|\bmall\b/iu;
  const BANNED_COMMERCIAL_CENTER_AR_RE =
    /(?:^|[\s\-_/().,،؛"'])(?:ال|ل|ب|و)?(?:مركز(?:ين)?\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|مراكز\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجاري[ةه]|مجمع\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|سنتر\s+(?:[\p{L}\p{N}]+\s+){0,2}(?:ال)?تجار[يى]|السوق\s*التجار[يى])(?=[\s\-_/().,،؛"']|$)/iu;
  const BANNED_COMMERCIAL_CENTER_EN_RE =
    /\b(?:shopping\s*(?:cent(?:re|er)|area|arcade|street)|commercial\s*(?:cent(?:re|er)|market|complex)|convention\s*cent(?:re|er)|dive\s*cent(?:re|er))\b/i;
  const LOCAL_CENTER_NAME_RE = /(?:^|[\s\-_/().,،؛"'])(?:ال)?سنتر(?=\s|$|\p{L})|\bcent(?:re|er)\b/iu;
  const BRANDED_CITY_CENTRE_RE = /(?:سيتي\s*سنتر|city\s*cent(?:re|er))/i;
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

  function collectNameText(placeOrTags) {
    if (!placeOrTags || typeof placeOrTags !== "object") return "";
    return [
      placeOrTags.name,
      placeOrTags.name_ar,
      placeOrTags.name_en,
      placeOrTags["name:ar"],
      placeOrTags["name:arz"],
      placeOrTags["name:en"],
      ...(Array.isArray(placeOrTags.aliases) ? placeOrTags.aliases : []),
    ]
      .filter(Boolean)
      .join(" ")
      .trim();
  }

  function isBannedCompanyName(place, tagsOverride = null) {
    if (!place || typeof place !== "object") return false;
    const tags = tagsOverride || place.osm_tags || place.tags || {};
    const category = String(place.category || "").toLowerCase();
    if (tags.company) return true;
    if (tags.office && !tags.amenity && !tags.leisure && tags.tourism !== "museum") return true;
    if (tags.industrial && !tags.amenity && !tags.leisure && tags.tourism !== "museum") return true;
    const text = collectNameText(place) || collectNameText(tags);
    if (!text) return false;
    if (BANNED_COMPANY_AR_RE.test(text) || BANNED_CORPORATE_AR_RE.test(text)) return true;
    if (BANNED_CORPORATE_EN_RE.test(text)) return true;
    if (/\bcompany\b/i.test(text)) {
      const isCafeChain = category === "cafe" && /\bcoffe+e?\s*shop\s+company\b/i.test(text);
      if (!isCafeChain) return true;
    }
    return false;
  }

  function isBannedMarketPlace(place, tagsOverride = null) {
    if (!place || typeof place !== "object") return false;
    const tags = tagsOverride || place.osm_tags || place.tags || {};
    const amenity = String(tags.amenity || "").toLowerCase();
    const shop = String(tags.shop || "").toLowerCase();
    const building = String(tags.building || "").toLowerCase();
    const sub = String(place.subcategory || "");
    const nameText = collectNameText(place) || collectNameText(tags);
    if (amenity === "marketplace") return true;
    if (BANNED_SHOP_TYPES.has(shop)) return true;
    if (building === "supermarket" && !(shop === "mall" && EXPLICIT_MALL_WORD_RE.test(nameText))) return true;
    if (/سوق|تاجر\s*جملة|متجر\s*كبير/.test(sub)) return true;
    if (nameText && (BANNED_MARKET_AR_RE.test(nameText) || BANNED_MARKET_EN_RE.test(nameText))) return true;
    return false;
  }

  function isBannedCommercialCenter(place, tagsOverride = null) {
    if (!place || typeof place !== "object") return false;
    const tags = tagsOverride || place.osm_tags || place.tags || {};
    const category = String(place.category || "").toLowerCase();
    const shop = String(tags.shop || "").toLowerCase();
    const building = String(tags.building || "").toLowerCase();
    const sub = String(place.subcategory || "");
    const nameText = collectNameText(place) || collectNameText(tags);
    if (shop === "department_store") return true;
    if (/مركز\s*تجاري|مجمع\s*تجاري|متجر\s*كبير/.test(sub)) return true;
    if (category === "mall" && building === "construction") return true;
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

  function isBannedCompanyMarketOrCenter(place, tagsOverride = null) {
    return (
      isBannedCompanyName(place, tagsOverride) ||
      isBannedMarketPlace(place, tagsOverride) ||
      isBannedCommercialCenter(place, tagsOverride)
    );
  }

  function classifyElement(tags) {
    const amenity = tags.amenity;
    const leisure = tags.leisure;
    const tourism = tags.tourism;
    const shop = tags.shop;
    const historic = tags.historic;
    const building = tags.building;
    const rawNameText = [tags["name:ar"], tags["name:arz"], tags.name, tags["name:en"]].filter(Boolean).join(" ");

    if (amenity === "cafe") return { category: "cafe", subcategory: "كافيه" };
    if (amenity === "ice_cream") return { category: "cafe", subcategory: "آيس كريم / حلويات" };
    if (amenity === "food_court") return { category: "restaurant", subcategory: "فود كورت" };
    if (amenity === "fast_food") return { category: "restaurant", subcategory: "فاست فود" };
    if (amenity === "restaurant") return { category: "restaurant", subcategory: "مطعم" };
    if (amenity === "cinema") return { category: "cinema", subcategory: "سينما" };
    if (
      amenity === "theatre" ||
      amenity === "arts_centre" ||
      amenity === "concert_hall" ||
      amenity === "music_venue" ||
      (building === "theatre" && !amenity && !shop)
    ) {
      const text = [
        tags["name:ar"],
        tags.name,
        tags["name:en"],
        tags["theatre:type"],
        tags["theatre:genre"],
        tags.description,
      ]
        .filter(Boolean)
        .join(" ");

      const NON_THEATER_RE =
        /(أفراح|افراح|wedding|banquet|photo\s*club|photoclub|photography|فوتو|تصوير|كاميرا|gallery|جاليري|جالري|معرض|مجمع\s*الفنون|رسم|نحت|خزف|فخار|ورشة|ورشه|workshop|studio|استوديو|ستوديو|academy|أكاديمية|اكاديمية|معهد|مدرسة|مدرسه|school|atelier|أتيليه|اتيليه|cowork|كووركنج)/i;
      const EXPLICIT_STAGE_RE =
        /(ساقية|صاوي|sawy|مسرح|أوبرا|اوبرا|عرائس|دمى|دميه|دمية|ماريونيت|أراجوز|اراجوز|ستاند\s*أب|ستاند\s*اب|ستانداب|كوميد|قصر\s*ثقافة|قصر\s*الثقافة|theatre|theater|opera|puppet|marionette|comedy|stand[\s-]?up|stage|auditorium|room\s*art\s*space)/i;

      // استبعاد نوادي التصوير والجاليريهات والورش والمعاهد وقاعات الأفراح من قسم المسارح
      if (amenity !== "theatre" && building !== "theatre") {
        if (NON_THEATER_RE.test(text)) return null;
        if (
          (amenity === "arts_centre" || amenity === "music_venue") &&
          !EXPLICIT_STAGE_RE.test(text)
        ) {
          return null;
        }
        if (amenity === "concert_hall" && NON_THEATER_RE.test(text)) {
          return null;
        }
      } else if (NON_THEATER_RE.test(text) && !EXPLICIT_STAGE_RE.test(text)) {
        return null;
      }

      if (/(أوبرا|اوبرا|\bopera\b)/i.test(text)) {
        return { category: "theater", subcategory: "دار أوبرا" };
      }
      if (/(عرائس|دمى|دميه|دمية|ماريونيت|أراجوز|اراجوز|\bpuppet|\bmarionette)/i.test(text)) {
        return { category: "theater", subcategory: "مسرح عرائس ودمى" };
      }
      if (/(ستاند\s*أب|ستاند\s*اب|ستانداب|كوميد|\bstand[\s-]?up\b|\bcomedy\b)/i.test(text)) {
        return { category: "theater", subcategory: "ستاند أب كوميدي" };
      }
      if (amenity === "concert_hall" || amenity === "music_venue") {
        return { category: "theater", subcategory: "مسرح عروض وحفلات" };
      }
      if (amenity === "arts_centre") {
        return { category: "theater", subcategory: "مركز ثقافي وعروض" };
      }
      return { category: "theater", subcategory: "مسرح تمثيل وعروض" };
    }
    if (amenity === "marketplace" || shop === "department_store") return null;
    if (shop === "mall" || (shop === "shopping_centre" && EXPLICIT_MALL_WORD_RE.test(rawNameText))) {
      if (isBannedCompanyMarketOrCenter({ name: rawNameText, category: "mall", osm_tags: tags }, tags)) {
        return null;
      }
      return { category: "mall", subcategory: "مول" };
    }
    if (tourism === "theme_park") return { category: "entertainment", subcategory: "ملاهي" };
    if (tourism === "zoo") return { category: "entertainment", subcategory: "حديقة حيوان" };
    if (tourism === "aquarium") return { category: "entertainment", subcategory: "أكواريوم" };
    if (leisure === "water_park") return { category: "entertainment", subcategory: "أكوا بارك" };
    if (leisure === "bowling_alley") return { category: "entertainment", subcategory: "بولينج" };
    if (leisure === "escape_game") return { category: "entertainment", subcategory: "Escape Room" };
    if (leisure === "amusement_arcade") return { category: "entertainment", subcategory: "صالة ألعاب" };
    if (leisure === "park" || leisure === "garden") return { category: "park", subcategory: "حديقة" };
    if (leisure === "playground") return { category: "park", subcategory: "منطقة ألعاب / حديقة" };
    if (tourism === "museum") return { category: "attraction", subcategory: "متحف" };
    if (tourism === "viewpoint") return { category: "attraction", subcategory: "إطلالة" };
    if (historic === "monument") return { category: "attraction", subcategory: "معلم تاريخي" };
    if (tourism === "attraction") return { category: "attraction", subcategory: "معلم سياحي" };
    if (leisure === "sports_centre") return { category: "sports", subcategory: "مركز رياضي" };
    if (leisure === "fitness_centre") return { category: "sports", subcategory: "جيم" };
    if (leisure === "swimming_pool") return { category: "sports", subcategory: "حمام سباحة" };
    if (leisure === "stadium") return { category: "sports", subcategory: "استاد / ملعب" };

    // مباني تجارية مسجّلة في OSM كـ building=retail/commercial باسم مول أو أوتلت صريح فقط
    if (
      (building === "retail" || building === "commercial") &&
      !shop &&
      !amenity &&
      !tags.office &&
      !tags.healthcare &&
      MALL_BUILDING_NAME_RE.test(rawNameText) &&
      !isBannedCompanyMarketOrCenter({ name: rawNameText, category: "mall", osm_tags: tags }, tags)
    ) {
      return { category: "mall", subcategory: "مول" };
    }
    return null;
  }

  function buildAddress(tags) {
    const full = cleanText(tags["addr:full"]);
    if (full) return full;
    const parts = [];
    const house = cleanText(tags["addr:housenumber"]);
    const street = cleanText(tags["addr:street"]);
    if (house && street) parts.push(`${house} ${street}`);
    else if (street) parts.push(street);
    ["addr:neighbourhood", "addr:subdistrict", "addr:district", "addr:city"].forEach((k) => {
      const v = cleanText(tags[k]);
      if (v && !parts.includes(v)) parts.push(v);
    });
    return parts.length ? parts.join("، ") : null;
  }

  const LIFECYCLE_PREFIX_RE = /^(disused|abandoned|was|construction):/i;
  const EVIDENCE_KEYS = ["phone", "website", "opening_hours", "wikidata", "wikipedia", "addr:street"];
  const RESIDENTIAL_BUILDINGS = new Set([
    "house", "detached", "semidetached_house", "residential", "apartments",
    "villa", "bungalow", "cabin", "terrace", "dormitory", "farm",
  ]);
  const REAL_ESTATE_RE =
    /(للبيع|للإيجار|للايجار|للتقبيل|عقارات|انهيا\s*ر\s*عقار|سمسار|تمليك|مكتب\s*عقار|\bfor\s+sale\b|\bfor\s+rent\b|\breal\s+estate\b|\bproperty\s+for\b)/i;
  const NUMBERED_RESIDENTIAL_RE =
    /(?:^|\s)(عمارة|عماره|بلوك|شقة|شقه|عقار|برج\s*سكني|فيلا\s+رقم|منزل\s+رقم)\s*[\d٠-٩]+|(?:^|\s)(منطقة|منطقه)\s*[\d٠-٩]+\s*(عمارة|عماره)|(?:^|\s)فيلا\s+[\p{L}\s]{1,24}[\d٠-٩]{2,4}(?:\s|$)/iu;
  const PRIVATE_HOME_NAME_RE =
    /^(فيلا|منزل|بيت|شقة|شقه|منزلي|البيت$|villa|house|home|apartment)\b/i;
  const STREET_NAME_ONLY_RE =
    /^(شارع|ش\.|حارة|زقاق|بداية\s+[\p{L}]+\s+[\p{L}]+|مفارق\s+|ميدان\s+سكني|طريق\s+سكني)/iu;
  const ABANDONED_NAME_RE =
    /(\babandoned\b|مهجور|مهجورة|مغلق\s*نهائي|تحت\s*الإنشاء|تحت\s*الانشاء|تحت\s*التأسيس|كارثة\s*بيئية)/i;
  const NON_OUTING_INFRA_RE =
    /(محط[ةه]\s*(صرف|تجميع|مياه|كهرباء|تحويل|رفع|معالج|[\d٠-٩]+)|المدفن\s*الصحي|مخر\s|سد\s*للمخر|سد\s*للمسار|فتحة\s*[\d٠-٩]|فتحة\s+الكلابية|سحارة\s|ماسورة\s|نهاية\s*المصرف|نهاية\s*المساكن|بداية\s*مخر|انحناء\s*المصرف|مزلقان\s|موقف\s*حناطير|جراجات?\s|عملية\s*المياه|مكان\s*السيارة|المبني\s*الإداري|المبنى\s*الإداري|مجلس\s*المدينة|مجلس\s*الصلح|مشكلة\s*الكنيسة|كلية\s*التربية|قاعة\s*أفراح|حالة\s*[\d٠-٩]+|الحدود\s*(الجنوبية|الشمالية|الشرقية|الغربية)|دوار\s*عائلة)/iu;
  const KNOWN_LANDMARK_NAME_RE =
    /(معبد|معابد|هرم|أهرام|اهرام|مقبر[ةه]|مقابر|مصطب[ةه]|مصاطب|مسل[ةه]|تمثال|تماثيل|نصب|قلع[ةه]|حصن|قصر|قصور|متحف|متاحف|مكتب[ةه]|آثار|اثار|أثري|اثري|دير|كنيس[ةه]|كنائس|مسجد|جامع|سبيل|وكال[ةه]|خان\s|سوق|بواب[ةه]|باب\s|برج\s|منار[ةه]|كورنيش|ممشي|ممشى|شاطئ|شواطئ|جزير[ةه]|كهف|كهوف|وادي|شلال|عين\s|بحير[ةه]|صوب[ةه]|نافور[ةه]|ميدان\s|فناء|قنطر[ةه]|كوبر[ييا]\s*(ستانلي|قصر\s*النيل|المنتزه|عباس|التاريخ)|حديق[ةه]|حدائق|منتزه|متنزه|\b(temples?|pyramids?|tombs?|mastabas?|necropolis|obelisks?|statues?|memorials?|monuments?|citadels?|castles?|forts?|fortress|palaces?|museums?|libraries|library|ruins|archaeolog\w*|sanctuary|shrine|monasteries|monastery|churches|church|cathedral|mosques?|synagogues?|sabil|wikala|caravanserai|khan|bazaar|souk|gates?|arch|towers?|lighthouse|corniche|promenade|beaches|beach|islands?|bay|cove|reef|caves?|valley|wadi|waterfalls?|springs?|oasis|lakes?|lagoon|gardens?|parks?|viewpoint|amphitheat\w*|colosseum|sphinx|greenhouse)\b)/i;
  const HISTORIC_HOUSE_MUSEUM_RE =
    /(بيت\s*(السناري|الكريتلية|الكريتليه|السحيمي|الرزاز|الهراوي|الهراوى|العيني|الأمة|الامة|جمال\s*الدين|أثر|ثقاف|الفن)|منزل\s*(الأمصيلي|الامصيلى|الهراوي|الهراوى|الست\s*وسيلة|زكريا|شاكر|إبراهيم\s*الأصيلي)|قصر\s)/i;

  function isExcluded(tags) {
    return Object.keys(tags).some(key => LIFECYCLE_PREFIX_RE.test(key)) ||
      tags.operational_status === "closed" || Object.hasOwn(tags, "end_date");
  }
  function hasArabicOrEnglishName(tags) {
    return Boolean(cleanText(tags["name:ar"]) || cleanText(tags["name:arz"]) ||
      cleanText(tags["name:en"]) || (cleanText(tags.name) && /[a-zA-Z\u0600-\u06FF]/.test(tags.name)));
  }
  function evaluateVerification(tags) {
    const present = EVIDENCE_KEYS.filter(key => cleanText(tags[key]));
    const missing = EVIDENCE_KEYS.filter(key => !cleanText(tags[key]));
    const score = present.length;
    const verified = score >= 2;
    return {
      score, maxScore: EVIDENCE_KEYS.length, verified,
      level: verified ? "high" : "low", label: verified ? "موثّق" : "غير مؤكد",
      reasons: present, missing, hardRejected: false, rejectedReasons: [],
    };
  }
  function normalizedName(name) {
    return String(name || "").normalize("NFKC").toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  function extractCompactOsmTags(tags) {
    const keys = [
      "amenity", "leisure", "tourism", "shop", "building", "historic",
      "landuse", "access", "office", "company", "industrial", "museum",
      "operator:type", "operator", "fee", "check_date", "place",
      "addr:housenumber", "addr:street", "healthcare", "religion",
      "junction", "highway",
    ];
    const out = {};
    for (const key of keys) {
      const val = cleanText(tags[key]);
      if (val) out[key] = val;
    }
    return out;
  }

  function canonicalCategoryGroup(rawCategory) {
    const c = String(rawCategory || "").trim().toLowerCase();
    if (!c) return null;
    if (/(cafe_complex|مجمع\s*كافيهات|ممشى\s*كافيهات)/.test(c)) return "cafe_complex";
    if (/(restaurant|fast_food|food_court|grill|kebab|steak|pizza|burger|seafood|diner|bistro|eatery|مطعم|مشويات|فاست\s*فود|food)/.test(c)) return "food";
    if (/(cafe|coffee|ice_cream|bakery|dessert|tea_house|كافيه|مقهى)/.test(c)) return "cafe";
    if (/(gym|fitness|sports|stadium|swimming|club|martial|yoga|crossfit|جيم|رياض|نادي\s*رياضي)/.test(c)) return "sports";
    if (/(cinema|movie|سينما)/.test(c)) return "cinema";
    if (/(theater|theatre|opera|concert|arts_centre|music_venue|performing|مسرح|أوبرا)/.test(c)) return "theater";
    if (/(mall|shopping|plaza|outlet|مول)/.test(c)) return "mall";
    if (/(park|garden|playground|beach|حديقة|متنزه)/.test(c)) return "park";
    if (/(museum|monument|attraction|viewpoint|landmark|historic|heritage|gallery|متحف|معلم|سياح)/.test(c)) return "attraction";
    if (/(entertainment|bowling|arcade|escape|theme_park|amusement|zoo|aquarium|water_park|ترفيه|ملاهي)/.test(c)) return "entertainment";
    if (/(residential|apartment|villa|house|real_estate|estate_agent|property|سكني|عقار|فيلا|شقة)/.test(c)) return "residential";
    if (/(office|corporate|cowork|bank|clinic|hospital|school|university|مكتب|شركة)/.test(c)) return "office";
    return c;
  }

  function areCategoriesCompatible(catA, catB) {
    const gA = canonicalCategoryGroup(catA);
    const gB = canonicalCategoryGroup(catB);
    if (!gA || !gB) return { compatible: true, reason: null, unknown: true };
    if (gA === gB) return { compatible: true, reason: null, unknown: false };
    // Minor acceptable cross-links (e.g. cafe/food, park/attraction, park/entertainment, mall/entertainment)
    const softPairs = new Set([
      "food|cafe", "cafe|food",
      "cafe_complex|cafe", "cafe|cafe_complex",
      "cafe_complex|food", "food|cafe_complex",
      "cafe_complex|mall", "mall|cafe_complex",
      "cafe_complex|entertainment", "entertainment|cafe_complex",
      "park|attraction", "attraction|park",
      "park|entertainment", "entertainment|park",
      "attraction|entertainment", "entertainment|attraction",
      "cinema|entertainment", "entertainment|cinema",
      "theater|attraction", "attraction|theater",
    ]);
    if (softPairs.has(`${gA}|${gB}`)) {
      return { compatible: true, reason: null, unknown: false };
    }
    return {
      compatible: false,
      reason: `تعارض تصنيف بين المصدرين (${gA} مقابل ${gB})`,
      unknown: false,
    };
  }

  function normalizePhoneDigits(phone) {
    if (!phone) return null;
    const digits = String(phone).replace(/\D/g, "");
    if (digits.length < 7) return null;
    return digits.slice(-9);
  }

  function websiteHost(rawUrl) {
    const valid = normalizeWebsiteUrl(rawUrl);
    if (!valid) return null;
    try {
      return new URL(valid).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      return null;
    }
  }

  function checkAddressCompatibility(addrA, addrB) {
    if (!cleanText(addrA) || !cleanText(addrB)) return { compatible: true, compared: false };
    const tokens = (s) => new Set(normalizedName(s).split(" ").filter((t) => t.length >= 2));
    const a = tokens(addrA);
    const b = tokens(addrB);
    if (!a.size || !b.size) return { compatible: true, compared: false };
    let overlap = 0;
    for (const tok of a) if (b.has(tok)) overlap++;
    return {
      compatible: overlap > 0,
      compared: true,
      overlap,
      reason: overlap > 0 ? null : "تعارض محتمل في العنوان بين المصدرين",
    };
  }

  function checkContactCompatibility(place, entry) {
    const conflicts = [];
    const matches = [];
    const pPhone = normalizePhoneDigits(place.phone);
    const ePhone = normalizePhoneDigits(entry.phone);
    if (pPhone && ePhone) {
      if (pPhone === ePhone) matches.push("تطابق الهاتف");
      else conflicts.push("اختلاف رقم الهاتف بين المصدرين");
    }
    const pHost = websiteHost(place.website);
    const eHost = websiteHost(entry.website);
    if (pHost && eHost) {
      if (pHost === eHost) matches.push("تطابق الموقع الإلكتروني");
      else conflicts.push("اختلاف الموقع الإلكتروني بين المصدرين");
    }
    return { matches, conflicts };
  }

  function buildGoogleMapsReviewUrl(place) {
    const parts = [place.name];
    if (typeof place.lat === "number" && typeof place.lng === "number") {
      parts.push(`${place.lat.toFixed(6)},${place.lng.toFixed(6)}`);
    } else if (place.address) {
      parts.push(place.address);
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.filter(Boolean).join(" "))}`;
  }

  const VISITABILITY_LABELS = {
    public: "متاح للعامة",
    restricted: "دخول مقيد / يحتاج تصريح",
    unknown: "إمكانية الدخول غير مؤكدة",
    closed: "مغلق / غير متاح للزيارة",
  };

  function evaluatePlaceQuality(place, { tags = null, matchInfo = null, review = null } = {}) {
    const t = tags || place.osm_tags || {};
    const nameText = [place.name, place.name_ar, place.name_en].filter(Boolean).join(" ");
    const reasons = [];
    const conflicts = [];

    // 1. Data completeness (keeps original OSM 0..6 evidence score SEPARATE!)
    const baseScore = Number.isFinite(place.verification?.score)
      ? place.verification.score
      : EVIDENCE_KEYS.filter((k) => cleanText(t[k])).length;
    const baseReasons = Array.isArray(place.verification?.reasons)
      ? place.verification.reasons.filter((r) => !/مطابقة Overture/.test(r))
      : EVIDENCE_KEYS.filter((k) => cleanText(t[k]));
    const baseMissing = Array.isArray(place.verification?.missing)
      ? place.verification.missing
      : EVIDENCE_KEYS.filter((k) => !cleanText(t[k]));
    const dataCompleteness = {
      score: baseScore,
      maxScore: EVIDENCE_KEYS.length,
      level: baseScore >= 4 ? "high" : baseScore >= 2 ? "medium" : "low",
      label: baseScore >= 4 ? "مرتفع" : baseScore >= 2 ? "متوسط" : "منخفض",
      reasons: baseReasons,
      missing: baseMissing,
      note: "وجود تليفون وموقع إلكتروني يرفع اكتمال البيانات فقط ولا يثبت صحة الموقع أو التصنيف.",
    };

    // Detect explicit tag conflicts inside OSM itself
    if (t.amenity === "restaurant" && (t.leisure === "fitness_centre" || t.leisure === "sports_centre")) {
      conflicts.push({ type: "category", reason: "تعارض وسوم OSM: مصنّف كمطعم ونشاط رياضي معًا" });
    }
    if (matchInfo?.conflicts?.length) {
      matchInfo.conflicts.forEach((c) => conflicts.push(c));
    }

    // Normalize review status/decision (supports legacy & new automated/human schema)
    const rawReviewDecision = review?.status || review?.decision || null;
    const reviewStatus =
      rawReviewDecision === "verified" || rawReviewDecision === "approved"
        ? "verified"
        : rawReviewDecision === "limited_data"
          ? "limited_data"
          : rawReviewDecision === "excluded" || rawReviewDecision === "exclude_from_outings"
            ? "excluded"
            : rawReviewDecision === "needs_review"
              ? "needs_review"
              : null;
    const reviewHasEvidence = Boolean(
      (Array.isArray(review?.evidenceLinks) && review.evidenceLinks.length > 0) ||
      cleanText(review?.evidenceSource),
    );
    const reviewDecisionSource = review?.decisionSource === "human" ? "human" : "automated";
    const parentPlaceId = cleanText(review?.parentPlaceId) || null;
    const parentPlaceName = cleanText(review?.parentPlaceName) || null;

    // 2. Hard exclusion rules (clear residential, real-estate, closed, abandoned, office, private, infra errors)
    let exclusionType = null;
    const isPrivateAccess = Boolean(place.access_private || t.access === "private" || t.access === "no");
    const isRestrictedAccess = t.access === "customers" || t.access === "permit" || t.access === "military";
    const isResidentialTag =
      RESIDENTIAL_BUILDINGS.has(String(t.building || "").toLowerCase()) &&
      !t.amenity && !t.shop && !t.leisure && t.tourism !== "museum";
    const isResidentialLanduse =
      t.landuse === "residential" &&
      !t.amenity && !t.shop && !t.leisure && t.tourism !== "museum" && t.tourism !== "attraction";
    const isEstateAgentTag = t.shop === "estate_agent" || t.shop === "real_estate";
    const isOfficeTag = Boolean(t.office) && !t.amenity && !t.leisure && t.tourism !== "museum";
    const isRealEstateName = REAL_ESTATE_RE.test(nameText);
    const isNumberedResidential = NUMBERED_RESIDENTIAL_RE.test(place.name || "");
    const isAbandonedName = ABANDONED_NAME_RE.test(nameText);
    const isStreetNameOnly = STREET_NAME_ONLY_RE.test(String(place.name || "").trim()) &&
      (place.category === "attraction" || place.category === "park");
    const isNonOutingInfra =
      (place.category === "attraction" || place.category === "park") &&
      NON_OUTING_INFRA_RE.test(String(place.name || "").trim());
    const isPrivateDwellingTag = t.place === "house" || t.place === "isolated_dwelling";
    const isAccommodationNotOuting = t.tourism === "apartment" || t.tourism === "guest_house" || t.tourism === "chalet";

    const hasExternalEvidence = Boolean(
      matchInfo?.verifiedBoth ||
      (reviewStatus === "verified" && reviewHasEvidence) ||
      place.wikidata || t.wikidata ||
      place.wikipedia || t.wikipedia,
    );

    const hasStrongPublicEvidence = Boolean(
      hasExternalEvidence ||
      t.tourism === "museum" ||
      t.museum ||
      t.operator === "Bibliotheca Alexandrina" ||
      t["operator:type"] === "public" ||
      cleanText(t.fee) ||
      parentPlaceName,
    );

    const hasPublicOutingCategory =
      ["restaurant", "cafe", "cafe_complex", "cinema", "theater", "mall", "entertainment", "sports"].includes(place.category);
    const isRecognizableLandmarkName =
      KNOWN_LANDMARK_NAME_RE.test(nameText) || HISTORIC_HOUSE_MUSEUM_RE.test(nameText);
    const isParkOrGarden = place.category === "park";

    const isHumanApproved = reviewDecisionSource === "human" && reviewStatus === "verified" && reviewHasEvidence;
    const isHumanRejected = reviewDecisionSource === "human" && reviewStatus === "excluded";
    const isHumanNeedsReview = reviewDecisionSource === "human" && reviewStatus === "needs_review";

    if (isHumanRejected || reviewStatus === "excluded") {
      exclusionType = "review_excluded";
      reasons.push(review?.reason || "تم استبعاده بقرار مراجعة موثّق");
    } else if (isBannedCompanyName(place, t)) {
      exclusionType = "office";
      reasons.push("شركة أو كيان إداري/تجاري وليس وجهة خروج عامة");
    } else if (isBannedMarketPlace(place, t)) {
      exclusionType = "non_outing";
      reasons.push("سوق أو متجر بيع وليس مكانًا للخروج");
    } else if (isBannedCommercialCenter(place, t)) {
      exclusionType = "non_outing";
      reasons.push("مركز تجاري أو متجر غير مصنف كمول");
    } else if (!isHumanApproved) {
      if (isAbandonedName) {
        exclusionType = "closed";
        reasons.push("اسم المكان يشير إلى أنه مهجور أو مغلق أو تحت الإنشاء");
      } else if (isPrivateAccess) {
        exclusionType = "private";
        reasons.push("مغلق أو دخول خاص (access=private/no)");
      } else if (isEstateAgentTag || isRealEstateName) {
        exclusionType = "residential";
        reasons.push("مؤشر واضح على عقار للبيع/الإيجار أو نشاط عقاري");
      } else if (isResidentialTag || isResidentialLanduse || isPrivateDwellingTag || isAccommodationNotOuting) {
        exclusionType = "residential";
        reasons.push("مبنى أو استخدام سكني وليس مكانًا للخروج العام");
      } else if (isOfficeTag) {
        exclusionType = "office";
        reasons.push("مكتب أو نشاط إداري وليس وجهة خروج عامة");
      } else if (isStreetNameOnly) {
        exclusionType = "street";
        reasons.push("اسم شارع أو تقاطع مصنّف بالخطأ كمعلم سياحي أو حديقة");
      } else if (isNonOutingInfra && !hasExternalEvidence) {
        exclusionType = "infrastructure";
        reasons.push("بنية تحتية أو موقع غير مخصص للخروج مصنّف بالخطأ كمعلم");
      } else if (
        (isParkOrGarden || place.category === "attraction") &&
        !hasExternalEvidence &&
        (String(t.junction || "").toLowerCase() === "roundabout" ||
          String(t.junction || "").toLowerCase() === "circular" ||
          String(t.highway || "").toLowerCase() === "turning_circle" ||
          ((String(t.landuse || "").toLowerCase() === "grass" ||
            String(t.landuse || "").toLowerCase() === "village_green") &&
            !t.tourism &&
            !t.amenity) ||
          /(?:^|\s)(?:دوار|صيني[ةه]|صينيه|مسطح\s*أخضر|جزير[ةه]\s*خضراء|roundabout|traffic\s*(?:circle|island)|green\s*median)(?:\s|$)/i.test(
            nameText,
          ))
      ) {
        exclusionType = "infrastructure";
        reasons.push("ميدان أو دائرة خضراء سكنية غير مخصصة للخروج");
      } else if (isNumberedResidential && !hasStrongPublicEvidence && !hasPublicOutingCategory) {
        exclusionType = "residential";
        reasons.push("نمط وحدة سكنية/عمارة مرقّمة بدون أدلة وصول عام");
      }
    }

    // 3. Suspicious / needs-review rules (NO blanket hiding of tourism=attraction or historic=monument!)
    let needsReviewReason = null;
    if (!exclusionType && (isHumanNeedsReview || reviewStatus === "needs_review")) {
      needsReviewReason = review?.reason || "موضوع للمراجعة بسبب تعارض أو نقص جوهري في الأدلة";
    } else if (!exclusionType && !isHumanApproved && conflicts.length > 0) {
      needsReviewReason = conflicts.map((c) => c.reason).join(" · ");
    } else if (!exclusionType && reviewStatus !== "verified" && reviewStatus !== "limited_data") {
      const isAttractionOrMonument =
        place.category === "attraction" &&
        t.tourism !== "museum" &&
        !t.museum &&
        place.subcategory !== "متحف";
      const isViewpointOnly = place.subcategory === "إطلالة" || t.tourism === "viewpoint";
      const hasVillaOrHomeName =
        PRIVATE_HOME_NAME_RE.test(String(place.name || "").trim()) &&
        !HISTORIC_HOUSE_MUSEUM_RE.test(String(place.name || "").trim());

      if (hasVillaOrHomeName && !hasStrongPublicEvidence && !hasPublicOutingCategory && !isParkOrGarden) {
        needsReviewReason = "الاسم يشير إلى فيلا أو منزل دون أدلة كافية على أنه مفتوح للزيارة العامة";
      } else if (hasVillaOrHomeName && isParkOrGarden && !hasStrongPublicEvidence) {
        needsReviewReason = "الاسم يشير إلى منزل/فيلا رغم تصنيفه كحديقة — يحتاج مراجعة";
      } else if (isAttractionOrMonument && !isViewpointOnly && !hasStrongPublicEvidence && !isRecognizableLandmarkName) {
        needsReviewReason = "سجل سياحي/تاريخي دون اسم معلم واضح أو أدلة خارجية كافية لتحديد طبيعته";
      }
    }

    // 4. Independent Existence Confidence (missing phone/website NEVER penalizes real landmark!)
    let existenceLevel = "low";
    const existenceReasons = [];
    if (matchInfo?.verifiedBoth) {
      existenceLevel = "high";
      existenceReasons.push("تطابق متوافق بين OSM وOverture (دون افتراض استقلاليتهما دائمًا)");
    } else if (reviewStatus === "verified" && reviewHasEvidence) {
      existenceLevel = "high";
      existenceReasons.push(
        reviewDecisionSource === "human"
          ? "مراجعة بشرية موثّقة بالأدلة"
          : "تحقق آلي مدعوم بمصادر خارجية متوافقة",
      );
    } else if (place.wikidata || t.wikidata || place.wikipedia || t.wikipedia || t.tourism === "museum" || t["operator:type"] === "public") {
      existenceLevel = "high";
      existenceReasons.push("مرجع عام أو مؤسسة/متحف معروف");
    } else if (parentPlaceName || isRecognizableLandmarkName || isParkOrGarden || hasPublicOutingCategory) {
      existenceLevel = "medium";
      existenceReasons.push(
        parentPlaceName
          ? `معلم موثّق ضمن ${parentPlaceName}`
          : "تصنيف خروج صريح على OpenStreetMap دون تعارضات",
      );
    } else if (cleanText(t.check_date)) {
      existenceLevel = "medium";
      existenceReasons.push("تم فحصه على OpenStreetMap");
    } else {
      existenceLevel = "low";
      existenceReasons.push("بيانات أولية محدودة من مصدر واحد");
    }
    if (conflicts.length > 0 && !isHumanApproved) {
      existenceLevel = "low";
      existenceReasons.push("توجد تعارضات تتطلب مراجعة");
    }
    const existenceConfidence = {
      level: existenceLevel,
      label: existenceLevel === "high" ? "مرتفعة" : existenceLevel === "medium" ? "متوسطة" : "منخفضة",
      reasons: existenceReasons,
      independenceAssumed: false,
    };

    // 5. Independent Location Confidence (phone+website alone NEVER make location high!)
    let locLevel = "low";
    const locReasons = [];
    const hasStreet = Boolean(cleanText(t["addr:street"]) || cleanText(place.address));
    const hasHouseNum = Boolean(cleanText(t["addr:housenumber"]));
    if (conflicts.some((c) => c.type === "location" || c.type === "address")) {
      locLevel = "low";
      locReasons.push("يوجد تعارض محتمل في الموقع أو العنوان");
    } else if (reviewStatus === "needs_review" && /موقع|google maps|إحداثيات/i.test(review?.reason || "")) {
      locLevel = "low";
      locReasons.push("بلاغ تعارض موقع — يلزم تحقق إضافي");
    } else if (matchInfo?.verifiedBoth && typeof matchInfo.distanceMeters === "number" && matchInfo.distanceMeters <= 120) {
      locLevel = "high";
      locReasons.push(`تطابق إحداثيات بين المصدرين ضمن ${matchInfo.distanceMeters} م`);
    } else if (reviewStatus === "verified" && review?.relevance?.location === "matched") {
      locLevel = "high";
      locReasons.push("إحداثيات متوافقة مع مصدر التحقق");
    } else if (parentPlaceName) {
      locLevel = "high";
      locReasons.push(`مرتبط جغرافيًا داخل ${parentPlaceName}`);
    } else if (hasStreet && (hasHouseNum || cleanText(t.check_date) || place.wikidata || cleanText(place.opening_hours))) {
      locLevel = "medium";
      locReasons.push("يتوفر شارع وتفاصيل موقع إضافية على OSM");
    } else if (place.wikidata || place.wikipedia || cleanText(t.check_date)) {
      locLevel = "medium";
      locReasons.push("مرتبط بمرجع جغرافي أو فحص على OSM");
    } else {
      locLevel = "low";
      locReasons.push("إحداثيات من OSM فقط دون تأكيد مصدر ثانٍ");
    }
    const locationConfidence = {
      level: locLevel,
      label: locLevel === "high" ? "مرتفعة" : locLevel === "medium" ? "متوسطة" : "منخفضة",
      reasons: locReasons,
    };

    // 6. Independent Category Confidence
    let catLevel = "medium";
    const catReasons = [];
    if (conflicts.some((c) => c.type === "category")) {
      catLevel = "low";
      catReasons.push("يوجد تعارض في تصنيف المكان");
    } else if (reviewStatus === "verified" && review?.relevance?.category === "matched") {
      catLevel = "high";
      catReasons.push("تصنيف متوافق مع مصدر التحقق");
    } else if (matchInfo?.verifiedBoth) {
      catLevel = "high";
      catReasons.push("توافق التصنيف بين OSM وOverture");
    } else if (t.tourism === "museum" || t.museum || t.amenity || t.leisure || t.shop) {
      catLevel = "medium";
      catReasons.push("وسم تصنيف صريح على OpenStreetMap");
    } else if (isRecognizableLandmarkName) {
      catLevel = "medium";
      catReasons.push("اسم وتصنيف متسقان لمعلم معروف");
    } else {
      catLevel = "low";
      catReasons.push("وسم عام يحتاج تأكيد طبيعة النشاط");
    }
    const categoryConfidence = {
      level: catLevel,
      label: catLevel === "high" ? "مرتفعة" : catLevel === "medium" ? "متوسطة" : "منخفضة",
      reasons: catReasons,
    };

    // 7. Independent Visitability Status (NEVER guess "open now"!)
    let visitStatus = "unknown";
    let visitNote = "حالة الدخول ومواعيد العمل الحالية غير مؤكدة من المصدر — لا نفترض أنه مفتوح الآن.";
    if (review?.visitability && VISITABILITY_LABELS[review.visitability]) {
      visitStatus = review.visitability;
      if (visitStatus === "public") {
        visitNote = cleanText(place.opening_hours)
          ? `مفتوح للجمهور (مواعيد مسجّلة على OSM: ${place.opening_hours}).`
          : "وجهة عامة عادةً؛ يُنصح بالتأكد من مواعيد العمل الحالية قبل الزيارة.";
      } else if (visitStatus === "restricted") {
        visitNote = "الدخول مقيد أو يتطلب تذكرة/تصريحًا — يُنصح بالتأكيد قبل الذهاب.";
      } else if (visitStatus === "closed") {
        visitNote = "المكان مسجّل كمغلق أو غير متاح للزيارة حاليًا.";
      } else if (parentPlaceName) {
        visitNote = `معلم داخل ${parentPlaceName} — إمكانية دخوله المباشر تحتاج تأكيدًا.`;
      }
    } else if (exclusionType === "closed") {
      visitStatus = "closed";
      visitNote = "المكان مغلق أو مهجور أو تحت الإنشاء.";
    } else if (exclusionType === "private" || isRestrictedAccess) {
      visitStatus = "restricted";
      visitNote = isPrivateAccess
        ? "دخول خاص أو مغلق أمام الجمهور (access=private/no)."
        : "الدخول قد يكون مقيدًا أو مشروطًا بتصريح.";
    } else if (exclusionType) {
      visitStatus = "closed";
      visitNote = "غير متاح كوجهة خروج عامة.";
    } else if (t.tourism === "museum" || t["operator:type"] === "public" || isParkOrGarden || hasPublicOutingCategory) {
      visitStatus = "public";
      visitNote = cleanText(place.opening_hours)
        ? `وجهة عامة (مواعيد مسجّلة على OSM: ${place.opening_hours}).`
        : "وجهة عامة دون مواعيد عمل مؤكدة حاليًا — يُنصح بالتأكد قبل الذهاب.";
    } else if (parentPlaceName) {
      visitStatus = "unknown";
      visitNote = `معلم داخل ${parentPlaceName} — إمكانية الدخول تحتاج تأكيدًا.`;
    }
    const visitability = {
      status: visitStatus,
      label: VISITABILITY_LABELS[visitStatus],
      note: visitNote,
      openNowKnown: false,
      parentPlaceId,
      parentPlaceName,
    };

    // 8. Outing Suitability
    let suitability;
    if (exclusionType) {
      suitability = {
        suitable: false,
        level: "excluded",
        label: exclusionType === "residential" ? "سكني / عقار غير مناسب للخروج" : "غير مناسب للخروج",
        exclusionType,
        reasons,
      };
    } else if (needsReviewReason) {
      suitability = {
        suitable: false,
        level: "review",
        label: "يحتاج مراجعة قبل العرض",
        exclusionType: conflicts.length ? "conflict" : "insufficient_evidence",
        reasons: [needsReviewReason],
      };
    } else {
      suitability = {
        suitable: true,
        level: hasExternalEvidence || t.tourism === "museum" ? "high" : "medium",
        label: parentPlaceName
          ? `معلم داخل ${parentPlaceName}`
          : hasExternalEvidence || t.tourism === "museum"
            ? "مناسب للخروج وموثّق"
            : "مناسب للخروج (بيانات محدودة)",
        exclusionType: null,
        reasons: [
          review?.reason ||
            (parentPlaceName
              ? `مرتبط بـ ${parentPlaceName} دون مؤشرات سكنية أو تعارضات`
              : "تصنيف خروج معقول دون مؤشرات سكنية أو تعارضات"),
        ],
      };
    }

    // 9. Unified 4 Quality Statuses: verified | limited_data | needs_review | excluded
    // NOTE: phone+website alone NEVER grant verified!
    let status;
    let statusLabel;
    let level;
    let verifiedFlag = false;
    if (exclusionType) {
      status = "excluded";
      statusLabel = "مستبعد";
      level = "low";
      verifiedFlag = false;
    } else if (needsReviewReason) {
      status = "needs_review";
      statusLabel = "يحتاج مراجعة";
      level = "warn";
      verifiedFlag = false;
    } else if (
      matchInfo?.verifiedBoth ||
      (reviewStatus === "verified" && reviewHasEvidence) ||
      place.wikidata || t.wikidata ||
      place.wikipedia || t.wikipedia ||
      t.tourism === "museum" || t.museum ||
      t["operator:type"] === "public"
    ) {
      status = "verified";
      statusLabel = matchInfo?.verifiedBoth ? "موثّق من المصدرين" : "موثّق";
      level = "high";
      verifiedFlag = true;
    } else {
      status = "limited_data";
      statusLabel = "بيانات محدودة";
      level = "medium";
      verifiedFlag = false;
    }

    return {
      status,
      statusLabel,
      level,
      verified: verifiedFlag,
      suitableForOuting: suitability.suitable,
      dataCompleteness,
      existenceConfidence,
      locationConfidence,
      categoryConfidence,
      outingSuitability: suitability,
      visitability,
      parentPlaceId,
      parentPlaceName,
      conflicts,
      review: review
        ? {
            decision: review.decision || review.status || null,
            status: reviewStatus,
            decisionSource: reviewDecisionSource,
            confirmedCategory: review.confirmedCategory || null,
            reason: review.reason || null,
            reviewedAt: review.evidenceCheckedAt || review.reviewedAt || null,
            evidenceSource: review.evidenceSource || review.sourceType || null,
            evidenceLinks: Array.isArray(review.evidenceLinks) ? review.evidenceLinks : [],
            relevance: review.relevance || null,
            visitability: review.visitability || null,
            parentPlaceId,
            parentPlaceName,
            priority: review.priority || null,
          }
        : null,
      googleMapsReviewUrl: buildGoogleMapsReviewUrl(place),
      manualVerificationRequired: status !== "verified",
    };
  }

  function createSearchError(message, code, cause) {
    const err = new Error(message);
    err.code = code || "SEARCH_FAILED";
    if (cause) err.cause = cause;
    return err;
  }

  function isAbortError(err) {
    return Boolean(err && (err.name === "AbortError" || err.code === "ABORTED"));
  }

  async function loadVerificationIndex() {
    if (!verificationIndexUrl) return {};
    if (verificationIndexPromise) return verificationIndexPromise;
    verificationIndexPromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(verificationIndexUrl, { signal: controller.signal });
        if (!response.ok) {
          verificationIndexPromise = null;
          return {};
        }
        const json = await response.json();
        return json && typeof json === "object" && !Array.isArray(json) ? json : {};
      } catch {
        verificationIndexPromise = null;
        return {};
      } finally {
        clearTimeout(timer);
      }
    })();
    return verificationIndexPromise;
  }

  async function loadPlaceReviews() {
    if (!placeReviewsUrl) return {};
    if (placeReviewsPromise) return placeReviewsPromise;
    placeReviewsPromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(placeReviewsUrl, { signal: controller.signal });
        if (!response.ok) {
          placeReviewsPromise = null;
          return {};
        }
        const json = await response.json();
        const reviews = json?.reviews && typeof json.reviews === "object" ? json.reviews : {};
        return reviews;
      } catch {
        placeReviewsPromise = null;
        return {};
      } finally {
        clearTimeout(timer);
      }
    })();
    return placeReviewsPromise;
  }

  async function loadCuratedPlaces() {
    if (!curatedPlacesUrl) return [];
    if (curatedPlacesPromise) return curatedPlacesPromise;
    curatedPlacesPromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(curatedPlacesUrl, { signal: controller.signal });
        if (!response.ok) {
          curatedPlacesPromise = null;
          return [];
        }
        const json = await response.json();
        return Array.isArray(json?.places) ? json.places : [];
      } catch {
        curatedPlacesPromise = null;
        return [];
      } finally {
        clearTimeout(timer);
      }
    })();
    return curatedPlacesPromise;
  }

  function curatedMatchesLocation(item, userLocation, radiusKm = 5) {
    if (!userLocation || !Number.isFinite(userLocation.lat) || !Number.isFinite(userLocation.lng)) {
      return false;
    }
    const hasCoords =
      typeof item?.lat === "number" &&
      typeof item?.lng === "number" &&
      Number.isFinite(item.lat) &&
      Number.isFinite(item.lng);
    if (hasCoords && !item.areaScoped) {
      const d = haversineKm(userLocation, item);
      return typeof d === "number" && d <= radiusKm + 0.5;
    }
    const ma = item?.matchArea;
    if (!ma) {
      if (hasCoords) {
        const d = haversineKm(userLocation, item);
        return typeof d === "number" && d <= radiusKm + 0.5;
      }
      return false;
    }
    if (Array.isArray(ma.bbox) && ma.bbox.length === 4) {
      const [s, w, n, e] = ma.bbox;
      if (userLocation.lat >= s && userLocation.lat <= n && userLocation.lng >= w && userLocation.lng <= e) {
        return true;
      }
    }
    if (ma.referenceCenter && Number.isFinite(ma.referenceCenter.lat) && Number.isFinite(ma.referenceCenter.lng)) {
      const d = haversineKm(userLocation, ma.referenceCenter);
      // Include broader Giza searches (e.g. 20 km radius) without leaking into Cairo or unrelated governorates
      if (typeof d === "number" && d <= radiusKm + 5) {
        return true;
      }
    }
    return false;
  }

  function buildCuratedPlaceRecord(item, userLocation) {
    const hasCoords =
      typeof item.lat === "number" &&
      typeof item.lng === "number" &&
      Number.isFinite(item.lat) &&
      Number.isFinite(item.lng);
    const distanceKm = hasCoords && userLocation ? haversineKm(userLocation, item) : null;
    const cat = CATEGORY_META[item.category] ? item.category : "cafe_complex";
    const categoryLabel = CATEGORY_META[cat]?.label || cat;
    const hasCoordsVerified = hasCoords && item.coordinatesVerified !== false;
    const quality = {
      status: hasCoordsVerified ? "verified" : "limited_data",
      statusLabel: hasCoordsVerified ? "موثّق" : "بيانات محدودة (الإحداثيات قيد التأكيد)",
      level: hasCoordsVerified ? "high" : "medium",
      verified: hasCoordsVerified,
      suitableForOuting: true,
      dataCompleteness: {
        score: [item.phone, item.website, item.opening_hours, item.address].filter(Boolean).length,
        maxScore: 6,
        level: "medium",
        label: "متوسط",
        reasons: [
          hasCoordsVerified && "coordinates",
          item.phone && "phone",
          item.website && "website",
          item.opening_hours && "opening_hours",
          item.address && "addr:street",
        ].filter(Boolean),
        missing: [!hasCoords && "coordinates", !item.opening_hours && "opening_hours", !item.website && "website"].filter(Boolean),
        note: hasCoordsVerified
          ? item.coordinateNote || "تم تأكيد الإحداثيات من رابط Google Maps."
          : "الإحداثيات العشرية الدقيقة لم يتم تأكيدها بعد من خرائط OSM أو Google Maps API — لا نخترع إحداثيات غير مؤكدة.",
      },
      existenceConfidence: {
        level: "high",
        label: "مرتفعة",
        reasons: [item.evidenceSource || "موثّق عبر أدلة متعددة مستقلة"],
        independenceAssumed: false,
      },
      locationConfidence: {
        level: hasCoordsVerified ? "high" : "low",
        label: hasCoordsVerified ? "مرتفعة" : "منخفضة",
        reasons: [
          hasCoordsVerified
            ? item.coordinateNote || "إحداثيات مؤكدة"
            : item.coordinateNote || "لم تتوفر إحداثيات عشرية دقيقة مؤكدة — مرتبط بنطاق المنطقة فقط.",
        ],
      },
      categoryConfidence: {
        level: "high",
        label: "مرتفعة",
        reasons: [`التصنيف مؤكد من مصادر متعددة: ${item.subcategory || categoryLabel}`],
      },
      outingSuitability: {
        suitable: true,
        level: "high",
        label: item.parentPlaceName ? `داخل ${item.parentPlaceName}` : "وجهة خروج موثّقة",
        exclusionType: null,
        reasons: [item.description || item.evidenceSource || "وجهة خروج عامة"],
      },
      visitability: {
        status: item.visitability || "public",
        label: VISITABILITY_LABELS[item.visitability || "public"] || "متاح للعامة",
        note: item.opening_hours
          ? `وجهة عامة (المواعيد المنشورة: ${item.opening_hours}) — يُنصح بالتأكد قبل الزيارة.`
          : "وجهة عامة دون مواعيد عمل مؤكدة حاليًا — يُنصح بالتأكد قبل الذهاب.",
        openNowKnown: false,
        parentPlaceId: item.parentPlaceId || null,
        parentPlaceName: item.parentPlaceName || null,
      },
      parentPlaceId: item.parentPlaceId || null,
      parentPlaceName: item.parentPlaceName || null,
      conflicts: [],
      review: {
        decision: "approved",
        status: hasCoordsVerified ? "verified" : "limited_data",
        decisionSource: "automated",
        confirmedCategory: cat,
        reason: item.coordinateNote || item.description || "مضاف من دليل موثّق لعدم وجوده في OpenStreetMap",
        reviewedAt: item.reviewedAt || null,
        evidenceSource: item.evidenceSource || "أدلة ومواقع متعددة",
        evidenceLinks: Array.isArray(item.evidenceLinks) ? item.evidenceLinks : [],
        relevance: { location: hasCoordsVerified ? "matched" : "unconfirmed", category: "matched" },
        visitability: item.visitability || "public",
        parentPlaceId: item.parentPlaceId || null,
        parentPlaceName: item.parentPlaceName || null,
      },
      googleMapsReviewUrl: item.googleMapsUrl || buildGoogleMapsReviewUrl(item),
      manualVerificationRequired: !hasCoordsVerified,
    };

    return {
      id: item.id,
      name: item.name,
      name_ar: item.name_ar || item.name,
      name_en: item.name_en || null,
      aliases: Array.isArray(item.aliases) ? item.aliases : [],
      category: cat,
      subcategory: item.subcategory || categoryLabel,
      cuisine: item.cuisine || null,
      description: item.description || null,
      lat: hasCoords ? Number(item.lat.toFixed(6)) : null,
      lng: hasCoords ? Number(item.lng.toFixed(6)) : null,
      coordinatesVerified: hasCoordsVerified,
      coordinateNote: item.coordinateNote || null,
      areaScoped: Boolean(item.areaScoped || !hasCoords),
      governorateId: item.governorateId || null,
      governorateName: item.governorateName || null,
      city: item.city || null,
      district: item.district || null,
      address: item.address || null,
      postalCode: item.postalCode || null,
      opening_hours: item.opening_hours || null,
      phone: item.phone || null,
      website: normalizeWebsiteUrl(item.website),
      access_private: Boolean(item.access_private),
      distance_km: typeof distanceKm === "number" ? Number(distanceKm.toFixed(2)) : null,
      image: `img/categories/${cat}.svg`,
      containedVenues: Array.isArray(item.containedVenues) ? item.containedVenues : [],
      parentPlaceId: item.parentPlaceId || null,
      parentPlaceName: item.parentPlaceName || null,
      osm_tags: {},
      source: item.source || "Curated Directory",
      sourceType: item.sourceType || "verified-curated",
      matchSource: "curated",
      singleSource: false,
      osm_url: null,
      quality,
      verification: {
        score: quality.dataCompleteness.score,
        maxScore: 6,
        verified: quality.verified,
        status: quality.status,
        level: quality.level,
        label: quality.statusLabel,
        reasons: quality.dataCompleteness.reasons,
        missing: quality.dataCompleteness.missing,
      },
    };
  }

  async function mergeCuratedPlaces(places, userLocation, radiusKm = 5) {
    const list = Array.isArray(places) ? [...places] : [];
    const curatedList = await loadCuratedPlaces();
    if (!curatedList.length) return list;

    const existingIds = new Set(list.map((p) => p.id));
    const existingNames = new Set();
    for (const p of list) {
      [p.name, p.name_ar, p.name_en].filter(Boolean).forEach((n) => {
        const key = normalizedName(n);
        if (key) existingNames.add(key);
      });
    }

    for (const item of curatedList) {
      if (!item || !item.id || existingIds.has(item.id)) continue;
      if (!curatedMatchesLocation(item, userLocation, radiusKm)) continue;

      // Avoid duplicating if the same venue already exists in live/local OSM data
      const itemCoreNames = [item.name, item.name_ar, item.name_en]
        .filter(Boolean)
        .map(normalizedName)
        .filter(Boolean);
      const isDuplicate = itemCoreNames.some((k) => {
        if (!existingNames.has(k)) return false;
        // For "Water Park", only treat as duplicate if an existing OSM entry shares the name AND is near Waslet Dahshour / 6 October
        return list.some((p) => {
          const pNames = [p.name, p.name_ar, p.name_en].filter(Boolean).map(normalizedName);
          if (!pNames.includes(k)) return false;
          if (item.matchArea?.bbox && typeof p.lat === "number" && typeof p.lng === "number") {
            const [s, w, n, e] = item.matchArea.bbox;
            return p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e;
          }
          return true;
        });
      });
      if (isDuplicate) continue;

      list.push(buildCuratedPlaceRecord(item, userLocation));
      existingIds.add(item.id);
    }

    return list;
  }

  async function applySourceVerification(places) {
    const [index, reviews] = await Promise.all([loadVerificationIndex(), loadPlaceReviews()]);
    return places.map((rawPlace) => {
      const review = reviews[rawPlace.id] || null;
      // Apply confirmed category ONLY when review is approved with recorded evidence
      let place = rawPlace;
      if (
        review &&
        (review.decision === "approved" || review.status === "verified") &&
        (review.evidenceSource || (Array.isArray(review.evidenceLinks) && review.evidenceLinks.length > 0)) &&
        review.confirmedCategory &&
        CATEGORY_META[review.confirmedCategory] &&
        review.confirmedCategory !== "all"
      ) {
        place = {
          ...place,
          category: review.confirmedCategory,
          subcategory: CATEGORY_META[review.confirmedCategory].label,
          image: `img/categories/${review.confirmedCategory}.svg`,
        };
      }

      const entry = index[place.id];
      const names = (p) => [p.name, p.name_ar, p.name_en].filter(Boolean).map(normalizedName).filter(Boolean);
      const entryLat = entry ? Number(entry.lat) : NaN;
      const entryLng = entry ? Number(entry.lon ?? entry.lng) : NaN;
      const hasEntryCoords = Number.isFinite(entryLat) && Number.isFinite(entryLng);
      const sameName = Boolean(entry) && names(place).some((name) => names(entry).includes(name));
      const distance = hasEntryCoords ? haversineKm(place, { lat: entryLat, lng: entryLng }) : null;

      let matchInfo = { verifiedBoth: false, conflicts: [], distanceMeters: null };
      let nextPhone = place.phone;
      let nextWebsite = place.website;
      let matchSource = "osm-only";
      let singleSource = true;
      let overtureId = null;

      if (entry) {
        const entryCat = entry.overtureCategory || entry.category || null;
        const catCheck = areCategoriesCompatible(place.category, entryCat);
        const addrCheck = checkAddressCompatibility(place.address, entry.address);
        const contactCheck = checkContactCompatibility(place, entry);

        if (sameName && distance !== null && distance <= 0.12) {
          matchInfo.distanceMeters = Math.round(distance * 1000);
          if (entry.conflict || !catCheck.compatible) {
            matchSource = "conflict";
            singleSource = false;
            matchInfo.conflicts.push({
              type: "category",
              reason: entry.conflictReason || catCheck.reason || "تعارض تصنيف بين OSM وOverture",
            });
          } else if (addrCheck.compared && !addrCheck.compatible) {
            matchSource = "conflict";
            singleSource = false;
            matchInfo.conflicts.push({
              type: "address",
              reason: addrCheck.reason,
            });
          } else {
            matchInfo.verifiedBoth = true;
            matchSource = "both";
            singleSource = false;
            overtureId = entry.overtureId ?? null;
            nextPhone = cleanText(place.phone) || cleanText(entry.phone);
            nextWebsite = cleanText(place.website) || normalizeWebsiteUrl(entry.website);
            if (contactCheck.conflicts.length) {
              // Record contact discrepancy transparently without inventing a value
              matchInfo.contactWarnings = contactCheck.conflicts;
            }
          }
        } else if (sameName && distance !== null && distance > 0.12) {
          matchSource = "osm-only";
          singleSource = true;
        }
      }

      const quality = evaluatePlaceQuality(
        { ...place, phone: nextPhone, website: nextWebsite },
        { tags: place.osm_tags || {}, matchInfo, review },
      );

      // Keep original OSM score untouched!
      const originalScore = Number.isFinite(place.verification?.score)
        ? place.verification.score
        : quality.dataCompleteness.score;
      const originalMaxScore = Number.isFinite(place.verification?.maxScore)
        ? place.verification.maxScore
        : quality.dataCompleteness.maxScore;
      const baseReasons = Array.isArray(place.verification?.reasons)
        ? place.verification.reasons.filter((r) => r !== "مطابقة Overture")
        : quality.dataCompleteness.reasons;
      const nextReasons = matchInfo.verifiedBoth
        ? [...baseReasons, "مطابقة Overture متوافقة"]
        : baseReasons;

      return {
        ...place,
        phone: nextPhone,
        website: nextWebsite,
        matchSource,
        singleSource,
        overtureId,
        sources: {
          osm: {
            id: place.id,
            updatedAt: place.osm_updated_at || null,
          },
          overture: matchInfo.verifiedBoth || matchSource === "conflict"
            ? {
                id: entry?.overtureId ?? null,
                updatedAt: entry?.overtureUpdatedAt || null,
                confidence: entry?.overtureConfidence ?? null,
              }
            : null,
          independenceAssumed: false,
        },
        quality,
        verification: {
          ...place.verification,
          score: originalScore,
          maxScore: originalMaxScore,
          verified: quality.verified,
          status: quality.status,
          level: quality.level,
          label: quality.statusLabel,
          reasons: nextReasons,
          missing: quality.dataCompleteness.missing,
        },
      };
    });
  }

  function normalizeWebsiteUrl(raw) {
    const cleaned = cleanText(raw);
    if (!cleaned) return null;
    if (/\s/.test(cleaned) || cleaned.includes("@") || /^(none|null|n\/a|no|-)+$/i.test(cleaned)) {
      return null;
    }
    const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned.replace(/^\/+/, "")}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      if (!parsed.hostname || !parsed.hostname.includes(".") || parsed.hostname === "localhost") {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  function pickValidWebsite(tags) {
    const candidates = [
      tags.website,
      tags["contact:website"],
      tags["contact:facebook"],
      tags["contact:instagram"],
    ];
    for (const c of candidates) {
      const url = normalizeWebsiteUrl(c);
      if (url) return url;
    }
    return null;
  }

  function normalizeElement(el, userLocation) {
    const tags = el.tags || {};
    const name = pickName(tags);
    if (!name || !hasArabicOrEnglishName(tags) || isExcluded(tags)) return null;

    const lat = typeof el.lat === "number" ? el.lat : el.center?.lat;
    const lng = typeof el.lon === "number" ? el.lon : el.center?.lon;
    if (typeof lat !== "number" || typeof lng !== "number") return null;

    const cls = classifyElement(tags);
    if (!cls) return null;
    if (isBannedCompanyMarketOrCenter({ name, name_ar: cleanText(tags["name:ar"]) || cleanText(tags["name:arz"]), name_en: cleanText(tags["name:en"]), category: cls.category, subcategory: cls.subcategory, osm_tags: tags }, tags)) {
      return null;
    }

    const verification = evaluateVerification(tags);
    if (verification.hardRejected) return null;

    const distanceKm = userLocation
      ? haversineKm(userLocation, { lat, lng })
      : null;

    return {
      id: `${el.type}/${el.id}`,
      name,
      name_ar: cleanText(tags["name:ar"]) || cleanText(tags["name:arz"]),
      name_en: cleanText(tags["name:en"]) || (cleanText(tags.name) !== name ? cleanText(tags.name) : null),
      category: cls.category,
      subcategory: cls.subcategory,
      cuisine: cleanText(tags.cuisine),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      address: buildAddress(tags),
      opening_hours: cleanText(tags.opening_hours),
      phone:
        cleanText(tags.phone) ||
        cleanText(tags["contact:phone"]) ||
        cleanText(tags.mobile),
      website: pickValidWebsite(tags),
      access_private: tags.access === "private" || tags.access === "no",
      distance_km: typeof distanceKm === "number" ? Number(distanceKm.toFixed(2)) : null,
      image: `img/categories/${cls.category}.svg`,
      osm_image: cleanText(tags.image),
      wikimedia_commons: cleanText(tags.wikimedia_commons),
      wikipedia: cleanText(tags.wikipedia),
      wikidata: cleanText(tags.wikidata),
      brand_wikidata: cleanText(tags["brand:wikidata"]),
      osm_tags: extractCompactOsmTags(tags),
      osm_updated_at: cleanText(el.timestamp) || cleanText(tags.check_date) || null,
      source: "OpenStreetMap",
      osm_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      verification,
    };
  }

  function processElements(elements, userLocation) {
    const places = [], entries = [], dropped = [];
    const ids = new Set();
    function drop(el, reason) {
      dropped.push({ id: el.type + "/" + el.id, name: pickName(el.tags || {}) || "بدون اسم", reason });
    }
    for (const el of elements) {
      const tags = el.tags || {};
      if (isExcluded(tags)) { drop(el, "وسم إغلاق أو إزالة"); continue; }
      if (!hasArabicOrEnglishName(tags)) { drop(el, "لا يوجد اسم عربي أو إنجليزي"); continue; }
      const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        drop(el, "إحداثيات غير صالحة"); continue;
      }
      const place = normalizeElement(el, userLocation);
      if (!place) { drop(el, "تصنيف غير مدعوم"); continue; }
      if (ids.has(place.id)) { drop(el, "معرّف مكرر"); continue; }
      ids.add(place.id);
      const nameKey = normalizedName(place.name);
      const duplicate = nameKey && entries.find(entry =>
        entry.nameKey === nameKey && haversineKm(entry.place, place) <= 0.08);
      if (duplicate) {
        const mergedTags = { ...tags };
        for (const [key, value] of Object.entries(duplicate.tags)) {
          if (cleanText(value)) mergedTags[key] = value;
        }
        duplicate.tags = mergedTags;
        const merged = normalizeElement({ ...duplicate.el, tags: mergedTags }, userLocation);
        if (merged) {
          Object.assign(duplicate.place, merged);
          duplicate.el = { ...duplicate.el, tags: mergedTags };
        }
        drop(el, "اسم مكرر ضمن 80 مترًا"); continue;
      }
      places.push(place);
      entries.push({ nameKey, place, tags, el });
    }
    return { places, dropped };
  }

  function readCacheMap() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function writeCacheMap(map) {
    try {
      const keys = Object.keys(map);
      if (keys.length > 8) {
        keys
          .sort((a, b) => (map[a].ts || 0) - (map[b].ts || 0))
          .slice(0, keys.length - 8)
          .forEach((k) => delete map[k]);
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
  }

  function cacheKeyFor(lat, lng, radiusKm) {
    return `${lat.toFixed(2)}_${lng.toFixed(2)}_${radiusKm}`;
  }

  function parseOverpassPayload(res, text) {
    if (!res.ok) {
      throw createSearchError(`HTTP ${res.status}`, "HTTP_ERROR");
    }
    const contentType = String(res.headers?.get?.("content-type") || "").toLowerCase();
    const trimmed = String(text || "").trim();
    if (!trimmed) {
      throw createSearchError("استجابة فارغة من الخادم", "EMPTY_BODY");
    }
    if (
      contentType.includes("text/html") ||
      contentType.includes("application/xhtml") ||
      contentType.includes("text/xml") ||
      /^<(?:!doctype|html|\?xml)/i.test(trimmed)
    ) {
      throw createSearchError("الخادم أعاد صفحة HTML بدل بيانات JSON", "HTML_RESPONSE");
    }
    if (!trimmed.startsWith("{")) {
      throw createSearchError("استجابة غير صالحة من الخادم", "INVALID_JSON");
    }
    let json;
    try {
      json = JSON.parse(trimmed);
    } catch (err) {
      throw createSearchError("تعذر قراءة بيانات JSON من الخادم", "INVALID_JSON", err);
    }
    if (!json || typeof json !== "object" || !Array.isArray(json.elements)) {
      throw createSearchError("الاستجابة لا تحتوي على بيانات أماكن", "INVALID_PAYLOAD");
    }
    if (
      typeof json.remark === "string" &&
      /runtime error|timed out|out of memory|too busy|quota|error:/i.test(json.remark)
    ) {
      throw createSearchError("خادم الخريطة مشغول أو أعاد خطأ داخليًا", "OVERPASS_REMARK");
    }
    return json;
  }

  async function postOverpass(query, options = {}) {
    const totalTimeoutMs = Math.max(
      2000,
      Math.min(12000, Number(options.timeoutMs) || TOTAL_LIVE_TIMEOUT_MS),
    );
    const hedgeDelayMs = Math.max(200, Number(options.hedgeDelayMs) || HEDGE_DELAY_MS);
    const maxConcurrent = Math.max(1, Number(options.maxConcurrent) || MAX_CONCURRENT_MIRRORS);
    const mirrors = Array.isArray(options.mirrors) && options.mirrors.length
      ? options.mirrors
      : OVERPASS_MIRRORS;
    const externalSignal = options.signal || null;

    if (externalSignal?.aborted) {
      throw createSearchError("تم إلغاء البحث السابق.", "ABORTED");
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw createSearchError("لا يوجد اتصال بالإنترنت حاليًا.", "OFFLINE");
    }

    const requestBody = new URLSearchParams({ data: query }).toString();
    const requestHeaders = {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      Accept: "application/json",
      ...(typeof process !== "undefined" && process.versions?.node
        ? { "User-Agent": "WhatsThePlan-PlaceVerifier/1.0" }
        : {}),
    };

    const deadlineAt = Date.now() + totalTimeoutMs;
    const controllers = new Set();
    let settled = false;
    let timedOut = false;
    let nextIndex = 0;
    let activeCount = 0;
    let failedCount = 0;
    let lastError = null;
    let hedgeTimer = null;

    function abortAll(except) {
      for (const ctrl of controllers) {
        if (ctrl !== except) {
          try { ctrl.abort(); } catch {}
        }
      }
    }

    return new Promise((resolve, reject) => {
      let deadlineTimer = null;

      const cleanup = () => {
        if (deadlineTimer) clearTimeout(deadlineTimer);
        if (hedgeTimer) clearTimeout(hedgeTimer);
        if (externalSignal && typeof externalSignal.removeEventListener === "function") {
          externalSignal.removeEventListener("abort", onExternalAbort);
        }
      };

      const finishSuccess = (json, url, winnerController) => {
        if (settled) return;
        settled = true;
        cleanup();
        abortAll(winnerController);
        resolve(json);
      };

      const finishError = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        abortAll();
        reject(err);
      };

      const onExternalAbort = () => {
        finishError(createSearchError("تم إلغاء البحث.", "ABORTED"));
      };

      if (externalSignal && typeof externalSignal.addEventListener === "function") {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }

      deadlineTimer = setTimeout(() => {
        timedOut = true;
        finishError(
          createSearchError(
            "انتهت مهلة الاتصال بخدمة OpenStreetMap مؤقتًا.",
            "TIMEOUT",
            lastError,
          ),
        );
      }, totalTimeoutMs);

      const scheduleNextHedge = () => {
        if (settled || hedgeTimer || nextIndex >= mirrors.length || activeCount >= maxConcurrent) {
          return;
        }
        const remaining = deadlineAt - Date.now();
        if (remaining <= 250) return;
        hedgeTimer = setTimeout(() => {
          hedgeTimer = null;
          startNextMirror();
        }, Math.min(hedgeDelayMs, Math.max(0, remaining - 250)));
      };

      const maybeExhausted = () => {
        if (settled) return;
        if (failedCount >= mirrors.length && activeCount === 0) {
          const isTimeout = timedOut || lastError?.code === "TIMEOUT" || lastError?.name === "AbortError";
          finishError(
            createSearchError(
              isTimeout
                ? "انتهت مهلة الاتصال بخدمة OpenStreetMap مؤقتًا."
                : "تعذر الاتصال بخدمة البحث عن الأماكن مؤقتًا.",
              isTimeout ? "TIMEOUT" : lastError?.code || "NETWORK_ERROR",
              lastError,
            ),
          );
          return;
        }
        if (activeCount < maxConcurrent && nextIndex < mirrors.length) {
          startNextMirror();
        }
      };

      const startNextMirror = () => {
        if (settled || nextIndex >= mirrors.length || activeCount >= maxConcurrent) return;
        if (Date.now() >= deadlineAt - 100) return;

        const url = mirrors[nextIndex++];
        const controller = new AbortController();
        controllers.add(controller);
        activeCount++;

        // Schedule a balanced backup mirror if this one is still slow
        if (activeCount < maxConcurrent && nextIndex < mirrors.length) {
          scheduleNextHedge();
        }

        (async () => {
          try {
            const res = await fetch(url, {
              method: "POST",
              headers: requestHeaders,
              body: requestBody,
              signal: controller.signal,
            });
            // Read the FULL response body while the deadline timer & abort signal are still active!
            const text = await res.text();
            if (settled) return;
            const json = parseOverpassPayload(res, text);
            finishSuccess(json, url, controller);
          } catch (err) {
            if (settled) return;
            if (err && (err.code === "HTML_RESPONSE" || err.code === "INVALID_JSON" || err.code === "INVALID_PAYLOAD" || err.code === "OVERPASS_REMARK" || err.code === "HTTP_ERROR")) {
              lastError = err;
            } else if (err?.name === "AbortError") {
              lastError = createSearchError("انتهت مهلة الاتصال.", "TIMEOUT", err);
            } else {
              lastError = createSearchError("تعذر الاتصال بخدمة البحث عن الأماكن.", "NETWORK_ERROR", err);
            }
          } finally {
            controllers.delete(controller);
            activeCount--;
            if (!settled) {
              failedCount++;
              maybeExhausted();
            }
          }
        })();
      };

      startNextMirror();
    });
  }

  /* ---------- Local Geographic Tile Fallback ---------- */
  async function loadLocalManifest(signal) {
    if (!localDataBaseUrl) return null;
    if (localManifestPromise) return localManifestPromise;
    localManifestPromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LOCAL_FETCH_TIMEOUT_MS);
      const onExternalAbort = () => controller.abort();
      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", onExternalAbort, { once: true });
      }
      try {
        const res = await fetch(`${localDataBaseUrl}manifest.json`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          localManifestPromise = null;
          return null;
        }
        const json = await res.json();
        if (!json || typeof json !== "object" || !json.tiles || typeof json.tiles !== "object") {
          localManifestPromise = null;
          return null;
        }
        return json;
      } catch {
        localManifestPromise = null;
        return null;
      } finally {
        clearTimeout(timer);
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", onExternalAbort);
        }
      }
    })();
    return localManifestPromise;
  }

  function rememberLocalTile(tileKey, places) {
    if (localTileCache.has(tileKey)) {
      localTileCache.delete(tileKey);
    }
    localTileCache.set(tileKey, places);
    while (localTileCache.size > LOCAL_TILE_CACHE_LIMIT) {
      const oldestKey = localTileCache.keys().next().value;
      localTileCache.delete(oldestKey);
    }
  }

  async function loadLocalTile(tileKey, filePath, signal) {
    if (localTileCache.has(tileKey)) {
      return localTileCache.get(tileKey);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOCAL_FETCH_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort();
    if (signal && typeof signal.addEventListener === "function") {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    try {
      const res = await fetch(`${localDataBaseUrl}${filePath}`, {
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const json = await res.json();
      const places = Array.isArray(json?.places) ? json.places : [];
      rememberLocalTile(tileKey, places);
      return places;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  function getIntersectingTileKeys(lat, lng, radiusKm, tileSizeDeg) {
    const searchKm = radiusKm + 0.6;
    const latDelta = searchKm / 111.32;
    const cosLat = Math.max(0.1, Math.cos(toRad(lat)));
    const lngDelta = searchKm / (111.32 * cosLat);
    const y0 = Math.floor((lat - latDelta) / tileSizeDeg);
    const y1 = Math.floor((lat + latDelta) / tileSizeDeg);
    const x0 = Math.floor((lng - lngDelta) / tileSizeDeg);
    const x1 = Math.floor((lng + lngDelta) / tileSizeDeg);
    const keys = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        keys.push(`${y}_${x}`);
      }
    }
    return keys;
  }

  async function fetchLocalPlaces(lat, lng, radiusKm = 5, { signal } = {}) {
    if (signal?.aborted) {
      throw createSearchError("تم إلغاء البحث.", "ABORTED");
    }
    const manifest = await loadLocalManifest(signal);
    if (!manifest) return null;

    const tileSizeDeg = Number(manifest.tileSizeDeg) || 0.25;
    const neededKeys = getIntersectingTileKeys(lat, lng, radiusKm, tileSizeDeg)
      .filter((key) => Boolean(manifest.tiles[key]));

    if (!neededKeys.length) {
      return {
        places: [],
        snapshotTimestamp: manifest.snapshotTimestamp || manifest.generatedAt || null,
        tilesLoaded: 0,
      };
    }

    const tileResults = await Promise.all(
      neededKeys.map((key) => loadLocalTile(key, manifest.tiles[key].file, signal)),
    );
    if (signal?.aborted) {
      throw createSearchError("تم إلغاء البحث.", "ABORTED");
    }

    const userLocation = { lat, lng };
    const seen = new Set();
    const matched = [];
    for (const list of tileResults) {
      for (const raw of list) {
        if (!raw || !raw.id || seen.has(raw.id)) continue;
        // Never display Overture-only places from any local file
        if (raw.source === "Overture" || raw.matchSource === "overture-only") continue;
        const pLat = Number(raw.lat);
        const pLng = Number(raw.lng ?? raw.lon);
        if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;
        const distanceKm = haversineKm(userLocation, { lat: pLat, lng: pLng });
        if (distanceKm === null || distanceKm > radiusKm + 0.5) continue;
        seen.add(raw.id);
        matched.push({
          ...raw,
          lat: pLat,
          lng: pLng,
          distance_km: Number(distanceKm.toFixed(2)),
        });
      }
    }

    matched.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));
    const verifiedPlaces = await applySourceVerification(matched);
    const geminiFilteredPlaces = await filterPlacesWithGemini(verifiedPlaces, { signal });
    const mergedPlaces = await mergeCuratedPlaces(geminiFilteredPlaces, userLocation, radiusKm);
    const tsRaw = manifest.snapshotTimestamp || manifest.generatedAt || null;
    const parsedTs = tsRaw ? Date.parse(tsRaw) : NaN;

    return {
      places: mergedPlaces,
      snapshotTimestamp: tsRaw,
      fetchedAt: Number.isFinite(parsedTs) ? parsedTs : null,
      tilesLoaded: neededKeys.length,
    };
  }

  function hydrateGeminiDecisionCache() {
    if (geminiCacheHydrated) return;
    geminiCacheHydrated = true;
    try {
      const raw = sessionStorage.getItem(GEMINI_FILTER_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        for (const [id, approved] of Object.entries(parsed)) {
          if (typeof approved === "boolean") geminiDecisionCache.set(id, approved);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  function persistGeminiDecisionCache() {
    try {
      const entries = [...geminiDecisionCache.entries()].slice(-1500);
      sessionStorage.setItem(GEMINI_FILTER_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // Ignore quota errors
    }
  }

  async function filterPlacesWithGemini(places, options = {}) {
    const list = Array.isArray(places) ? places : [];
    if (!list.length) return list;

    const { signal = null, timeoutMs = 12000, maxPlaces = 150, forceApi = false } = options;
    const isBrowserHttp =
      typeof window !== "undefined" &&
      typeof window.location === "object" &&
      /^https?:$/i.test(String(window.location.protocol || ""));

    if (!forceApi && !isBrowserHttp) {
      return list;
    }
    if (typeof fetch !== "function" || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      return list;
    }

    hydrateGeminiDecisionCache();

    const needsAiCheck = [];
    for (const p of list) {
      const id = String(p?.id || "").trim();
      if (!id) continue;
      if (id.startsWith("curated/") || id.startsWith("spotly/")) continue;
      if (p.quality?.suitableForOuting === false || p.quality?.status === "excluded") continue;
      if (isBannedCompanyMarketOrCenter(p)) continue;
      if (geminiDecisionCache.has(id)) continue;
      needsAiCheck.push(p);
    }

    const batchToEvaluate = needsAiCheck.slice(0, maxPlaces);
    if (batchToEvaluate.length > 0) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      if (signal && typeof signal.addEventListener === "function") {
        if (signal.aborted) {
          clearTimeout(timer);
          throw createSearchError("تم إلغاء البحث.", "ABORTED");
        }
        signal.addEventListener("abort", onExternalAbort, { once: true });
      }

      try {
        const endpoint = new URL("/api/places/filter-outing", window.location.origin).href;
        const compactPayload = batchToEvaluate.map((p) => ({
          id: String(p.id),
          name: p.name || p.name_ar || p.name_en || "",
          name_ar: p.name_ar || undefined,
          name_en: p.name_en || undefined,
          category: p.category || "",
          subcategory: p.subcategory || "",
          address: p.address || "",
          district: p.district || p.areaName || "",
          city: p.city || p.governorateName || "",
          osm_tags: p.osm_tags || undefined,
        }));

        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ places: compactPayload }),
          signal: controller.signal,
        });

        if (response.ok) {
          const data = await response.json();
          if (data?.ok === true && Array.isArray(data.approvedIds)) {
            const approvedSet = new Set(data.approvedIds.map((id) => String(id).trim()));
            for (const item of batchToEvaluate) {
              geminiDecisionCache.set(String(item.id).trim(), approvedSet.has(String(item.id).trim()));
            }
            persistGeminiDecisionCache();
          }
        }
      } catch (err) {
        if (signal?.aborted) throw createSearchError("تم إلغاء البحث.", "ABORTED", err);
        // Non-blocking: fall back to Spotly's deterministic verification if Gemini is temporarily unavailable
      } finally {
        clearTimeout(timer);
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", onExternalAbort);
        }
      }
    }

    return list.filter((p) => {
      const id = String(p?.id || "").trim();
      if (!id) return false;
      if (isBannedCompanyMarketOrCenter(p)) return false;
      if (id.startsWith("curated/") || id.startsWith("spotly/")) return true;
      if (geminiDecisionCache.has(id)) {
        return geminiDecisionCache.get(id) === true;
      }
      return true;
    });
  }

  function saveSessionState(places, userLocation) {
    try {
      sessionStorage.setItem(SESSION_PLACES_KEY, JSON.stringify(places));
      if (userLocation) {
        sessionStorage.setItem(SESSION_USER_LOC_KEY, JSON.stringify(userLocation));
      }
    } catch {
      // Ignore quota errors
    }
  }

  function getSessionPlace(id) {
    try {
      const raw = sessionStorage.getItem(SESSION_PLACES_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.find((p) => p.id === id) || null : null;
    } catch {
      return null;
    }
  }

  function getSessionUserLocation() {
    try {
      const raw = sessionStorage.getItem(SESSION_USER_LOC_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSessionGpsLocation(gps) {
    try {
      if (gps && typeof gps.lat === "number" && typeof gps.lng === "number") {
        sessionStorage.setItem(SESSION_GPS_KEY, JSON.stringify(gps));
      } else {
        sessionStorage.removeItem(SESSION_GPS_KEY);
      }
    } catch {
      // Ignore quota errors
    }
  }

  function getSessionGpsLocation() {
    try {
      const raw = sessionStorage.getItem(SESSION_GPS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async function fetchLiveNearbyPlaces(lat, lng, radiusKm = 5, { signal, timeoutMs } = {}) {
    const userLocation = { lat, lng };
    const query = buildOverpassQuery(lat, lng, radiusKm * 1000);
    const payload = await postOverpass(query, { signal, timeoutMs });
    if (signal?.aborted) {
      throw createSearchError("تم إلغاء البحث.", "ABORTED");
    }

    const { places } = processElements(payload.elements, userLocation);
    places.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));

    const ts = Date.now();
    const osmBaseTs = payload.osm3s?.timestamp_osm_base || null;
    const cache = readCacheMap();
    cache[cacheKeyFor(lat, lng, radiusKm)] = { ts, osmBaseTs, places };
    writeCacheMap(cache);

    const verifiedPlaces = await applySourceVerification(places);
    const geminiFilteredPlaces = await filterPlacesWithGemini(verifiedPlaces, { signal });
    const mergedPlaces = await mergeCuratedPlaces(geminiFilteredPlaces, userLocation, radiusKm);
    if (signal?.aborted) {
      throw createSearchError("تم إلغاء البحث.", "ABORTED");
    }
    saveSessionState(mergedPlaces, userLocation);

    return {
      places: mergedPlaces,
      fromCache: false,
      isFallback: false,
      sourceType: "live",
      fetchedAt: ts,
      snapshotTimestamp: osmBaseTs,
    };
  }

  async function fetchNearbyPlaces(lat, lng, radiusKm = 5, options = {}) {
    const {
      forceRefresh = false,
      allowLocalFallback = true,
      signal = null,
      timeoutMs = TOTAL_LIVE_TIMEOUT_MS,
    } = options;
    const key = cacheKeyFor(lat, lng, radiusKm);
    const cache = readCacheMap();
    const cached = cache[key];
    const userLocation = { lat, lng };

    // Return recent live cache only if not forcing a fresh live request
    if (
      !forceRefresh &&
      cached &&
      !cached.isFallback &&
      Date.now() - cached.ts < CACHE_TTL_MS &&
      Array.isArray(cached.places)
    ) {
      const places = cached.places
        .map((p) => {
          const d = haversineKm(userLocation, p);
          return {
            ...p,
            distance_km: typeof d === "number" ? Number(d.toFixed(2)) : p.distance_km,
          };
        })
        .sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));
      const verifiedPlaces = await applySourceVerification(places);
      const geminiFilteredPlaces = await filterPlacesWithGemini(verifiedPlaces, { signal });
      const mergedPlaces = await mergeCuratedPlaces(geminiFilteredPlaces, userLocation, radiusKm);
      if (signal?.aborted) {
        throw createSearchError("تم إلغاء البحث.", "ABORTED");
      }
      saveSessionState(mergedPlaces, userLocation);
      return {
        places: mergedPlaces,
        fromCache: true,
        isFallback: false,
        sourceType: "cache",
        fetchedAt: cached.ts,
        snapshotTimestamp: cached.osmBaseTs || null,
      };
    }

    // 1. Always attempt LIVE Overpass first with strict total timeout
    try {
      return await fetchLiveNearbyPlaces(lat, lng, radiusKm, { signal, timeoutMs });
    } catch (liveErr) {
      if (isAbortError(liveErr) || signal?.aborted) {
        throw liveErr;
      }

      // 2. Only fall back to local geographic tiles when live search fails
      if (allowLocalFallback) {
        const local = await fetchLocalPlaces(lat, lng, radiusKm, { signal });
        if (local && local.places.length > 0) {
          saveSessionState(local.places, userLocation);
          return {
            places: local.places,
            fromCache: false,
            isFallback: true,
            sourceType: "local-snapshot",
            fetchedAt: local.fetchedAt,
            snapshotTimestamp: local.snapshotTimestamp,
            liveError: liveErr.message || "تعذر الاتصال بخدمة OpenStreetMap مؤقتًا.",
          };
        }
      }

      // 3. No local results and live failed -> report temporary unavailability (NOT "no places"!)
      throw createSearchError(
        liveErr.message || "تعذر الاتصال بخدمة البحث عن الأماكن مؤقتًا.",
        liveErr.code || "LIVE_UNAVAILABLE",
        liveErr,
      );
    }
  }

  async function fetchDirectoryPlace(id, signal) {
    if (!scriptSrc) return null;
    const response = await fetch(new URL("../data/search-index.json", scriptSrc), { signal });
    if (!response.ok) return null;
    const index = await response.json();
    const entry = index.places?.find(place => place.id === id);
    if (!entry) return null;
    if (Number.isFinite(entry.lat) && Number.isFinite(entry.lng)) {
      const manifest = await loadLocalManifest(signal);
      const size = Number(manifest?.tileSizeDeg) || 0.25;
      const key = `${Math.floor(entry.lat / size)}_${Math.floor(entry.lng / size)}`;
      const tile = manifest?.tiles?.[key];
      if (tile) {
        const records = await loadLocalTile(key, tile.file, signal);
        const full = records.find(place => place.id === id);
        if (full) return (await applySourceVerification([full]))[0];
      }
    }
    return entry;
  }

  async function fetchPlaceById(osmId, { signal, directory = false } = {}) {
    const idStr = String(osmId || "");
    if (idStr.startsWith("spotly/") && window.SpotlySupabase?.fetchCommunityPlaceById) {
      return window.SpotlySupabase.fetchCommunityPlaceById(idStr, getSessionUserLocation());
    }
    if (idStr.startsWith("curated/")) {
      const curatedList = await loadCuratedPlaces();
      const found = curatedList.find((item) => item.id === idStr);
      return found ? buildCuratedPlaceRecord(found, getSessionUserLocation()) : null;
    }
    if (directory) {
      try {
        const local = await fetchDirectoryPlace(idStr, signal);
        if (local) return local;
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    }
    const match = /^(node|way|relation)\/(\d+)$/.exec(idStr);
    if (!match) return null;
    const [, type, num] = match;
    const query = `[out:json][timeout:9];${type}(${num});out center;`;
    try {
      const payload = await postOverpass(query, { signal, timeoutMs: TOTAL_LIVE_TIMEOUT_MS });
      const el = payload.elements?.[0];
      if (!el) return null;
      const place = normalizeElement(el, getSessionUserLocation());
      return place ? (await applySourceVerification([place]))[0] : null;
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      // Fallback: saved favorite snapshot or local tile near last known search location
      const savedSnap = getFavoriteSnapshot(idStr);
      if (savedSnap) return savedSnap;
      const loc = getSessionUserLocation();
      if (loc && typeof loc.lat === "number" && typeof loc.lng === "number") {
        const local = await fetchLocalPlaces(loc.lat, loc.lng, 20, { signal });
        const found = local?.places?.find((p) => p.id === osmId) || null;
        if (found) return found;
      }
      throw err;
    }
  }

  function compactFavoriteSnapshot(place) {
    if (!place || !place.id) return null;
    const lat = typeof place.lat === "number" && Number.isFinite(place.lat) ? place.lat : null;
    const lng = typeof place.lng === "number" && Number.isFinite(place.lng) ? place.lng : null;
    return {
      id: String(place.id),
      name: place.name || place.name_ar || place.name_en || String(place.id),
      name_ar: place.name_ar || null,
      name_en: place.name_en || null,
      aliases: Array.isArray(place.aliases) ? place.aliases : [],
      category: place.category || "attraction",
      subcategory: place.subcategory || null,
      cuisine: place.cuisine || null,
      description: place.description || null,
      lat,
      lng,
      coordinatesVerified:
        typeof place.coordinatesVerified === "boolean"
          ? place.coordinatesVerified
          : lat !== null && lng !== null,
      coordinateNote: place.coordinateNote || null,
      areaScoped: Boolean(place.areaScoped),
      governorateId: place.governorateId || null,
      governorateName: place.governorateName || null,
      city: place.city || null,
      district: place.district || null,
      address: place.address || null,
      postalCode: place.postalCode || null,
      opening_hours: place.opening_hours || null,
      phone: place.phone || null,
      website: place.website || null,
      access_private: Boolean(place.access_private),
      image:
        place.image ||
        `img/categories/${CATEGORY_META[place.category] ? place.category : "attraction"}.svg`,
      containedVenues: Array.isArray(place.containedVenues) ? place.containedVenues : [],
      parentPlaceId: place.parentPlaceId || null,
      parentPlaceName: place.parentPlaceName || null,
      osm_tags: place.osm_tags && typeof place.osm_tags === "object" ? place.osm_tags : {},
      source: place.source || null,
      sourceType: place.sourceType || null,
      matchSource: place.matchSource || null,
      singleSource: Boolean(place.singleSource),
      osm_url: place.osm_url || null,
      quality: place.quality || null,
      verification: place.verification || null,
    };
  }

  function loadFavoriteSnapshots() {
    try {
      const raw = localStorage.getItem(FAVORITE_SNAPSHOTS_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
    } catch {
      return {};
    }
  }

  function getFavoriteSnapshot(id) {
    if (!id) return null;
    const map = loadFavoriteSnapshots();
    return map[String(id)] || null;
  }

  function saveFavoriteSnapshot(place) {
    const snap = compactFavoriteSnapshot(place);
    if (!snap) return null;
    try {
      const map = loadFavoriteSnapshots();
      map[snap.id] = snap;
      localStorage.setItem(FAVORITE_SNAPSHOTS_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
    return snap;
  }

  function removeFavoriteSnapshot(id) {
    if (!id) return;
    try {
      const map = loadFavoriteSnapshots();
      if (Object.prototype.hasOwnProperty.call(map, String(id))) {
        delete map[String(id)];
        localStorage.setItem(FAVORITE_SNAPSHOTS_KEY, JSON.stringify(map));
      }
    } catch {
      // Ignore storage errors
    }
  }

  async function fetchPlacesByIds(ids, { userLocation = null, signal = null } = {}) {
    const uniqueIds = [...new Set((ids || []).map((id) => String(id || "")).filter(Boolean))];
    if (!uniqueIds.length) return [];

    const resolved = new Map();
    const curatedIds = uniqueIds.filter((id) => id.startsWith("curated/"));
    if (curatedIds.length) {
      const curatedList = await loadCuratedPlaces();
      for (const item of curatedList) {
        if (item && curatedIds.includes(item.id)) {
          resolved.set(item.id, buildCuratedPlaceRecord(item, userLocation));
        }
      }
    }

    const osmIds = uniqueIds.filter(
      (id) => /^(node|way|relation)\/(\d+)$/.test(id) && !resolved.has(id),
    );
    if (osmIds.length) {
      const remaining = new Set(osmIds);
      const localMatches = [];
      const manifest = await loadLocalManifest(signal);
      if (manifest && manifest.tiles) {
        const tileEntries = Object.entries(manifest.tiles);
        const batchSize = 12;
        for (let i = 0; i < tileEntries.length && remaining.size > 0; i += batchSize) {
          if (signal?.aborted) break;
          const batch = tileEntries.slice(i, i + batchSize);
          const results = await Promise.all(
            batch.map(([key, meta]) => loadLocalTile(key, meta.file, signal)),
          );
          for (const list of results) {
            for (const raw of list) {
              if (!raw || !raw.id || !remaining.has(raw.id)) continue;
              const pLat = Number(raw.lat);
              const pLng = Number(raw.lng ?? raw.lon);
              const hasCoords = Number.isFinite(pLat) && Number.isFinite(pLng);
              const distanceKm =
                hasCoords && userLocation ? haversineKm(userLocation, { lat: pLat, lng: pLng }) : null;
              localMatches.push({
                ...raw,
                lat: hasCoords ? pLat : null,
                lng: hasCoords ? pLng : null,
                distance_km: typeof distanceKm === "number" ? Number(distanceKm.toFixed(2)) : null,
              });
              remaining.delete(raw.id);
              if (remaining.size === 0) break;
            }
            if (remaining.size === 0) break;
          }
        }
      }

      if (localMatches.length) {
        const verifiedLocal = await applySourceVerification(localMatches);
        for (const p of verifiedLocal) resolved.set(p.id, p);
      }

      // Query Overpass in one batch only for legacy IDs missing from the local snapshot
      if (remaining.size > 0 && (typeof navigator === "undefined" || navigator.onLine !== false)) {
        const clauses = [...remaining]
          .map((id) => {
            const m = /^(node|way|relation)\/(\d+)$/.exec(id);
            return m ? `${m[1]}(${m[2]});` : "";
          })
          .filter(Boolean)
          .join("");
        if (clauses) {
          try {
            const payload = await postOverpass(`[out:json][timeout:9];(${clauses});out center;`, {
              signal,
              timeoutMs: TOTAL_LIVE_TIMEOUT_MS,
            });
            const normalized = (payload.elements || [])
              .map((el) => normalizeElement(el, userLocation))
              .filter(Boolean);
            if (normalized.length) {
              const verifiedLive = await applySourceVerification(normalized);
              for (const p of verifiedLive) resolved.set(p.id, p);
            }
          } catch {
            // Best-effort hydration: keep already resolved favorites without failing
          }
        }
      }
    }

    return uniqueIds.map((id) => resolved.get(id)).filter(Boolean);
  }

  function buildDirectionsUrl(place, userLocation) {
    if (typeof place.lat !== "number" || typeof place.lng !== "number") return null;
    const dest = encodeURIComponent(`${place.lat},${place.lng}`);
    const origin =
      userLocation && typeof userLocation.lat === "number" && typeof userLocation.lng === "number"
        ? `&origin=${encodeURIComponent(`${userLocation.lat},${userLocation.lng}`)}`
        : "";
    return `https://www.google.com/maps/dir/?api=1${origin}&destination=${dest}`;
  }

  function loadHiddenPlaces() {
    try {
      const raw = localStorage.getItem(HIDDEN_PLACES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function hidePlace(id) {
    const set = loadHiddenPlaces();
    set.add(String(id));
    try {
      localStorage.setItem(HIDDEN_PLACES_KEY, JSON.stringify([...set]));
    } catch {
      // Ignore storage errors
    }
    return set;
  }

  function restoreHiddenPlaces() {
    try {
      localStorage.removeItem(HIDDEN_PLACES_KEY);
    } catch {
      // Ignore storage errors
    }
    return new Set();
  }

  window.WTPOverpass = {
    TOTAL_LIVE_TIMEOUT_MS,
    OVERPASS_MIRRORS,
    buildOverpassQuery,
    parseOverpassPayload,
    postOverpass,
    processElements,
    normalizeElement,
    evaluateVerification,
    evaluatePlaceQuality,
    areCategoriesCompatible,
    canonicalCategoryGroup,
    buildGoogleMapsReviewUrl,
    applySourceVerification,
    loadPlaceReviews,
    loadCuratedPlaces,
    mergeCuratedPlaces,
    MANUAL_AREAS,
    CATEGORY_META,
    haversineKm,
    formatDistance,
    fetchLiveNearbyPlaces,
    fetchLocalPlaces,
    fetchNearbyPlaces,
    filterPlacesWithGemini,
    fetchPlaceById,
    fetchPlacesByIds,
    loadFavoriteSnapshots,
    getFavoriteSnapshot,
    saveFavoriteSnapshot,
    removeFavoriteSnapshot,
    getSessionPlace,
    getSessionUserLocation,
    saveSessionGpsLocation,
    getSessionGpsLocation,
    saveSessionState,
    buildDirectionsUrl,
    loadHiddenPlaces,
    hidePlace,
    restoreHiddenPlaces,
    isBannedCompanyMarketOrCenter,
    isAbortError,
  };
})();
