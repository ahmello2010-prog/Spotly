import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { searchPlaces } from "../js/search-matching.js";
import { findDuplicatePlace, loadRichPlacesCatalog } from "./place-duplicate.js";
import { isBannedCompanyMarketOrCenter } from "./place-exclusions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const DEFAULT_SUPABASE_URL = "https://zjcoinnqrfpmlmdzwqep.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_RXXRu81y0h4dmvPPGMtC1g_5tx1CZaJ";
const CACHE_TTL_MS = 60 * 1000;

export function buildPlaceAddress(place) {
  if (!place || typeof place !== "object") return "";
  const explicit = String(place.address || place.fullAddress || "").trim();
  if (explicit) return explicit;
  const parts = [];
  for (const candidate of [place.district, place.city, place.area, place.governorateName]) {
    const clean = String(candidate || "").trim();
    if (clean && !parts.includes(clean)) {
      parts.push(clean);
    }
  }
  if (parts.length) return parts.join("، ");
  if (isValidCoordinatePair(place.lat, place.lng)) {
    const sub = String(place.subcategory || "").trim();
    const coords = `${Number(place.lat).toFixed(4)}, ${Number(place.lng).toFixed(4)}`;
    return sub ? `${sub} — مصر (${coords})` : `مصر (${coords})`;
  }
  return "";
}

export function isValidCoordinatePair(lat, lng) {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat === "string" && lat.trim() === "") return false;
  if (typeof lng === "string" && lng.trim() === "") return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180
  );
}

export function formatCanonicalPlace(place, fallbackSource = "catalog") {
  if (!place || typeof place !== "object") return null;
  const id = String(place.id || "").trim();
  const name = String(place.name || place.name_ar || place.name_en || "").trim();
  if (!id || id.toLowerCase().startsWith("custom:") || !name) return null;
  if (!isValidCoordinatePair(place.lat, place.lng)) return null;

  const lat = Number(Number(place.lat).toFixed(6));
  const lng = Number(Number(place.lng).toFixed(6));
  const area = String(place.district || place.city || place.area || "").trim();
  const governorateName = String(place.governorateName || "").trim();

  return {
    id,
    name: name.slice(0, 120),
    address: buildPlaceAddress(place).slice(0, 240),
    lat,
    lng,
    category: String(place.category || "").trim(),
    subcategory: String(place.subcategory || "").trim(),
    area,
    governorateName,
    source: String(place.source || fallbackSource).trim() || fallbackSource,
    verified: true,
  };
}

function readSupabaseDefaults(rootDir) {
  const envUrl = String(process.env.SUPABASE_URL || "").trim();
  const envKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  if (envUrl && envKey) {
    return { url: envUrl.replace(/\/+$/, ""), anonKey: envKey };
  }
  try {
    const cfgPath = path.join(rootDir, "js", "supabase-config.js");
    const src = fs.readFileSync(cfgPath, "utf8");
    const urlMatch = src.match(/url:\s*["']([^"']+)["']/);
    const keyMatch = src.match(/anonKey:\s*["']([^"']+)["']/);
    return {
      url: String(urlMatch?.[1] || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, ""),
      anonKey: String(keyMatch?.[1] || DEFAULT_SUPABASE_ANON_KEY).trim(),
    };
  } catch {
    return {
      url: DEFAULT_SUPABASE_URL,
      anonKey: DEFAULT_SUPABASE_ANON_KEY,
    };
  }
}

export function loadLocalPlacesCatalog(rootDir = ROOT_DIR) {
  const byId = new Map();
  const list = [];

  const addEntry = (raw, sourceHint) => {
    if (!raw || typeof raw !== "object") return;
    const id = String(raw.id || "").trim();
    const name = String(raw.name || raw.name_ar || raw.name_en || "").trim();
    if (!id || !name || !isValidCoordinatePair(raw.lat, raw.lng)) return;
    if (isBannedCompanyMarketOrCenter(raw)) return;
    if (byId.has(id)) return;
    const normalized = {
      ...raw,
      id,
      name,
      address: buildPlaceAddress(raw),
      lat: Number(raw.lat),
      lng: Number(raw.lng),
      source: raw.source || sourceHint,
    };
    byId.set(id, normalized);
    list.push(normalized);
  };

  try {
    const curatedPath = path.join(rootDir, "data", "curated-places.json");
    if (fs.existsSync(curatedPath)) {
      const parsed = JSON.parse(fs.readFileSync(curatedPath, "utf8"));
      const curated = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.places) ? parsed.places : [];
      curated.forEach((p) => addEntry(p, "curated"));
    }
  } catch {
    // Ignore malformed curated file
  }

  try {
    const indexPath = path.join(rootDir, "data", "search-index.json");
    if (fs.existsSync(indexPath)) {
      const parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
      const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.places) ? parsed.places : [];
      items.forEach((p) => addEntry(p, "search_index"));
    }
  } catch {
    // Ignore malformed search index file
  }

  return { list, byId };
}

