import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.js";
import { createPostPlaceService } from "../lib/post-place-service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createMockSupabaseTransport({
  userId = "user-123",
  failPostInsert = false,
  failPostImagesInsert = false,
  failRewardRpc = false,
  missingProfileInitially = false,
  hiddenPlaceIds = [],
  communityPlaces = [],
} = {}) {
  const posts = new Map();
  const profiles = new Set(missingProfileInitially ? [] : [userId]);
  const postImages = [];
  const deletedPosts = [];
  const rewardRpcCalls = [];
  const syncBadgesCalls = [];
  const xpAwardedByPost = new Map();
  let nextPostNum = 1;

  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const method = String(init.method || "GET").toUpperCase();
    const authHeader = String(init.headers?.Authorization || "");
    const body = init.body ? JSON.parse(init.body) : null;

    if (pathname === "/auth/v1/user") {
      if (authHeader !== "Bearer valid-jwt-token") {
        return new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 });
      }
      return new Response(JSON.stringify({ id: userId, email: "tester@spotly.app" }), { status: 200 });
    }

    if (pathname === "/rest/v1/rpc/get_public_hidden_place_ids") {
      return new Response(JSON.stringify(hiddenPlaceIds.map((id) => ({ place_id: id }))), { status: 200 });
    }

    if (pathname === "/rest/v1/places") {
      const idParam = parsed.searchParams.get("id");
      if (idParam && idParam.startsWith("eq.")) {
        const wantedId = idParam.slice(3);
        const found = communityPlaces.filter((pl) => pl.id === wantedId && !pl.is_trashed);
        return new Response(JSON.stringify(found), { status: 200 });
      }
      return new Response(JSON.stringify(communityPlaces.filter((pl) => !pl.is_trashed)), { status: 200 });
    }

    if (pathname === "/rest/v1/profiles" && method === "POST") {
      if (body?.user_id) profiles.add(body.user_id);
      return new Response(JSON.stringify([body]), { status: 201 });
    }

    if (pathname === "/rest/v1/posts" && method === "POST") {
      if (failPostInsert) {
        return new Response(JSON.stringify({ message: "Database insert error" }), { status: 500 });
      }
      if (!profiles.has(body?.user_id)) {
        return new Response(
          JSON.stringify({
            code: "23503",
            message: 'insert or update on table "posts" violates foreign key constraint "posts_user_id_fkey"',
            details: 'Key is not present in table "profiles".',
          }),
          { status: 409 },
        );
      }
      const id = `00000000-0000-4000-8000-${String(nextPostNum++).padStart(12, "0")}`;
      const row = {
        id,
        ...body,
        created_at: new Date().toISOString(),
      };
      posts.set(id, row);
      return new Response(JSON.stringify([row]), { status: 201 });
    }

    if (pathname === "/rest/v1/posts" && method === "DELETE") {
      const idParam = parsed.searchParams.get("id") || "";
      const id = idParam.replace(/^eq\./, "");
      if (id && posts.has(id)) {
        posts.delete(id);
        deletedPosts.push(id);
      }
      return new Response("", { status: 204 });
    }

    if (pathname === "/rest/v1/post_images" && method === "POST") {
      if (failPostImagesInsert) {
        return new Response(JSON.stringify({ message: "Failed to link post images" }), { status: 500 });
      }
      const rows = Array.isArray(body) ? body : [body];
      postImages.push(...rows);
      return new Response(JSON.stringify(rows), { status: 201 });
    }

    if (pathname === "/rest/v1/rpc/sync_my_badges") {
      syncBadgesCalls.push(body);
      return new Response(JSON.stringify([]), { status: 200 });
    }

    if (pathname === "/rest/v1/rpc/claim_post_visit_reward") {
      rewardRpcCalls.push(body);
      if (failRewardRpc) {
        return new Response(JSON.stringify({ ok: false, message: "Reward verification failed" }), { status: 200 });
      }
      const postId = body?.p_post_id;
      const post = posts.get(postId);
      if (!post) {
        return new Response(JSON.stringify({ ok: false, code: "invalid_post" }), { status: 200 });
      }
      // Mirror SQL 10 idempotency & verified place enforcement in the mock DB too
      if (xpAwardedByPost.has(postId)) {
        return new Response(
          JSON.stringify({ ok: true, xp_awarded: 0, already_rewarded: true, new_badges: [] }),
          { status: 200 },
        );
      }
      if (body?.p_challenge_id) {
        xpAwardedByPost.set(postId, 100);
        return new Response(JSON.stringify({ ok: true, xp_awarded: 100, new_badges: ["صائد الأماكن المخفية"] }), {
          status: 200,
        });
      }
      const pid = String(body?.p_place_id || "");
      const hasValidCoords =
        typeof body?.p_lat === "number" &&
        Number.isFinite(body.p_lat) &&
        typeof body?.p_lng === "number" &&
        Number.isFinite(body.p_lng);
      if (!pid || pid.startsWith("custom:") || !hasValidCoords) {
        return new Response(JSON.stringify({ ok: true, xp_awarded: 0, new_badges: [] }), { status: 200 });
      }
      xpAwardedByPost.set(postId, 50);
      return new Response(JSON.stringify({ ok: true, xp_awarded: 50, new_badges: ["أول خطوة"] }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: `Unhandled mock route: ${method} ${pathname}` }), { status: 404 });
  };

  return {
    fetchImpl,
    posts,
    profiles,
    postImages,
    deletedPosts,
    rewardRpcCalls,
    syncBadgesCalls,
    xpAwardedByPost,
  };
}

