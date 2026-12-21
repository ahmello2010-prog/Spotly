/* ===== WHAT'S THE PLAN? — Live OpenStreetMap / Overpass Discovery Service ===== */
(() => {
  const CACHE_KEY = "wtp_osm_cache_v7";
  const HIDDEN_PLACES_KEY = "wtp_hidden_places_v1";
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
  const localDataBaseUrl = scriptSrc
    ? new URL("../data/local/", scriptSrc).href
    : null;

  let verificationIndexPromise = null;
  let localManifestPromise = null;
  const localTileCache = new Map();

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
    park: { label: "حدائق ومتنزهات", order: 3, color: "#059669" },
    cinema: { label: "سينما", order: 4, color: "#9b2390" },
    theater: { label: "مسارح", order: 5, color: "#be123c" },
    mall: { label: "مراكز تسوق", order: 6, color: "#1d4ed8" },
    entertainment: { label: "أماكن ترفيهية", order: 7, color: "#8a4dff" },
    attraction: { label: "معالم سياحية", order: 8, color: "#db2777" },
    sports: { label: "أنشطة رياضية", order: 9, color: "#0284c7" },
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
      "[\"amenity\"~\"^(restaurant|fast_food|cafe|cinema|theatre|arts_centre|concert_hall|music_venue|food_court|ice_cream|marketplace)$\"]",
      "[\"leisure\"~\"^(park|garden|bowling_alley|escape_game|amusement_arcade|sports_centre|fitness_centre|swimming_pool|stadium|water_park|playground)$\"]",
      "[\"tourism\"~\"^(theme_park|attraction|museum|viewpoint|zoo|aquarium)$\"]",
      "[\"shop\"~\"^(mall|department_store|shopping_centre)$\"]",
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
    /(مول|بلازا|سنتر|سكوير|جاليري|أوتلت|\bmall\b|\bplaza\b|\bcenter\b|\bcentre\b|\bsquare\b|\bgallery\b|\boutlet\b)/i;

  function classifyElement(tags) {
    const amenity = tags.amenity;
    const leisure = tags.leisure;
    const tourism = tags.tourism;
    const shop = tags.shop;
    const historic = tags.historic;
    const building = tags.building;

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
    if (amenity === "marketplace") return { category: "mall", subcategory: "سوق / مركز تجاري" };
    if (shop === "mall" || shop === "shopping_centre") return { category: "mall", subcategory: "مول" };
    if (shop === "department_store") return { category: "mall", subcategory: "متجر كبير / مول" };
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

    // مباني تجارية مسجّلة في OSM كـ building=retail/commercial باسم مول أو بلازا أو سنتر (بدون خلطها بمعارض السيارات أو المكاتب)
    if (
      (building === "retail" || building === "commercial") &&
      !shop &&
      !amenity &&
      !tags.office &&
      !tags.healthcare &&
      MALL_BUILDING_NAME_RE.test(
        [tags["name:ar"], tags.name, tags["name:en"]].filter(Boolean).join(" "),
      )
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

  async function applySourceVerification(places) {
    const index = await loadVerificationIndex();
    return places.map(place => {
      const entry = index[place.id];
      const names = p => [p.name, p.name_ar, p.name_en].filter(Boolean).map(normalizedName).filter(Boolean);
      const entryLat = entry ? Number(entry.lat) : NaN;
      const entryLng = entry ? Number(entry.lon ?? entry.lng) : NaN;
      const hasEntryCoords = Number.isFinite(entryLat) && Number.isFinite(entryLng);
      const sameName = Boolean(entry) && names(place).some(name => names(entry).includes(name));
      const distance = hasEntryCoords ? haversineKm(place, { lat: entryLat, lng: entryLng }) : null;
      if (!sameName || distance === null || distance > 0.12) {
        return { ...place, matchSource: "osm-only", singleSource: true };
      }
      const existingReasons = Array.isArray(place.verification?.reasons)
        ? place.verification.reasons
        : [];
      const nextReasons = existingReasons.includes("مطابقة Overture")
        ? existingReasons
        : [...existingReasons, "مطابقة Overture"];
      return {
        ...place,
        phone: cleanText(place.phone) || cleanText(entry.phone),
        website: cleanText(place.website) || normalizeWebsiteUrl(entry.website),
        matchSource: "both",
        singleSource: false,
        overtureId: entry.overtureId ?? null,
        verification: {
          ...place.verification,
          verified: true,
          level: "high",
          label: "موثّق من المصدرين",
          reasons: nextReasons,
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
      access_private: tags.access === "private",
      distance_km: typeof distanceKm === "number" ? Number(distanceKm.toFixed(2)) : null,
      image: `img/categories/${cls.category}.svg`,
      osm_image: cleanText(tags.image),
      wikimedia_commons: cleanText(tags.wikimedia_commons),
      wikipedia: cleanText(tags.wikipedia),
      wikidata: cleanText(tags.wikidata) || cleanText(tags["brand:wikidata"]),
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
    const tsRaw = manifest.snapshotTimestamp || manifest.generatedAt || null;
    const parsedTs = tsRaw ? Date.parse(tsRaw) : NaN;

    return {
      places: verifiedPlaces,
      snapshotTimestamp: tsRaw,
      fetchedAt: Number.isFinite(parsedTs) ? parsedTs : null,
      tilesLoaded: neededKeys.length,
    };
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
    if (signal?.aborted) {
      throw createSearchError("تم إلغاء البحث.", "ABORTED");
    }
    saveSessionState(verifiedPlaces, userLocation);

    return {
      places: verifiedPlaces,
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
      if (signal?.aborted) {
        throw createSearchError("تم إلغاء البحث.", "ABORTED");
      }
      saveSessionState(verifiedPlaces, userLocation);
      return {
        places: verifiedPlaces,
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

  async function fetchPlaceById(osmId, { signal } = {}) {
    const match = /^(node|way|relation)\/(\d+)$/.exec(String(osmId || ""));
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
      // Fallback: check local tile near last known search location if available
      const loc = getSessionUserLocation();
      if (loc && typeof loc.lat === "number" && typeof loc.lng === "number") {
        const local = await fetchLocalPlaces(loc.lat, loc.lng, 20, { signal });
        const found = local?.places?.find((p) => p.id === osmId) || null;
        if (found) return found;
      }
      throw err;
    }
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
    applySourceVerification,
    MANUAL_AREAS,
    CATEGORY_META,
    haversineKm,
    formatDistance,
    fetchLiveNearbyPlaces,
    fetchLocalPlaces,
    fetchNearbyPlaces,
    fetchPlaceById,
    getSessionPlace,
    getSessionUserLocation,
    saveSessionGpsLocation,
    getSessionGpsLocation,
    saveSessionState,
    buildDirectionsUrl,
    loadHiddenPlaces,
    hidePlace,
    restoreHiddenPlaces,
    isAbortError,
  };
})();
