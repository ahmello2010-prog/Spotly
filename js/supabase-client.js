/* ===== SPOTLY — Supabase Client & Shared Data Layer ===== */
(() => {
  const CLIENT_TOKEN_KEY = "spotly_client_device_token_v1";
  const CACHE_TTL_MS = 60 * 1000;

  let clientInstance = null;
  let hiddenIdsCache = { at: 0, ids: new Set() };
  let communityPlacesCache = { at: 0, list: [] };

  function getConfig() {
    const cfg = window.SPOTLY_SUPABASE_CONFIG || {};
    return {
      url: String(cfg.url || "").trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, ""),
      anonKey: String(cfg.anonKey || "").trim(),
      storageBucket: String(cfg.storageBucket || "place-submissions").trim(),
    };
  }

  function isConfigured() {
    const cfg = getConfig();
    if (!cfg.url || !cfg.anonKey) return false;
    if (/YOUR_PROJECT|EXAMPLE|PLACEHOLDER/i.test(cfg.url) || /YOUR_ANON|PLACEHOLDER/i.test(cfg.anonKey)) {
      return false;
    }
    return /^https:\/\/.+\..+/.test(cfg.url);
  }

  function getClient() {
    if (!isConfigured()) return null;
    if (!window.supabase?.createClient) return null;
    if (!clientInstance) {
      const cfg = getConfig();
      clientInstance = window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    }
    return clientInstance;
  }

  function getClientToken() {
    try {
      let existing = localStorage.getItem(CLIENT_TOKEN_KEY);
      if (existing && /^[a-zA-Z0-9_-]{16,128}$/.test(existing)) return existing;
      const bytes = new Uint8Array(24);
      if (window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      existing = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(CLIENT_TOKEN_KEY, existing);
      return existing;
    } catch {
      return "ephemeral-" + Math.random().toString(36).slice(2, 18);
    }
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const OFFICIAL_ADMIN_AVATAR = "/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg";
  const OFFICIAL_ADMIN_BIO = "الصفحة الرسمية للمنصة";

  function isOfficialAdminUsername(username) {
    return /^spotlyadmin\d+$/i.test(String(username || "").trim());
  }

  function isReservedAdminUsername(username) {
    const normalized = String(username || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .replace(/[013457]/g, (ch) => ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" }[ch] || ch));
    return normalized.includes("spotlyadmin");
  }

  function sanitizeUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (/^\/(?!\/)[^\s"'<>]+$/.test(raw)) {
      return raw;
    }
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
    } catch {
      return "";
    }
  }

  function resolveProfileAvatar(profile) {
    if (isOfficialAdminUsername(profile?.username)) {
      return OFFICIAL_ADMIN_AVATAR;
    }
    return sanitizeUrl(profile?.avatar_url || "");
  }

  function resolveProfileBio(profile) {
    if (isOfficialAdminUsername(profile?.username)) {
      return OFFICIAL_ADMIN_BIO;
    }
    return String(profile?.bio || "").trim();
  }

  const SPOTLY_LEVELS = [
    { level: 1, name: "مبتدئ", minXp: 0 },
    { level: 2, name: "مستكشف", minXp: 200 },
    { level: 3, name: "هاوي خروجات", minXp: 500 },
    { level: 4, name: "اجتماعي", minXp: 950 },
    { level: 5, name: "صانع ذكريات", minXp: 1550 },
    { level: 6, name: "خبير أماكن", minXp: 2300 },
    { level: 7, name: "مكتشف المدينة", minXp: 3200 },
    { level: 8, name: "نجم Spotly", minXp: 4250 },
    { level: 9, name: "ملهم الخروجات", minXp: 5450 },
    { level: 10, name: "قائد المجتمع", minXp: 6800 },
    { level: 11, name: "مستكشف أول", minXp: 8300 },
    { level: 12, name: "أيقونة Spotly", minXp: 10000, isTopRank: true },
  ];

  const TOP_EXPLORER_CREST_SVG = `<svg class="sp-crest-ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2 14.9 7.6 21 6.5 18.6 14.5H5.4L3 6.5 9.1 7.6 12 2ZM5.5 17h13a1.5 1.5 0 0 1 0 3h-13a1.5 1.5 0 0 1 0-3Z"/></svg>`;
  const LEVEL_STAR_SVG = `<svg class="sp-lvl-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/></svg>`;

  const userLevelsCache = new Map();
  let hasBatchLevelsRpc = true;

  function resolveSpotlyLevel(xp) {
    const totalXp = Math.max(0, Math.floor(Number(xp || 0)));
    let currentIndex = 0;
    for (let i = 0; i < SPOTLY_LEVELS.length; i++) {
      if (totalXp >= SPOTLY_LEVELS[i].minXp) {
        currentIndex = i;
      }
    }
    const current = SPOTLY_LEVELS[currentIndex];
    const next = currentIndex < SPOTLY_LEVELS.length - 1 ? SPOTLY_LEVELS[currentIndex + 1] : null;
    const remainingToNext = next ? Math.max(0, next.minXp - totalXp) : 0;
    const span = next ? Math.max(1, next.minXp - current.minXp) : 1;
    const progressPct = next ? Math.min(100, Math.max(0, Math.round(((totalXp - current.minXp) / span) * 100))) : 100;

    return {
      current,
      next,
      index: currentIndex,
      totalXp,
      remainingToNext,
      progressPct,
    };
  }

  function renderAuthorLevelBadgeHtml(levelEntry) {
    if (!levelEntry || levelEntry.isAdmin) return "";
    const resolved = levelEntry.current ? levelEntry : resolveSpotlyLevel(levelEntry.totalXp ?? 0);
    const cur = resolved.current;
    if (!cur) return "";
    if (cur.level === 12) {
      return `<span class="comm-level-badge comm-level-badge--top" title="أعلى مستوى في Spotly (${cur.minXp.toLocaleString("en-US")}+ XP)">${TOP_EXPLORER_CREST_SVG}<span>${escapeHtml(cur.name)}</span></span>`;
    }
    return `<span class="comm-level-badge" title="المستوى ${cur.level} من 12">${LEVEL_STAR_SVG}<span>${escapeHtml(cur.name)}</span></span>`;
  }

  async function fetchUserLevelsMap(authors = []) {
    const client = getClient();
    const out = new Map();
    if (!client || !Array.isArray(authors) || !authors.length) return out;

    const now = Date.now();
    const missingIds = [];
    const seen = new Set();

    for (const item of authors) {
      const uid = typeof item === "string" ? item : item?.user_id;
      const username = typeof item === "object" ? item?.username : "";
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);

      if (isOfficialAdminUsername(username)) {
        out.set(uid, { totalXp: 0, isAdmin: true, ...resolveSpotlyLevel(0) });
        continue;
      }

      const cached = userLevelsCache.get(uid);
      if (cached && now - cached.at < 3 * 60 * 1000) {
        out.set(uid, cached.value);
      } else {
        missingIds.push(uid);
      }
    }

    if (!missingIds.length) return out;

    let handledByBatch = false;
    if (hasBatchLevelsRpc) {
      try {
        const { data, error } = await client.rpc("get_users_public_levels", {
          p_user_ids: missingIds,
        });
        if (!error && Array.isArray(data)) {
          handledByBatch = true;
          const byId = new Map(data.map((r) => [r.user_id, r]));
          for (const uid of missingIds) {
            const row = byId.get(uid) || {};
            const totalXp = Math.max(0, Number(row.total_xp || 0));
            const val = {
              totalXp,
              isAdmin: Boolean(row.is_admin),
              ...resolveSpotlyLevel(totalXp),
            };
            userLevelsCache.set(uid, { at: now, value: val });
            out.set(uid, val);
          }
        } else if (error && (error.code === "PGRST202" || /get_users_public_levels/i.test(error.message || ""))) {
          hasBatchLevelsRpc = false;
        }
      } catch {
        hasBatchLevelsRpc = false;
      }
    }

    if (!handledByBatch) {
      await Promise.all(
        missingIds.map(async (uid) => {
          try {
            const { data } = await client.rpc("get_user_passport_summary", { p_user_id: uid });
            const totalXp = Math.max(0, Number(data?.total_xp || 0));
            const val = {
              totalXp,
              isAdmin: false,
              ...resolveSpotlyLevel(totalXp),
            };
            userLevelsCache.set(uid, { at: now, value: val });
            out.set(uid, val);
          } catch {
            const val = { totalXp: 0, isAdmin: false, ...resolveSpotlyLevel(0) };
            out.set(uid, val);
          }
        }),
      );
    }

    return out;
  }

  function normalizeCategory(cat) {
    const raw = String(cat || "").trim().toLowerCase();
    return raw === "theatre" ? "theater" : raw;
  }

  function haversineKm(a, b) {
    if (
      !a || !b ||
      typeof a.lat !== "number" || typeof a.lng !== "number" ||
      typeof b.lat !== "number" || typeof b.lng !== "number"
    ) {
      return null;
    }
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s1 = Math.sin(dLat / 2);
    const s2 = Math.sin(dLng / 2);
    const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function formatCommunityPlace(row, userLocation = null) {
    const cat = normalizeCategory(row.category);
    const meta = window.WTPOverpass?.CATEGORY_META?.[cat] || { label: cat, color: "#14224a" };
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    const dist =
      userLocation && Number.isFinite(lat) && Number.isFinite(lng)
        ? haversineKm(userLocation, { lat, lng })
        : null;
    const images = Array.isArray(row.images)
      ? row.images.map(sanitizeUrl).filter(Boolean)
      : [];
    const fallbackIcon = `img/categories/${meta && window.WTPOverpass?.CATEGORY_META?.[cat] ? cat : "attraction"}.svg`;

    return {
      id: String(row.id),
      source: "community",
      name: row.name_ar || row.name_en || row.id,
      name_ar: row.name_ar || null,
      name_en: row.name_en || null,
      category: cat,
      subcategory: meta.label || cat,
      governorateId: row.governorate_id || null,
      governorateName: row.governorate_name || null,
      district: row.area_name || null,
      city: row.area_name || null,
      address: row.address || null,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      distance_km: typeof dist === "number" ? Number(dist.toFixed(2)) : null,
      phone: row.phone || null,
      website: sanitizeUrl(row.website) || null,
      opening_hours: row.opening_hours || null,
      image: images[0] || fallbackIcon,
      images,
      isCommunity: true,
      verification: {
        verified: true,
        level: "admin_approved",
        reasons: ["تمت مراجعة المكان واعتماده من إدارة Spotly"],
      },
      quality: {
        status: "verified",
        suitableForOuting: true,
        score: 100,
      },
    };
  }

  /* ---------- Public Synced Reads ---------- */
  async function fetchHiddenPlaceIds({ force = false } = {}) {
    const client = getClient();
    if (!client) return new Set();
    if (!force && Date.now() - hiddenIdsCache.at < CACHE_TTL_MS) {
      return new Set(hiddenIdsCache.ids);
    }
    const { data, error } = await client.rpc("get_public_hidden_place_ids");
    if (error) {
      console.warn("[Spotly] Could not load hidden place IDs:", error.message);
      return new Set(hiddenIdsCache.ids);
    }
    const set = new Set((data || []).map((row) => String(row.place_id)).filter(Boolean));
    hiddenIdsCache = { at: Date.now(), ids: set };
    return new Set(set);
  }

  async function isPlaceHidden(placeId, { force = false } = {}) {
    const id = String(placeId || "").trim();
    if (!id) return false;
    const ids = await fetchHiddenPlaceIds({ force });
    return ids.has(id);
  }

  async function fetchActiveCommunityPlaces({ force = false, userLocation = null } = {}) {
    const client = getClient();
    if (!client) return [];
    let rows;
    if (!force && Date.now() - communityPlacesCache.at < CACHE_TTL_MS && communityPlacesCache.list.length >= 0) {
      rows = communityPlacesCache.list;
    } else {
      const { data, error } = await client
        .from("places")
        .select("*")
        .eq("is_trashed", false)
        .order("created_at", { ascending: false });
      if (error) {
        console.warn("[Spotly] Could not load community places:", error.message);
        rows = communityPlacesCache.list;
      } else {
        rows = Array.isArray(data) ? data : [];
        communityPlacesCache = { at: Date.now(), list: rows };
      }
    }
    return rows.map((row) => formatCommunityPlace(row, userLocation));
  }

  async function fetchCommunityPlaceById(placeId, userLocation = null) {
    const client = getClient();
    if (!client) return null;
    const id = String(placeId || "").trim();
    if (!id) return null;
    const { data, error } = await client
      .from("places")
      .select("*")
      .eq("id", id)
      .eq("is_trashed", false)
      .maybeSingle();
    if (error || !data) return null;
    return formatCommunityPlace(data, userLocation);
  }

  function invalidatePublicCache() {
    hiddenIdsCache = { at: 0, ids: new Set() };
    communityPlacesCache = { at: 0, list: [] };
  }

  /* ---------- Public Submissions & Reports ---------- */
  async function submitReport({ placeId, placeName, placeCategory = "", placeAddress = "", reason, details = "" }) {
    const client = getClient();
    if (!client) {
      return {
        ok: false,
        code: "not_configured",
        message: "لم يتم ربط Supabase بعد. أضف بيانات المشروع في js/supabase-config.js لتفعيل مزامنة البلاغات.",
      };
    }
    const { data, error } = await client.rpc("submit_place_report", {
      p_place_id: String(placeId || "").trim(),
      p_place_name: String(placeName || "").trim(),
      p_place_category: placeCategory || null,
      p_place_address: placeAddress || null,
      p_reason: String(reason || "").trim(),
      p_details: String(details || "").trim() || null,
      p_client_token: getClientToken(),
    });
    if (error) {
      return {
        ok: false,
        code: "rpc_error",
        message: error.message || "تعذر إرسال البلاغ حاليًا. حاول مجددًا.",
      };
    }
    return data || { ok: false, message: "حدث خطأ غير متوقع." };
  }

  async function uploadSubmissionPhotos(files) {
    const client = getClient();
    if (!client) {
      throw new Error("لم يتم ربط Supabase بعد. أضف Project URL و Publishable Key في js/supabase-config.js.");
    }
    const bucket = getConfig().storageBucket;
    const uploadedUrls = [];
    const allowedExt = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };
    const folder = `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = allowedExt[file.type];
      if (!ext || file.size > 5 * 1024 * 1024) {
        throw new Error("كل صورة يجب أن تكون JPG أو PNG أو WebP وبحجم لا يزيد عن 5 ميجابايت.");
      }
      const fileName = `${folder}/${i + 1}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const { error: uploadError } = await client.storage
        .from(bucket)
        .upload(fileName, file, {
          contentType: file.type,
          cacheControl: "3600",
          upsert: false,
        });
      if (uploadError) {
        throw new Error(`تعذر رفع الصورة رقم ${i + 1}: ${uploadError.message}`);
      }
      const { data: pubData } = client.storage.from(bucket).getPublicUrl(fileName);
      if (!pubData?.publicUrl) {
        throw new Error(`تعذر الحصول على رابط الصورة رقم ${i + 1}.`);
      }
      uploadedUrls.push(pubData.publicUrl);
    }

    return uploadedUrls;
  }

  async function checkDuplicatePlace(payload = {}) {
    try {
      const res = await fetch("/api/places/check-duplicate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        cache: "no-store",
        body: JSON.stringify(payload || {}),
      });
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("application/json")) {
        const data = await res.json();
        if (data && typeof data.isDuplicate === "boolean") {
          return data;
        }
      }
    } catch {
      // Fallback below if /api endpoint is temporarily unavailable
    }

    try {
      const norm = (val) =>
        String(val || "")
          .toLowerCase()
          .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
          .replace(/[أإآٱ]/g, "ا")
          .replace(/ة/g, "ه")
          .replace(/ى/g, "ي")
          .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim()
          .replace(/\s+/g, " ");
      const phoneDigits = (val) => {
        let d = String(val || "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/\D/g, "");
        if (d.startsWith("0020")) d = d.slice(4);
        else if (d.startsWith("20") && d.length >= 11) d = d.slice(2);
        if (/^1[0125]\d{8}$/.test(d)) d = `0${d}`;
        return d;
      };
      const community = await fetchActiveCommunityPlaces();
      const subNames = [norm(payload.nameAr), norm(payload.nameEn)].filter((v) => v.length >= 2);
      const subPhone = phoneDigits(payload.phone);
      const subLat = Number(payload.lat);
      const subLng = Number(payload.lng);
      for (const pl of community || []) {
        const candNames = [norm(pl.name), norm(pl.name_ar), norm(pl.name_en)].filter((v) => v.length >= 2);
        const nameHit = subNames.some((s) => candNames.includes(s));
        const candPhone = phoneDigits(pl.phone);
        const phoneHit = Boolean(subPhone.length >= 8 && candPhone && subPhone === candPhone);
        const distApprox =
          Number.isFinite(subLat) && Number.isFinite(subLng) && Number.isFinite(Number(pl.lat)) && Number.isFinite(Number(pl.lng))
            ? Math.hypot((subLat - Number(pl.lat)) * 111320, (subLng - Number(pl.lng)) * 96400)
            : null;
        if ((nameHit && (distApprox === null || distApprox <= 1200)) || phoneHit) {
          return {
            ok: true,
            isDuplicate: true,
            match: {
              id: pl.id,
              name: pl.name || pl.name_ar || pl.name_en || "",
              category: pl.category || "",
              area: pl.district || pl.city || "",
              governorateName: pl.governorateName || "",
              address: pl.address || "",
              source: "community",
              placeUrl: `pages/place.html?id=${encodeURIComponent(pl.id)}`,
            },
          };
        }
      }
    } catch {
      // Ignore fallback failure
    }

    return { ok: true, isDuplicate: false, match: null };
  }

  async function submitPlaceRequest(payload) {
    const client = getClient();
    if (!client) {
      return {
        ok: false,
        code: "not_configured",
        message: "لم يتم ربط Supabase بعد. أضف بيانات المشروع في js/supabase-config.js.",
      };
    }
    const rpcParams = {
      p_name_ar: payload.nameAr,
      p_name_en: payload.nameEn || null,
      p_category: normalizeCategory(payload.category),
      p_governorate_id: payload.governorateId,
      p_governorate_name: payload.governorateName,
      p_area_id: payload.areaId,
      p_area_name: payload.areaName,
      p_address: payload.address,
      p_lat: Number(payload.lat),
      p_lng: Number(payload.lng),
      p_phone: String(payload.phone || "").trim() || null,
      p_website: payload.website || null,
      p_opening_hours: payload.openingHours || null,
      p_images: Array.isArray(payload.images) ? payload.images : [],
      p_client_token: getClientToken(),
    };
    let { data, error } = await client.rpc("submit_place_request", rpcParams);
    if (error && !rpcParams.p_phone && /استكمال جميع الحقول المطلوبة/i.test(String(error.message || ""))) {
      const retry = await client.rpc("submit_place_request", {
        ...rpcParams,
        p_phone: "-",
      });
      data = retry.data;
      error = retry.error;
    }
    if (error) {
      return {
        ok: false,
        code: "rpc_error",
        message: error.message || "تعذر إرسال الطلب حاليًا. حاول مجددًا.",
      };
    }
    return data || { ok: false, message: "حدث خطأ غير متوقع." };
  }

  async function trackPlaceRequest(trackingCode) {
    const client = getClient();
    if (!client) {
      return {
        ok: false,
        code: "not_configured",
        message: "لم يتم ربط Supabase بعد. أضف بيانات المشروع في js/supabase-config.js.",
      };
    }
    const { data, error } = await client.rpc("track_place_request", {
      p_tracking_code: String(trackingCode || "").trim(),
      p_client_token: getClientToken(),
    });
    if (error) {
      return {
        ok: false,
        code: "rpc_error",
        message: error.message || "تعذر الاستعلام عن الطلب حاليًا.",
      };
    }
    return data || { ok: false, message: "لم يتم العثور على بيانات." };
  }

  /* ---------- Admin Auth & Protected Actions ---------- */
  async function getSession() {
    const client = getClient();
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return data?.session || null;
  }

  async function checkIsAdmin() {
    const client = getClient();
    if (!client) return false;
    const { data, error } = await client.rpc("is_admin");
    if (error) return false;
    return Boolean(data);
  }

  async function signInAdmin(email, password) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.auth.signInWithPassword({
      email: String(email || "").trim(),
      password: String(password || ""),
    });
    if (error) throw error;
    const isAdmin = await checkIsAdmin();
    if (!isAdmin) {
      await client.auth.signOut();
      throw new Error("هذا الحساب ليس لديه صلاحيات أدمن.");
    }
    return data;
  }

  async function signOutAdmin() {
    const client = getClient();
    if (!client) return;
    await client.auth.signOut();
  }

  async function adminGetDashboardStats() {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_get_dashboard_stats");
    if (error) throw error;
    return data;
  }

  async function adminGetReports() {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client
      .from("place_reports")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  async function adminDismissReportsForPlace(placeId, note = "") {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_dismiss_reports_for_place", {
      p_place_id: placeId,
      p_note: note || null,
    });
    if (error) throw error;
    return data;
  }

  async function adminTrashPlace({ placeId, placeName, placeCategory = "", placeAddress = "", reason = "", snapshot = null }) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_trash_place", {
      p_place_id: placeId,
      p_place_name: placeName || null,
      p_place_category: placeCategory || null,
      p_place_address: placeAddress || null,
      p_reason: reason || null,
      p_snapshot: snapshot || null,
    });
    if (error) throw error;
    invalidatePublicCache();
    return data;
  }

  async function adminGetTrashedPlaces() {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client
      .from("trashed_places")
      .select("*")
      .eq("permanently_deleted", false)
      .order("trashed_at", { ascending: false });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  async function adminRestorePlace(placeId) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_restore_place", {
      p_place_id: placeId,
    });
    if (error) throw error;
    invalidatePublicCache();
    return data;
  }

  async function adminPermanentDeletePlace(placeId) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_permanent_delete_place", {
      p_place_id: placeId,
    });
    if (error) throw error;
    invalidatePublicCache();
    return data;
  }

  async function adminEmptyTrash() {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_empty_trash");
    if (error) throw error;
    invalidatePublicCache();
    return data;
  }

  async function adminGetSubmissions() {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");

    const rpcRes = await client.rpc("admin_list_place_submissions");
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      return rpcRes.data;
    }

    const rpcMsg = String(rpcRes.error?.message || "");
    const isMissingRpc =
      rpcRes.error?.code === "PGRST202" ||
      rpcRes.error?.code === "42883" ||
      /admin_list_place_submissions|PGRST202|does not exist/i.test(rpcMsg);
    if (rpcRes.error && !isMissingRpc) {
      throw rpcRes.error;
    }

    const { data, error } = await client
      .from("place_submissions")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];

    const approvedByUser = new Map();
    const userIds = new Set();
    for (const row of rows) {
      if (!row?.submitted_by) continue;
      userIds.add(row.submitted_by);
      if (row.status === "approved") {
        approvedByUser.set(row.submitted_by, (approvedByUser.get(row.submitted_by) || 0) + 1);
      }
    }

    const profileMap = new Map();
    if (userIds.size) {
      try {
        const { data: profiles } = await client
          .from("profiles")
          .select("user_id, display_name, username, avatar_url")
          .in("user_id", [...userIds]);
        if (Array.isArray(profiles)) {
          for (const pr of profiles) {
            if (pr?.user_id) profileMap.set(pr.user_id, pr);
          }
        }
      } catch {
        // Ignore fallback profile fetch failures
      }
    }

    return rows.map((row) => {
      const pr = row?.submitted_by ? profileMap.get(row.submitted_by) : null;
      return {
        ...row,
        submitter_display_name: pr?.display_name || null,
        submitter_username: pr?.username || null,
        submitter_avatar_url: pr?.avatar_url || null,
        submitter_approved_count: row?.submitted_by ? approvedByUser.get(row.submitted_by) || 0 : 0,
        ambassador_message_sent: false,
      };
    });
  }

  async function adminSendAmbassadorSupportMessage(userId) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_send_ambassador_support_message", {
      p_user_id: userId,
    });
    if (error) throw error;
    return data;
  }

  async function dispatchInteractionPush() {
    try {
      const cfg = getConfig();
      const session = await getSession();
      if (!cfg?.url || !cfg?.anonKey || !session?.access_token) return false;
      const res = await fetch(`${cfg.url}/functions/v1/send-push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: cfg.anonKey,
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ action: "dispatch_actor_notifications" }),
        keepalive: true,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function adminApproveSubmission(submissionId, adminNote = "") {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_approve_submission", {
      p_submission_id: submissionId,
      p_admin_note: adminNote || null,
    });
    if (error) throw error;
    invalidatePublicCache();
    if (data?.ok) {
      dispatchInteractionPush().catch(() => {});
    }
    return data;
  }

  async function adminRejectSubmission(submissionId, rejectionReason) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_reject_submission", {
      p_submission_id: submissionId,
      p_rejection_reason: rejectionReason,
    });
    if (error) throw error;
    if (data?.ok) {
      dispatchInteractionPush().catch(() => {});
    }
    return data;
  }

  async function checkIsOwnerAdmin() {
    const client = getClient();
    if (!client) return false;
    const { data, error } = await client.rpc("is_owner_admin");
    if (error) return false;
    return Boolean(data);
  }

  async function adminListSupportTeam() {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_list_support_team");
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  async function adminAddSupportMember({ email, displayName = "", password = "" }) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanName = String(displayName || "").trim();
    const cleanPass = String(password || "");

    // First attempt to promote an already-registered user
    let { data, error } = await client.rpc("admin_add_support_member", {
      p_email: cleanEmail,
      p_display_name: cleanName || null,
    });
    if (error) throw error;

    // If not found and admin supplied an initial password, create Auth user via isolated non-persisted client
    if (data && data.ok === false && data.code === "user_not_found" && cleanPass) {
      if (cleanPass.length < 6) {
        throw new Error("كلمة المرور يجب أن تكون 6 أحرف على الأقل.");
      }
      const cfg = getConfig();
      const tempClient = window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { error: signUpErr } = await tempClient.auth.signUp({
        email: cleanEmail,
        password: cleanPass,
        options: cleanName ? { data: { display_name: cleanName, full_name: cleanName } } : undefined,
      });
      if (signUpErr) throw signUpErr;

      const retry = await client.rpc("admin_add_support_member", {
        p_email: cleanEmail,
        p_display_name: cleanName || null,
      });
      if (retry.error) throw retry.error;
      data = retry.data;
    }

    return data;
  }

  async function adminRemoveSupportMember(userId, deleteAccount = false) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_remove_support_member", {
      p_user_id: userId,
      p_delete_account: Boolean(deleteAccount),
    });
    if (error) throw error;
    return data;
  }

  /* ---------- Live Support Chat ---------- */
  async function supportCreateTicketMessage({ issueCategory, body, ticketId = null, senderName = "" }) {
    const client = getClient();
    if (!client) {
      return { ok: false, code: "not_configured", message: "خدمة الدعم الفني غير متصلة بقاعدة البيانات حاليًا." };
    }
    const { data, error } = await client.rpc("support_create_ticket_message", {
      p_issue_category: String(issueCategory || "استفسار عام").trim(),
      p_body: String(body || "").trim(),
      p_client_token: getClientToken(),
      p_ticket_id: ticketId || null,
      p_sender_name: String(senderName || "").trim() || null,
    });
    if (error) throw error;
    return data || { ok: false, message: "تعذر إرسال الرسالة." };
  }

  async function supportListMyTickets() {
    const client = getClient();
    if (!client) return [];
    const { data, error } = await client.rpc("support_list_my_tickets", {
      p_client_token: getClientToken(),
    });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  async function adminListSupportTickets(status = "all") {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_list_support_tickets", {
      p_status: String(status || "all"),
    });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  async function adminReplySupportTicket(ticketId, body) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_reply_support_ticket", {
      p_ticket_id: ticketId,
      p_body: String(body || "").trim(),
    });
    if (error) throw error;
    return data;
  }

  async function adminCloseSupportTicket(ticketId) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_close_support_ticket", {
      p_ticket_id: ticketId,
    });
    if (error) throw error;
    return data;
  }

  async function supportDeleteMyTicket(ticketId) {
    const client = getClient();
    if (!client) throw new Error("خدمة الدعم الفني غير متصلة بقاعدة البيانات حاليًا.");
    const { data, error } = await client.rpc("support_delete_my_ticket", {
      p_ticket_id: ticketId,
      p_client_token: getClientToken(),
    });
    if (error) throw error;
    return data;
  }

  async function adminDeleteSupportTicket(ticketId) {
    const client = getClient();
    if (!client) throw new Error("لم يتم ربط Supabase بعد.");
    const { data, error } = await client.rpc("admin_delete_support_ticket", {
      p_ticket_id: ticketId,
    });
    if (error) throw error;
    return data;
  }

  window.SpotlySupabase = {
    OFFICIAL_ADMIN_AVATAR,
    OFFICIAL_ADMIN_BIO,
    isOfficialAdminUsername,
    isReservedAdminUsername,
    resolveProfileAvatar,
    resolveProfileBio,
    SPOTLY_LEVELS,
    TOP_EXPLORER_CREST_SVG,
    resolveSpotlyLevel,
    renderAuthorLevelBadgeHtml,
    fetchUserLevelsMap,
    getConfig,
    isConfigured,
    getClient,
    getClientToken,
    escapeHtml,
    sanitizeUrl,
    normalizeCategory,
    formatCommunityPlace,
    fetchHiddenPlaceIds,
    isPlaceHidden,
    fetchActiveCommunityPlaces,
    fetchCommunityPlaceById,
    invalidatePublicCache,
    submitReport,
    uploadSubmissionPhotos,
    checkDuplicatePlace,
    submitPlaceRequest,
    trackPlaceRequest,
    getSession,
    checkIsAdmin,
    checkIsOwnerAdmin,
    signInAdmin,
    signOutAdmin,
    adminGetDashboardStats,
    adminGetReports,
    adminDismissReportsForPlace,
    adminTrashPlace,
    adminGetTrashedPlaces,
    adminRestorePlace,
    adminPermanentDeletePlace,
    adminEmptyTrash,
    adminGetSubmissions,
    adminSendAmbassadorSupportMessage,
    adminApproveSubmission,
    adminRejectSubmission,
    adminListSupportTeam,
    adminAddSupportMember,
    adminRemoveSupportMember,
    supportCreateTicketMessage,
    supportListMyTickets,
    supportDeleteMyTicket,
    adminListSupportTickets,
    adminReplySupportTicket,
    adminCloseSupportTicket,
    adminDeleteSupportTicket,
    dispatchInteractionPush,
  };
})();