async function startTestServer(transportOptions = {}) {
  const transport = createMockSupabaseTransport(transportOptions);
  const service = createPostPlaceService({
    rootDir: ROOT,
    fetchImpl: transport.fetchImpl,
  });
  const app = createApp({ postPlaceService: service });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    transport,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("1. GET /api/places/search returns real places with id, name, address, lat, lng and excludes hidden places", async () => {
  const srv = await startTestServer({
    communityPlaces: [
      {
        id: "comm-test-1",
        name_ar: "كافيه النيل التجريبي",
        name_en: "Nile Test Cafe",
        category: "cafe",
        governorate_name: "القاهرة",
        area_name: "الزمالك",
        address: "شارع 26 يوليو، الزمالك",
        lat: 30.0609,
        lng: 31.2197,
        is_trashed: false,
      },
    ],
  });
  try {
    const res = await fetch(`${srv.baseUrl}/api/places/search?q=${encodeURIComponent("كافيه")}&limit=8`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.ok(Array.isArray(body.places) && body.places.length > 0);

    const first = body.places[0];
    assert.ok(first.id && !String(first.id).startsWith("custom:"));
    assert.ok(first.name);
    assert.ok(typeof first.address === "string" && first.address.length > 0);
    assert.equal(typeof first.lat, "number");
    assert.equal(typeof first.lng, "number");
    assert.equal(first.verified, true);
  } finally {
    await srv.close();
  }
});

test("2. Publishing WITHOUT a place succeeds with 0 XP and never calls claim_post_visit_reward", async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-no-place-1",
        content: "خروجة جميلة مع الصحاب من غير تحديد مكان",
        selectedPlace: null,
      }),
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.xpAwarded, 0);
    assert.equal(data.place, null);
    assert.deepEqual(data.post.places, []);
    assert.equal(srv.transport.rewardRpcCalls.length, 0);
    assert.equal(srv.transport.xpAwardedByPost.size, 0);
  } finally {
    await srv.close();
  }
});

test("3. Publishing WITH a valid real place from search grants +50 XP and saves id, name, address, lat, lng", async () => {
  const srv = await startTestServer();
  try {
    const searchRes = await fetch(`${srv.baseUrl}/api/places/search?q=${encodeURIComponent("الأزهر")}&limit=5`);
    const searchBody = await searchRes.json();
    const chosenPlace = searchBody.places[0];
    assert.ok(chosenPlace, "Expected a real place from search results");

    const res = await fetch(`${srv.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-with-place-1",
        content: "أجواء هادية ومكان تحفة للخروجة",
        selectedPlace: chosenPlace,
      }),
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.xpAwarded, 50);
    assert.equal(data.place.id, chosenPlace.id);
    assert.equal(data.place.name, chosenPlace.name);
    assert.equal(data.place.address, chosenPlace.address);
    assert.equal(data.place.lat, chosenPlace.lat);
    assert.equal(data.place.lng, chosenPlace.lng);
    assert.equal(data.post.places.length, 1);
    assert.equal(data.post.places[0].id, chosenPlace.id);
    assert.equal(srv.transport.rewardRpcCalls.length, 1);
    assert.equal(srv.transport.xpAwardedByPost.get(data.post.id), 50);
  } finally {
    await srv.close();
  }
});

test("4. Changing selected place before publish saves ONLY the final place and awards +50 XP once", async () => {
  const srv = await startTestServer();
  try {
    const searchRes = await fetch(`${srv.baseUrl}/api/places/search?limit=5`);
    const { places } = await searchRes.json();
    assert.ok(places.length >= 2);
    const placeA = places[0];
    const placeB = places[1];

    // User selected placeA then changed to placeB before clicking publish
    const res = await fetch(`${srv.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-changed-place-1",
        content: "غيرت المكان في آخر لحظة وطلعت خروجة ممتازة",
        selectedPlace: placeB,
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.xpAwarded, 50);
    assert.equal(data.post.places.length, 1);
    assert.equal(data.post.places[0].id, placeB.id);
    assert.notEqual(data.post.places[0].id, placeA.id);
    assert.equal(srv.transport.rewardRpcCalls.length, 1);
  } finally {
    await srv.close();
  }
});

test("5. Removing selected place before publish saves no place and awards 0 XP", async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-removed-place-1",
        content: "مسحت المكان قبل النشر وبشوف النقاط",
        selectedPlace: null,
      }),
    });
    const data = await res.json();
    assert.equal(res.status, 201);
    assert.equal(data.xpAwarded, 0);
    assert.deepEqual(data.post.places, []);
    assert.equal(srv.transport.rewardRpcCalls.length, 0);
  } finally {
    await srv.close();
  }
});

