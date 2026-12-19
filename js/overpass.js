/* ===== WHAT'S THE PLAN? — Live OpenStreetMap / Overpass Discovery Service ===== */
(() => {
  const CACHE_KEY = "wtp_osm_cache_v1";
  const SESSION_PLACES_KEY = "wtp_live_places_session";
  const SESSION_USER_LOC_KEY = "wtp_user_location_session";
  const CACHE_TTL_MS = 25 * 60 * 1000; // 25 دقيقة لتقليل الطلبات وتحسين السرعة
  const MIRROR_TIMEOUT_MS = 22000;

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
    mall: { label: "مراكز تسوق", order: 5, color: "#1d4ed8" },
    entertainment: { label: "أماكن ترفيهية", order: 6, color: "#8a4dff" },
    attraction: { label: "معالم سياحية", order: 7, color: "#db2777" },
    sports: { label: "أنشطة رياضية", order: 8, color: "#0284c7" },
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
    // دمج الفلاتر بـ regex لتقليل زمن البحث من 19 مسحًا إلى 5 مسحات فقط
    return [
      "[out:json][timeout:25];",
      "(",
      `  nwr["amenity"~"^(restaurant|fast_food|cafe|cinema)$"]${around};`,
      `  nwr["leisure"~"^(park|garden|bowling_alley|escape_game|amusement_arcade|sports_centre|fitness_centre|swimming_pool|stadium)$"]${around};`,
      `  nwr["tourism"~"^(theme_park|attraction|museum|viewpoint)$"]${around};`,
      `  nwr["shop"="mall"]${around};`,
      `  nwr["historic"="monument"]${around};`,
      ");",
      "out center tags 260;",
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
    return ar || candidates.find(Boolean) || null;
  }

  function classifyElement(tags) {
    const amenity = tags.amenity;
    const leisure = tags.leisure;
    const tourism = tags.tourism;
    const shop = tags.shop;
    const historic = tags.historic;

    if (amenity === "cafe") return { category: "cafe", subcategory: "كافيه" };
    if (amenity === "fast_food") return { category: "restaurant", subcategory: "فاست فود" };
    if (amenity === "restaurant") return { category: "restaurant", subcategory: "مطعم" };
    if (amenity === "cinema") return { category: "cinema", subcategory: "سينما" };
    if (shop === "mall") return { category: "mall", subcategory: "مول" };
    if (tourism === "theme_park") return { category: "entertainment", subcategory: "ملاهي" };
    if (leisure === "bowling_alley") return { category: "entertainment", subcategory: "بولينج" };
    if (leisure === "escape_game") return { category: "entertainment", subcategory: "Escape Room" };
    if (leisure === "amusement_arcade") return { category: "entertainment", subcategory: "صالة ألعاب" };
    if (leisure === "park" || leisure === "garden") return { category: "park", subcategory: "حديقة" };
    if (tourism === "museum") return { category: "attraction", subcategory: "متحف" };
    if (tourism === "viewpoint") return { category: "attraction", subcategory: "إطلالة" };
    if (historic === "monument") return { category: "attraction", subcategory: "معلم تاريخي" };
    if (tourism === "attraction") return { category: "attraction", subcategory: "معلم سياحي" };
    if (leisure === "sports_centre") return { category: "sports", subcategory: "مركز رياضي" };
    if (leisure === "fitness_centre") return { category: "sports", subcategory: "جيم" };
    if (leisure === "swimming_pool") return { category: "sports", subcategory: "حمام سباحة" };
    if (leisure === "stadium") return { category: "sports", subcategory: "استاد / ملعب" };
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

  function normalizeElement(el, userLocation) {
    const tags = el.tags || {};
    const name = pickName(tags);
    if (!name) return null;

    const lat = typeof el.lat === "number" ? el.lat : el.center?.lat;
    const lng = typeof el.lon === "number" ? el.lon : el.center?.lon;
    if (typeof lat !== "number" || typeof lng !== "number") return null;

    const cls = classifyElement(tags);
    if (!cls) return null;

    const distanceKm = userLocation
      ? haversineKm(userLocation, { lat, lng })
      : null;

    return {
      id: `${el.type}/${el.id}`,
      name,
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
      website: cleanText(tags.website) || cleanText(tags["contact:website"]),
      access_private: tags.access === "private",
      distance_km: typeof distanceKm === "number" ? Number(distanceKm.toFixed(2)) : null,
      image: `img/categories/${cls.category}.svg`,
      source: "OpenStreetMap",
    };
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
      saveSessionState(places, userLocation);
      return { places, fromCache: true, fetchedAt: cached.ts };
    }

    const query = buildOverpassQuery(lat, lng, radiusKm * 1000);
    const payload = await postOverpass(query);

    const seen = new Set();
    const places = [];
    payload.elements.forEach((el) => {
      const normalized = normalizeElement(el, userLocation);
      if (!normalized || seen.has(normalized.id)) return;
      seen.add(normalized.id);
      places.push(normalized);
    });

    places.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));

    const ts = Date.now();
    cache[key] = { ts, places };
    writeCacheMap(cache);
    saveSessionState(places, userLocation);

    return { places, fromCache: false, fetchedAt: ts };
  }

  async function fetchPlaceById(osmId) {
    const match = /^(node|way|relation)\/(\d+)$/.exec(String(osmId || ""));
    if (!match) return null;
    const [, type, num] = match;
    const query = `[out:json][timeout:15];${type}(${num});out center tags;`;
    const payload = await postOverpass(query);
    const el = payload.elements?.[0];
    if (!el) return null;
    return normalizeElement(el, getSessionUserLocation());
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

  window.WTPOverpass = {
    MANUAL_AREAS,
    CATEGORY_META,
    haversineKm,
    formatDistance,
    fetchNearbyPlaces,
    fetchPlaceById,
    getSessionPlace,
    getSessionUserLocation,
    saveSessionState,
    buildDirectionsUrl,
  };
})();