function mapCommunityRow(row) {
  if (!row || typeof row !== "object") return null;
  const name = String(row.name_ar || row.name_en || row.name || "").trim();
  const id = String(row.id || "").trim();
  if (!id || !name || !isValidCoordinatePair(row.lat, row.lng)) return null;
  return {
    id,
    name,
    name_ar: row.name_ar || null,
    name_en: row.name_en || null,
    category: String(row.category || "").trim(),
    subcategory: String(row.subcategory || row.category || "").trim(),
    governorateId: row.governorate_id || null,
    governorateName: row.governorate_name || "",
    areaId: row.area_id || null,
    area_id: row.area_id || null,
    areaName: row.area_name || "",
    area_name: row.area_name || "",
    district: row.area_name || "",
    city: row.area_name || "",
    address: buildPlaceAddress({
      address: row.address,
      district: row.area_name,
      governorateName: row.governorate_name,
    }),
    phone: row.phone || null,
    website: row.website || null,
    lat: Number(row.lat),
    lng: Number(row.lng),
    source: "community",
  };
}

function derivePostTitle(content, verifiedPlace) {
  if (verifiedPlace?.name) {
    const placeTitle = Array.from(String(verifiedPlace.name).trim()).slice(0, 110).join("").trim();
    if (placeTitle.length >= 2) {
      return placeTitle;
    }
  }
  const lines = String(content || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•\s]+/, "").replace(/^المكان:\s*/, "").trim());
  for (const line of lines) {
    const candidate = Array.from(line).slice(0, 80).join("").trim();
    if (candidate.length >= 2) {
      return candidate;
    }
  }
  return "خروجة جديدة في Spotly";
}