test("6. Manual typed place name / custom: ID / forged ID / invalid place awards 0 XP", async () => {
  const srv = await startTestServer();
  try {
    const fakeAttempts = [
      { id: null, name: "كافيه كتبته يدوي" },
      { id: "custom:كافيه يدوي", name: "كافيه يدوي", lat: 30.044, lng: 31.235 },
      { id: "forged-nonexistent-place-999", name: "مكان غير موجود", lat: 30.044, lng: 31.235 },
      { isCustom: true, id: "osm:node:999999", name: "محاولة التفاف", lat: 30.044, lng: 31.235 },
    ];

    for (let i = 0; i < fakeAttempts.length; i++) {
      const res = await fetch(`${srv.baseUrl}/api/posts/publish`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer valid-jwt-token",
        },
        body: JSON.stringify({
          clientRequestId: `req-manual-${i}`,
          content: "بجرب كتابة اسم مكان يدوي بدون اختيار من البحث",
          selectedPlace: fakeAttempts[i],
        }),
      });
      const data = await res.json();
      assert.equal(res.status, 201);
      assert.equal(data.ok, true);
      assert.equal(data.xpAwarded, 0, `Attempt ${i} must award 0 XP`);
      assert.equal(data.place, null);
      assert.deepEqual(data.post.places, []);
    }
    assert.equal(srv.transport.rewardRpcCalls.length, 0);
  } finally {
    await srv.close();
  }
});

