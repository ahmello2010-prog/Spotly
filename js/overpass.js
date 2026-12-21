/* ===== WHAT'S THE PLAN? — Live OpenStreetMap / Overpass Discovery Service ===== */
(() => {
  const CACHE_KEY = "wtp_osm_cache_v7";
  const HIDDEN_PLACES_KEY = "wtp_hidden_places_v1";
  const SESSION_PLACES_KEY = "wtp_live_places_session";
  const SESSION_USER_LOC_KEY = "wtp_user_location_session";
  const SESSION_GPS_KEY = "wtp_real_gps_session";
  const CACHE_TTL_MS = 25 * 60 * 1000; // 25 دقيقة لتقليل الطلبات وتحسين السرعة
  const MIRROR_TIMEOUT_MS = 65000; // 65 ثانية لكل خادم لإتاحة وقت كافٍ في المناطق المزدحمة
  const verificationIndexUrl = typeof document !== "undefined" && document.currentScript?.src
    ? new URL("../data/osm-verification.json", document.currentScript.src).href : null;
  let verificationIndexPromise;

  // مرايا Overpass API المجانية بالترتيب (أول مرآة بتدعم CORS وسريعة في الاختبار)
  const OVERPASS_MIRRORS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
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
      typeof b.lng !== "number"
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
    return 2 * R * Math.asin(Math.sqrt(h));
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
      "[out:json][timeout:60];", "(",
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

  async function loadVerificationIndex() {
    if (!verificationIndexUrl) return {};
    if (!verificationIndexPromise) {
      verificationIndexPromise = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const response = await fetch(verificationIndexUrl, { signal: controller.signal });
          return response.ok ? await response.json() : {};
        } catch {
          return {};
        } finally {
          clearTimeout(timer);
        }
      })();
    }
    return verificationIndexPromise;
  }

  async function applySourceVerification(places) {
    const index = await loadVerificationIndex();
    return places.map(place => {
      const entry = index[place.id];
      const names = p => [p.name, p.name_ar, p.name_en].filter(Boolean).map(normalizedName);
      const sameName = entry && names(place).some(name => names(entry).includes(name));
      const distance = entry && haversineKm(place, { lat: entry.lat, lng: entry.lon });
      if (!sameName || distance === null || distance > 0.12) {
        return { ...place, matchSource: "osm-only", singleSource: true };
      }
      return {
        ...place, phone: cleanText(place.phone) || cleanText(entry.phone),
        website: cleanText(place.website) || normalizeWebsiteUrl(entry.website),
        matchSource: "both", singleSource: false, overtureId: entry.overtureId,
        verification: {
          ...place.verification, verified: true, level: "high", label: "موثّق من المصدرين",
          reasons: [...(place.verification?.reasons || []), "مطابقة Overture"],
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

  async function postOverpass(query) {
    let lastError = null;
    for (const url of OVERPASS_MIRRORS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), MIRROR_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
            Accept: "application/json",
            ...(typeof process !== "undefined" && process.versions?.node
              ? { "User-Agent": "WhatsThePlan-PlaceVerifier/1.0" } : {}),
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const text = await res.text();
        if (!text.trim().startsWith("{")) {
          throw new Error("استجابة غير صالحة من الخادم");
        }
        const json = JSON.parse(text);
        if (!Array.isArray(json.elements)) {
          throw new Error("الاستجابة لا تحتوي على بيانات أماكن");
        }
        if (
          typeof json.remark === "string" &&
          /runtime error|timed out|out of memory|too busy/i.test(json.remark)
        ) {
          throw new Error("خادم الخريطة مشغول أو انتهت مهلة الاستعلام");
        }
        return json;
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
      }
    }
    throw new Error(
      lastError?.name === "AbortError"
        ? "انتهت مهلة الاتصال بخدمة OpenStreetMap، حاول مجددًا."
        : "تعذر الاتصال بخدمة البحث عن الأماكن حاليًا، تأكد من الإنترنت وحاول تاني.",
    );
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

  async function fetchNearbyPlaces(lat, lng, radiusKm = 5, { forceRefresh = false } = {}) {
    const key = cacheKeyFor(lat, lng, radiusKm);
    const cache = readCacheMap();
    const cached = cache[key];
    const userLocation = { lat, lng };

    if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS && Array.isArray(cached.places)) {
      const places = cached.places
        .map((p) => ({
          ...p,
          distance_km: Number(haversineKm(userLocation, p).toFixed(2)),
        }))
        .sort((a, b) => a.distance_km - b.distance_km);
      const verifiedPlaces = await applySourceVerification(places);
      saveSessionState(verifiedPlaces, userLocation);
      return { places: verifiedPlaces, fromCache: true, fetchedAt: cached.ts };
    }

    const query = buildOverpassQuery(lat, lng, radiusKm * 1000);
    const payload = await postOverpass(query);

    const { places } = processElements(payload.elements, userLocation);

    places.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));

    const ts = Date.now();
    cache[key] = { ts, places };
    writeCacheMap(cache);
    const verifiedPlaces = await applySourceVerification(places);
    saveSessionState(verifiedPlaces, userLocation);

    return { places: verifiedPlaces, fromCache: false, fetchedAt: ts };
  }

  async function fetchPlaceById(osmId) {
    const match = /^(node|way|relation)\/(\d+)$/.exec(String(osmId || ""));
    if (!match) return null;
    const [, type, num] = match;
    const query = `[out:json][timeout:35];${type}(${num});out center;`;
    const payload = await postOverpass(query);
    const el = payload.elements?.[0];
    if (!el) return null;
    const place = normalizeElement(el, getSessionUserLocation());
    return place ? (await applySourceVerification([place]))[0] : null;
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
    buildOverpassQuery,
    postOverpass,
    processElements,
    normalizeElement,
    evaluateVerification,
    MANUAL_AREAS,
    CATEGORY_META,
    haversineKm,
    formatDistance,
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
  };
})();