export function createPostPlaceService(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const defaults = readSupabaseDefaults(rootDir);
  const supabaseUrl = String(options.supabaseUrl || defaults.url).replace(/\/+$/, "");
  const supabaseAnonKey = String(options.supabaseAnonKey || defaults.anonKey);
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const catalog = options.catalog || loadLocalPlacesCatalog(rootDir);
  const richCatalog = options.richCatalog || loadRichPlacesCatalog(rootDir);
  const mysteryChallengeService = options.mysteryChallengeService || null;
  let hiddenCache = { at: 0, ids: new Set() };
  let communityCache = { at: 0, list: [], byId: new Map() };

  // Server-side idempotency & duplicate-reward guards
  const inFlightRequests = new Map();
  const completedRequests = new Map();
  const awardedPostIds = new Set();

  async function supaFetch(apiPath, { method = "GET", token = "", body = undefined, prefer = "" } = {}) {
    const headers = {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token || supabaseAnonKey}`,
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (prefer) {
      headers.Prefer = prefer;
    }
    const response = await fetchImpl(`${supabaseUrl}${apiPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { ok: response.ok, status: response.status, data: json, rawText: text };
  }

  async function getHiddenPlaceIds({ force = false } = {}) {
    if (!force && Date.now() - hiddenCache.at < CACHE_TTL_MS) {
      return new Set(hiddenCache.ids);
    }
    try {
      const res = await supaFetch("/rest/v1/rpc/get_public_hidden_place_ids", {
        method: "POST",
        body: {},
      });
      if (res.ok && Array.isArray(res.data)) {
        const ids = new Set(res.data.map((r) => String(r?.place_id || "")).filter(Boolean));
        hiddenCache = { at: Date.now(), ids };
        return new Set(ids);
      }
    } catch {
      // Fallback to stale/empty cache if Supabase RPC temporarily unreachable
    }
    return new Set(hiddenCache.ids);
  }

  async function getCommunityPlaces({ force = false } = {}) {
    if (!force && Date.now() - communityCache.at < CACHE_TTL_MS) {
      return communityCache;
    }
    try {
      const res = await supaFetch(
        "/rest/v1/places?select=id,name_ar,name_en,category,governorate_id,governorate_name,area_id,area_name,address,phone,website,lat,lng&is_trashed=eq.false&order=created_at.desc&limit=500",
      );
      if (res.ok && Array.isArray(res.data)) {
        const list = [];
        const byId = new Map();
        for (const row of res.data) {
          const mapped = mapCommunityRow(row);
          if (mapped && !byId.has(mapped.id)) {
            byId.set(mapped.id, mapped);
            list.push(mapped);
          }
        }
        communityCache = { at: Date.now(), list, byId };
      }
    } catch {
      // Keep previous cache on transient failure
    }
    return communityCache;
  }

  async function fetchCommunityPlaceById(placeId) {
    const cleanId = String(placeId || "").trim();
    if (!cleanId) return null;
    try {
      const res = await supaFetch(
        `/rest/v1/places?select=id,name_ar,name_en,category,governorate_id,governorate_name,area_id,area_name,address,phone,website,lat,lng&id=eq.${encodeURIComponent(cleanId)}&is_trashed=eq.false&limit=1`,
      );
      if (res.ok && Array.isArray(res.data) && res.data[0]) {
        return mapCommunityRow(res.data[0]);
      }
    } catch {
      return null;
    }
    return null;
  }

  async function searchRealPlaces(query = "", limit = 10) {
    const cleanLimit = Math.max(1, Math.min(30, Number(limit) || 10));
    const q = String(query || "").trim();
    const [hiddenIds, community] = await Promise.all([getHiddenPlaceIds(), getCommunityPlaces()]);

    const merged = [];
    const seen = new Set();
    for (const pl of [...community.list, ...catalog.list]) {
      if (!pl?.id || hiddenIds.has(pl.id) || seen.has(pl.id)) continue;
      if (isBannedCompanyMarketOrCenter(pl)) continue;
      seen.add(pl.id);
      merged.push(pl);
    }

    if (!q) {
      return merged
        .filter((pl) => pl.address || pl.source === "curated" || pl.source === "community")
        .slice(0, cleanLimit)
        .map((pl) => formatCanonicalPlace(pl))
        .filter(Boolean);
    }

    const matches = searchPlaces(merged, q, cleanLimit);
    return matches.map((pl) => formatCanonicalPlace(pl)).filter(Boolean);
  }

  async function verifySelectedPlace(rawPlace) {
    if (!rawPlace || typeof rawPlace !== "object") return null;
    if (rawPlace.isCustom === true) return null;
    const rawId = String(rawPlace.id || "").trim();
    if (!rawId || rawId.toLowerCase().startsWith("custom:")) return null;

    const hiddenIds = await getHiddenPlaceIds();
    if (hiddenIds.has(rawId)) return null;

    const localMatch = catalog.byId.get(rawId);
    if (localMatch) {
      return formatCanonicalPlace(localMatch);
    }

    const community = await getCommunityPlaces();
    const cachedCommunityMatch = community.byId.get(rawId);
    if (cachedCommunityMatch) {
      return formatCanonicalPlace(cachedCommunityMatch, "community");
    }

    const liveMatch = await fetchCommunityPlaceById(rawId);
    if (liveMatch) {
      return formatCanonicalPlace(liveMatch, "community");
    }

    return null;
  }

  async function authenticateUser(accessToken) {
    const token = String(accessToken || "").trim();
    if (!token) return null;
    const res = await supaFetch("/auth/v1/user", { method: "GET", token });
    if (!res.ok || !res.data?.id) return null;
    return res.data;
  }

  async function executePublish({ user, token, payload }) {
    const content = String(payload?.content || "").trim();
    if (content.length < 2 || content.length > 3000) {
      return {
        status: 400,
        body: { ok: false, code: "invalid_content", xpAwarded: 0, message: "احكي تجربتك في نص المنشور قبل النشر (حرفين على الأقل)." },
      };
    }

    const challenge = payload?.challenge?.challengeId
      ? {
          challengeId: String(payload.challenge.challengeId).trim(),
          batchId: payload.challenge.batchId ? String(payload.challenge.batchId).trim() : null,
          placeName: String(payload.challenge.placeName || "").trim(),
        }
      : null;

    const mediaRecordsInput = Array.isArray(payload?.mediaRecords) ? payload.mediaRecords : [];
    if (challenge && mediaRecordsInput.length < 1) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "photo_required",
          xpAwarded: 0,
          message: "لاحتساب +100 نقطة للتحدي السري، يجب رفع صورة أو فيديو واحد على الأقل للمكان داخل البوست.",
        },
      };
    }

    // Authoritative server-side verification: manual names / invalid IDs / empty selection -> null (0 XP)
    const dynamicChallenge = challenge && mysteryChallengeService?.getVerifiedChosenChallenge
      ? mysteryChallengeService.getVerifiedChosenChallenge({
          userId: user.id,
          batchId: challenge.batchId,
          challengeId: challenge.challengeId,
        })
      : null;
    let verifiedPlace = await verifySelectedPlace(payload?.selectedPlace || null);
    if (!verifiedPlace && dynamicChallenge?.canonicalPlace) {
      verifiedPlace = dynamicChallenge.canonicalPlace;
    }
    const placesPayload = verifiedPlace ? [verifiedPlace] : [];
    const title = derivePostTitle(content, verifiedPlace);

    async function ensureUserProfileRow() {
      const meta = user.user_metadata || {};
      const displayName = String(
        meta.display_name || meta.full_name || meta.name || (user.email ? user.email.split("@")[0] : "") || "مستكشف Spotly",
      )
        .trim()
        .slice(0, 50) || "مستكشف Spotly";
      let baseHandle = String(user.email ? user.email.split("@")[0] : "spotly")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "")
        .slice(0, 14) || "user";
      if (/spotlyadmin/i.test(baseHandle)) baseHandle = "spotly";
      const suffix = String(user.id || "").replace(/-/g, "").slice(0, 6) || "000000";
      await supaFetch("/rest/v1/profiles?on_conflict=user_id", {
        method: "POST",
        token,
        prefer: "resolution=ignore-duplicates",
        body: {
          user_id: user.id,
          display_name: displayName,
          username: `${baseHandle}_${suffix}`,
        },
      });
    }

    // 1. Create post row
    const postRowPayload = {
      user_id: user.id,
      title,
      content,
      places: placesPayload,
      is_public: true,
    };
    let postCreateRes = await supaFetch("/rest/v1/posts", {
      method: "POST",
      token,
      prefer: "return=representation",
      body: postRowPayload,
    });

    if (!postCreateRes.ok && (postCreateRes.data?.code === "23503" || /profiles/i.test(postCreateRes.data?.message || ""))) {
      await ensureUserProfileRow();
      postCreateRes = await supaFetch("/rest/v1/posts", {
        method: "POST",
        token,
        prefer: "return=representation",
        body: postRowPayload,
      });
    }

    const createdPost = Array.isArray(postCreateRes.data) ? postCreateRes.data[0] : postCreateRes.data;
    if (!postCreateRes.ok || !createdPost?.id) {
      return {
        status: postCreateRes.status >= 400 ? postCreateRes.status : 502,
        body: {
          ok: false,
          code: "post_create_failed",
          xpAwarded: 0,
          message: postCreateRes.data?.message || "تعذر إنشاء المنشور. لم يتم منح أي نقاط.",
        },
      };
    }

    const rollbackPost = async () => {
      try {
        await supaFetch(`/rest/v1/posts?id=eq.${encodeURIComponent(createdPost.id)}&user_id=eq.${encodeURIComponent(user.id)}`, {
          method: "DELETE",
          token,
        });
      } catch {
        // Best-effort rollback
      }
    };

    // 2. Attach uploaded media records (if any) before awarding XP
    if (mediaRecordsInput.length > 0) {
      const sanitizedMedia = mediaRecordsInput
        .slice(0, 6)
        .map((rec, idx) => ({
          post_id: createdPost.id,
          user_id: user.id,
          image_url: String(rec?.image_url || "").trim(),
          storage_path: rec?.storage_path ? String(rec.storage_path).trim() : null,
          sort_order: idx,
        }))
        .filter((rec) => /^https?:\/\//i.test(rec.image_url));

      if (sanitizedMedia.length > 0) {
        const imgRes = await supaFetch("/rest/v1/post_images", {
          method: "POST",
          token,
          body: sanitizedMedia,
        });
        if (!imgRes.ok) {
          await rollbackPost();
          return {
            status: 502,
            body: {
              ok: false,
              code: "post_media_failed",
              xpAwarded: 0,
              message: imgRes.data?.message || "تعذر ربط صور المنشور، تم إلغاء النشر دون احتساب نقاط.",
            },
          };
        }
      }
    }

    // 3. Award XP strictly once per post & ONLY when verified place or valid challenge exists
    let xpAwarded = 0;
    let newBadges = [];
    let rewardMessage = "تم نشر خروجتك بنجاح (0 XP).";

    const shouldAwardNormalPlace = Boolean(!challenge && verifiedPlace);
    const shouldAwardChallenge = Boolean(challenge);

    if ((shouldAwardNormalPlace || shouldAwardChallenge) && !awardedPostIds.has(createdPost.id)) {
      const rpcBody11 = {
        p_post_id: createdPost.id,
        p_place_id: verifiedPlace ? verifiedPlace.id : null,
        p_place_name: verifiedPlace ? verifiedPlace.name : challenge?.placeName || null,
        p_place_category: verifiedPlace?.category || null,
        p_area_name: verifiedPlace?.area || verifiedPlace?.address || null,
        p_governorate_name: verifiedPlace?.governorateName || null,
        p_is_hidden_spot: Boolean(challenge),
        p_challenge_id: challenge?.challengeId || null,
        p_batch_id: challenge?.batchId || null,
        p_lat: verifiedPlace ? verifiedPlace.lat : null,
        p_lng: verifiedPlace ? verifiedPlace.lng : null,
      };

      let rewardRes = await supaFetch("/rest/v1/rpc/claim_post_visit_reward", {
        method: "POST",
        token,
        body: rpcBody11,
      });

      // Compatibility fallback if remote DB has 06_challenges_media_monthly.sql (9-param) before 10 is run.
      // Safe because verifiedPlace has already been strictly validated on the server above.
      if (!rewardRes.ok && /Could not find the function/i.test(rewardRes.data?.message || rewardRes.rawText || "")) {
        const rpcBody9 = {
          p_post_id: createdPost.id,
          p_place_id: verifiedPlace ? verifiedPlace.id : null,
          p_place_name: verifiedPlace ? verifiedPlace.name : challenge?.placeName || null,
          p_place_category: verifiedPlace?.category || null,
          p_area_name: verifiedPlace?.area || verifiedPlace?.address || null,
          p_governorate_name: verifiedPlace?.governorateName || null,
          p_is_hidden_spot: Boolean(challenge),
          p_challenge_id: challenge?.challengeId || null,
          p_batch_id: challenge?.batchId || null,
        };
        rewardRes = await supaFetch("/rest/v1/rpc/claim_post_visit_reward", {
          method: "POST",
          token,
          body: rpcBody9,
        });
      }

      // Compatibility fallback if remote DB still runs 10_verified_post_place_rewards.sql (requires public.challenges row)
      // Safe because dynamicChallenge has already been verified on the server from our verified OSM/Curated pool.
      if (
        dynamicChallenge &&
        (!rewardRes.ok || rewardRes.data?.ok === false) &&
        /التحدي غير موجود|يجب اختيار هذا المكان/i.test(rewardRes.data?.message || rewardRes.rawText || "")
      ) {
        const verifiedFallbackBody = {
          p_post_id: createdPost.id,
          p_place_id: verifiedPlace ? verifiedPlace.id : null,
          p_place_name: verifiedPlace ? verifiedPlace.name : null,
          p_place_category: verifiedPlace?.category || null,
          p_area_name: verifiedPlace?.area || verifiedPlace?.address || null,
          p_governorate_name: verifiedPlace?.governorateName || null,
          p_is_hidden_spot: true,
          p_challenge_id: null,
          p_batch_id: null,
          p_lat: verifiedPlace ? verifiedPlace.lat : null,
          p_lng: verifiedPlace ? verifiedPlace.lng : null,
        };
        rewardRes = await supaFetch("/rest/v1/rpc/claim_post_visit_reward", {
          method: "POST",
          token,
          body: verifiedFallbackBody,
        });
      }

      if (!rewardRes.ok || rewardRes.data?.ok === false) {
        await rollbackPost();
        return {
          status: 400,
          body: {
            ok: false,
            code: rewardRes.data?.code || "reward_failed",
            xpAwarded: 0,
            message: rewardRes.data?.message || "تعذر احتساب المكافأة للمنشور، تم التراجع عن النشر.",
          },
        };
      }

      if (challenge && mysteryChallengeService?.markBatchCompleted) {
        mysteryChallengeService.markBatchCompleted({
          userId: user.id,
          batchId: challenge.batchId,
          postId: createdPost.id,
        });
      }

      const rawAwarded = Number(rewardRes.data?.xp_awarded || 0);
      const maxAllowed = challenge ? 100 : 50;
      xpAwarded = Math.max(0, Math.min(maxAllowed, rawAwarded));
      if (xpAwarded > 0) {
        awardedPostIds.add(createdPost.id);
      }
      if (Array.isArray(rewardRes.data?.new_badges)) {
        newBadges = rewardRes.data.new_badges;
      }
      const badgesNote = newBadges.length ? ` · إنجاز جديد: ${[...new Set(newBadges)].join("، ")}` : "";
      rewardMessage = xpAwarded > 0
        ? `تم نشر خروجتك (+${xpAwarded} XP)!${badgesNote}`
        : `تم نشر خروجتك بنجاح!${badgesNote}`;
    } else {
      // No verified place (0 XP): sync badges only without calling XP-granting reward RPC
      try {
        const badgeRes = await supaFetch("/rest/v1/rpc/sync_my_badges", {
          method: "POST",
          token,
          body: {},
        });
        if (badgeRes.ok && Array.isArray(badgeRes.data)) {
          newBadges = badgeRes.data;
        }
      } catch {
        // Optional RPC if 10 migration not applied yet
      }
      const badgesNote = newBadges.length ? ` · إنجاز جديد: ${[...new Set(newBadges)].join("، ")}` : "";
      rewardMessage = `تم نشر خروجتك بنجاح (0 XP)!${badgesNote}`;
    }

    return {
      status: 201,
      body: {
        ok: true,
        post: createdPost,
        place: verifiedPlace,
        xpAwarded,
        newBadges,
        message: rewardMessage,
      },
    };
  }

  async function publishPost({ accessToken, body }) {
    const user = await authenticateUser(accessToken);
    if (!user) {
      return {
        status: 401,
        body: { ok: false, code: "unauthenticated", xpAwarded: 0, message: "يجب تسجيل الدخول أولًا لنشر المنشور." },
      };
    }

    const clientRequestId = String(body?.clientRequestId || "").trim().slice(0, 120);
    const idempotencyKey = clientRequestId ? `${user.id}:${clientRequestId}` : "";

    if (idempotencyKey) {
      if (completedRequests.has(idempotencyKey)) {
        const cached = completedRequests.get(idempotencyKey);
        return {
          status: cached.status,
          body: {
            ...cached.body,
            deduplicated: true,
          },
        };
      }
      if (inFlightRequests.has(idempotencyKey)) {
        const existing = await inFlightRequests.get(idempotencyKey);
        return {
          status: existing.status,
          body: {
            ...existing.body,
            deduplicated: true,
          },
        };
      }
    }

    const promise = executePublish({ user, token: String(accessToken).trim(), payload: body });
    if (idempotencyKey) {
      inFlightRequests.set(idempotencyKey, promise);
    }

    try {
      const result = await promise;
      if (idempotencyKey && result.body?.ok) {
        completedRequests.set(idempotencyKey, result);
        if (completedRequests.size > 500) {
          const oldestKey = completedRequests.keys().next().value;
          completedRequests.delete(oldestKey);
        }
      }
      return result;
    } finally {
      if (idempotencyKey) {
        inFlightRequests.delete(idempotencyKey);
      }
    }
  }

  async function checkDuplicatePlace(payload = {}) {
    const [hiddenIds, community] = await Promise.all([
      getHiddenPlaceIds({ force: true }),
      getCommunityPlaces({ force: true }),
    ]);

    const merged = [];
    const seen = new Set();
    for (const pl of [...community.list, ...richCatalog]) {
      if (!pl?.id || hiddenIds.has(pl.id) || seen.has(pl.id)) continue;
      seen.add(pl.id);
      merged.push(pl);
    }

    const result = findDuplicatePlace(payload, merged, hiddenIds);
    return {
      ok: true,
      isDuplicate: result.isDuplicate,
      match: result.match,
    };
  }

  return {
    searchRealPlaces,
    verifySelectedPlace,
    checkDuplicatePlace,
    publishPost,
    catalogCount: catalog.list.length,
  };
}
