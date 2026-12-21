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
          detectSessionInUrl: false,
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

  function sanitizeUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
    } catch {
      return "";
    }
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

  async function submitPlaceRequest(payload) {
    const client = getClient();
    if (!client) {
      return {
        ok: false,
        code: "not_configured",
        message: "لم يتم ربط Supabase بعد. أضف بيانات المشروع في js/supabase-config.js.",
      };
    }
    const { data, error } = await client.rpc("submit_place_request", {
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
      p_phone: payload.phone,
      p_website: payload.website || null,
      p_opening_hours: payload.openingHours || null,
      p_images: Array.isArray(payload.images) ? payload.images : [],
      p_client_token: getClientToken(),
    });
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
    const { data, error } = await client
      .from("place_submissions")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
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
    return data;
  }

  window.SpotlySupabase = {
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
    submitPlaceRequest,
    trackPlaceRequest,
    getSession,
    checkIsAdmin,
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
    adminApproveSubmission,
    adminRejectSubmission,
  };
})();