test("7. Publish failures roll back post creation and award 0 XP", async () => {
  const searchSrv = await startTestServer();
  const searchRes = await fetch(`${searchSrv.baseUrl}/api/places/search?limit=1`);
  const chosenPlace = (await searchRes.json()).places[0];
  await searchSrv.close();

  // Case A: post insert failure
  const srvFailPost = await startTestServer({ failPostInsert: true });
  try {
    const res = await fetch(`${srvFailPost.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-fail-post",
        content: "تجربة فشل الحفظ",
        selectedPlace: chosenPlace,
      }),
    });
    assert.equal(res.status, 500);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.xpAwarded, 0);
    assert.equal(srvFailPost.transport.rewardRpcCalls.length, 0);
    assert.equal(srvFailPost.transport.posts.size, 0);
  } finally {
    await srvFailPost.close();
  }

  // Case B: post_images insert failure rolls back created post & awards 0 XP
  const srvFailImages = await startTestServer({ failPostImagesInsert: true });
  try {
    const res = await fetch(`${srvFailImages.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-fail-img",
        content: "تجربة فشل ربط الصور",
        selectedPlace: chosenPlace,
        mediaRecords: [{ image_url: "https://example.com/photo.jpg", storage_path: "u/p/1.jpg" }],
      }),
    });
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.xpAwarded, 0);
    assert.equal(srvFailImages.transport.posts.size, 0, "Created post must be rolled back");
    assert.equal(srvFailImages.transport.deletedPosts.length, 1);
    assert.equal(srvFailImages.transport.rewardRpcCalls.length, 0);
  } finally {
    await srvFailImages.close();
  }

  // Case C: reward RPC failure rolls back created post & awards 0 XP
  const srvFailRpc = await startTestServer({ failRewardRpc: true });
  try {
    const res = await fetch(`${srvFailRpc.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-fail-rpc",
        content: "تجربة فشل تسجيل النقاط",
        selectedPlace: chosenPlace,
      }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.xpAwarded, 0);
    assert.equal(srvFailRpc.transport.posts.size, 0, "Post must be rolled back if reward fails");
    assert.equal(srvFailRpc.transport.deletedPosts.length, 1);
  } finally {
    await srvFailRpc.close();
  }
});

test("8. Duplicate & concurrent publish requests award XP strictly once per post", async () => {
  const srv = await startTestServer();
  try {
    const searchRes = await fetch(`${srv.baseUrl}/api/places/search?limit=1`);
    const chosenPlace = (await searchRes.json()).places[0];

    const makePublishReq = () =>
      fetch(`${srv.baseUrl}/api/posts/publish`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer valid-jwt-token",
        },
        body: JSON.stringify({
          clientRequestId: "same-request-uuid-001",
          content: "اختبار منع تكرار النشر والمكافأة لنفس البوست",
          selectedPlace: chosenPlace,
        }),
      });

    // Concurrent duplicate submission
    const [res1, res2] = await Promise.all([makePublishReq(), makePublishReq()]);
    const data1 = await res1.json();
    const data2 = await res2.json();

    assert.equal(data1.ok, true);
    assert.equal(data2.ok, true);
    assert.equal(data1.post.id, data2.post.id);
    assert.equal(srv.transport.posts.size, 1, "Only one post should be created");
    assert.equal(srv.transport.rewardRpcCalls.length, 1, "Reward RPC must be called only once");
    assert.equal(srv.transport.xpAwardedByPost.get(data1.post.id), 50);

    // Sequential third duplicate submission
    const res3 = await makePublishReq();
    const data3 = await res3.json();
    assert.equal(data3.deduplicated, true);
    assert.equal(data3.post.id, data1.post.id);
    assert.equal(srv.transport.posts.size, 1);
    assert.equal(srv.transport.rewardRpcCalls.length, 1);
  } finally {
    await srv.close();
  }
});

test("9. SQL migration 10 & UI files satisfy all place-selection, optionality, and post display requirements", () => {
  const sql10 = readFileSync(path.join(ROOT, "supabase", "10_verified_post_place_rewards.sql"), "utf8");
  assert.match(sql10, /add column if not exists xp_awarded integer/i);
  assert.match(sql10, /pg_advisory_xact_lock/);
  assert.match(sql10, /lower\(v_place_id\) not like 'custom:%'/i);
  assert.match(sql10, /v_has_verified_place/);
  assert.match(sql10, /on conflict \(user_id, source_type, source_ref\) do nothing/i);

  const profileHtml = readFileSync(path.join(ROOT, "profile.html"), "utf8");
  assert.match(profileHtml, /\(اختياري\)/);
  assert.match(profileHtml, /prof-post-expected-reward/);
  assert.match(profileHtml, /نشر الخروجة \(0 XP\)/);
  assert.equal(/prof-post-add-custom/.test(profileHtml), false);

  const profileJs = readFileSync(path.join(ROOT, "js", "profile.js"), "utf8");
  assert.match(profileJs, /openPlaceSearchResults/);
  assert.match(profileJs, /تغيير المكان/);
  assert.match(profileJs, /إزالة/);
  assert.match(profileJs, /\/api\/posts\/publish/);
  assert.match(profileJs, /comm-post-place-card/);

  const communityJs = readFileSync(path.join(ROOT, "js", "community.js"), "utf8");
  const postJs = readFileSync(path.join(ROOT, "js", "post.js"), "utf8");
  assert.match(communityJs, /comm-post-place-card__address/);
  assert.match(communityJs, /google\.com\/maps\/search/);
  assert.match(postJs, /comm-post-place-card__address/);
  assert.match(postJs, /google\.com\/maps\/search/);
});

test("10. Placeless post succeeds with 0 XP even with emoji/whitespace edge-case titles and missing profile FK recovery", async () => {
  const srv = await startTestServer({ missingProfileInitially: true });
  try {
    const emojiContent = `${"ا".repeat(79)}🎉 ودي خروجة بدون تحديد مكان`;
    const res = await fetch(`${srv.baseUrl}/api/posts/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt-token",
      },
      body: JSON.stringify({
        clientRequestId: "req-no-place-recovery-1",
        content: emojiContent,
        selectedPlace: null,
      }),
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.xpAwarded, 0);
    assert.equal(data.place, null);
    assert.deepEqual(data.post.places, []);
    assert.ok(srv.transport.profiles.has("user-123"));
    assert.equal(srv.transport.rewardRpcCalls.length, 0);
    assert.ok(Array.from(data.post.title).length <= 80);
    assert.equal(/\uFFFD/.test(data.post.title), false);
  } finally {
    await srv.close();
  }
});
