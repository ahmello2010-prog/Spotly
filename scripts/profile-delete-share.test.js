import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createDeleteAuthSandbox({
  initialUser = { id: "user-1", email: "user@example.com" },
  username = "explorer_one",
  isOfficialAdmin = false,
  rpcResult = { data: { deleted: true }, error: null },
} = {}) {
  const authCode = readFileSync(path.join(ROOT, "js", "auth.js"), "utf8");
  const redirects = [];
  const signOutCalls = [];
  const rpcCalls = [];
  let guestFlag = "1";

  const sessionObj = initialUser ? { user: initialUser } : null;

  const mockClient = {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      getSession: async () => ({ data: { session: sessionObj }, error: null }),
      signOut: async (opts) => {
        signOutCalls.push(opts || null);
        return { error: null };
      },
    },
    rpc: async (fnName, params) => {
      rpcCalls.push({ fnName, params: params || null });
      return rpcResult;
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: initialUser
              ? {
                  user_id: initialUser.id,
                  username,
                  display_name: "Explorer",
                  bio: "",
                  avatar_url: "",
                  governorate: "",
                }
              : null,
            error: null,
          }),
        }),
      }),
    }),
  };

  const sandbox = {
    window: {
      location: {
        href: "http://127.0.0.1:3000/profile.html?view=edit",
        origin: "http://127.0.0.1:3000",
        pathname: "/profile.html",
        search: "?view=edit",
        hash: "",
        replace: (url) => redirects.push(url),
      },
      SpotlySupabase: {
        getClient: () => mockClient,
        escapeHtml: (v) => String(v ?? ""),
        isOfficialAdminUsername: () => isOfficialAdmin,
      },
    },
    document: {
      readyState: "complete",
      querySelectorAll: () => [],
      getElementById: () => null,
      addEventListener: () => {},
    },
    sessionStorage: {
      getItem: (k) => (k === "spotly_guest_mode_v1" ? guestFlag : null),
      setItem: (k, v) => {
        if (k === "spotly_guest_mode_v1") guestFlag = String(v);
      },
      removeItem: (k) => {
        if (k === "spotly_guest_mode_v1") guestFlag = null;
      },
    },
    URL,
    console,
    setTimeout,
  };
  sandbox.window.window = sandbox.window;

  vm.runInNewContext(authCode, sandbox);
  return {
    SpotlyAuth: sandbox.window.SpotlyAuth,
    redirects,
    signOutCalls,
    rpcCalls,
    getGuestFlag: () => guestFlag,
  };
}

function createPlaceShareSandbox(href = "https://spotly.app/pages/place.html?id=123&foo=bar#top") {
  const placeCode = readFileSync(path.join(ROOT, "js", "place.js"), "utf8");
  const noopEl = {
    hidden: false,
    textContent: "",
    innerHTML: "",
    addEventListener: () => {},
  };

  const sandbox = {
    window: {
      location: { href },
      WTPOverpass: {
        getSessionPlace: () => null,
        fetchPlaceById: async () => null,
      },
      WTPReports: null,
      SpotlySupabase: null,
    },
    document: {
      getElementById: () => ({ ...noopEl }),
      createElement: () => ({ ...noopEl }),
      body: { appendChild: () => {} },
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    URL,
    URLSearchParams,
    encodeURIComponent,
    console,
  };
  sandbox.window.window = sandbox.window;

  vm.runInNewContext(placeCode, sandbox);
  return sandbox.window.WTPPlaceShare;
}

test("1. SpotlyAuth.deleteAccount calls delete_my_account RPC, signs out locally, clears guest flag, and redirects to index.html", async () => {
  const ctx = createDeleteAuthSandbox();
  await ctx.SpotlyAuth.init();
  await ctx.SpotlyAuth.deleteAccount();

  assert.equal(ctx.rpcCalls.length, 1);
  assert.equal(ctx.rpcCalls[0].fnName, "delete_my_account");
  assert.equal(ctx.signOutCalls.length, 1);
  assert.equal(ctx.signOutCalls[0]?.scope, "local");
  assert.equal(ctx.getGuestFlag(), null);
  assert.deepEqual(ctx.redirects, ["index.html"]);
});

test("2. SpotlyAuth.deleteAccount blocks unauthenticated users and official staff accounts", async () => {
  const guestCtx = createDeleteAuthSandbox({ initialUser: null });
  await guestCtx.SpotlyAuth.init();
  await assert.rejects(() => guestCtx.SpotlyAuth.deleteAccount(), /تسجيل الدخول/);
  assert.equal(guestCtx.rpcCalls.length, 0);

  const adminCtx = createDeleteAuthSandbox({ username: "admin", isOfficialAdmin: true });
  await adminCtx.SpotlyAuth.init();
  await assert.rejects(() => adminCtx.SpotlyAuth.deleteAccount(), /الإدارة/);
  assert.equal(adminCtx.rpcCalls.length, 0);
});

test("3. SpotlyAuth.deleteAccount reports missing RPC (PGRST202) clearly without logging out or redirecting", async () => {
  const ctx = createDeleteAuthSandbox({
    rpcResult: {
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.delete_my_account" },
    },
  });
  await ctx.SpotlyAuth.init();
  await assert.rejects(() => ctx.SpotlyAuth.deleteAccount(), /12_delete_account\.sql/);
  assert.equal(ctx.signOutCalls.length, 0);
  assert.deepEqual(ctx.redirects, []);
});

test("4. profile.html sidebar has Account Settings with geolocation/notification toggles and Red Zone moved to bottom", () => {
  const html = readFileSync(path.join(ROOT, "profile.html"), "utf8");
  assert.match(html, /data-profile-view="settings"[\s\S]*?إعدادات حسابي/);

  const editSectionMatch = /<section id="panel-prof-edit"[\s\S]*?<\/section>/.exec(html);
  assert.ok(editSectionMatch, "Expected #panel-prof-edit section in profile.html");
  assert.equal(
    editSectionMatch[0].includes('id="prof-delete-zone"'),
    false,
    "Red Zone must be moved out of #panel-prof-edit",
  );

  const settingsSectionMatch = /<section id="panel-prof-settings"[\s\S]*?<\/section>/.exec(html);
  assert.ok(settingsSectionMatch, "Expected #panel-prof-settings section in profile.html");

  const settingsHtml = settingsSectionMatch[0];
  const geoIdx = settingsHtml.indexOf('id="prof-geo-toggle"');
  const notifIdx = settingsHtml.indexOf('id="prof-notif-toggle"');
  const dangerIdx = settingsHtml.indexOf('id="prof-delete-zone"');
  assert.ok(geoIdx !== -1 && notifIdx > geoIdx, "Expected geolocation and notification toggles in #panel-prof-settings");
  assert.ok(dangerIdx > notifIdx, "Red Zone must appear at bottom of Account Settings after toggles");
  assert.doesNotMatch(settingsHtml, /class="prof-card[^"]*prof-danger-zone/);
  assert.match(settingsHtml, /الريد زون/);
  assert.match(settingsHtml, /id="prof-delete-account-btn"[\s\S]*?حذف الحساب نهائيًا/);

  const modalMatch = /<dialog[\s\S]*?id="prof-delete-modal"[\s\S]*?<\/dialog>/.exec(html);
  assert.ok(modalMatch, "Expected #prof-delete-modal confirmation dialog in profile.html");
  const modalHtml = modalMatch[0];
  assert.match(modalHtml, /حسابك/);
  assert.match(modalHtml, /نشاطك|منشوراتك/);
  assert.match(modalHtml, /المتابعة|تتابع|الاهتمام|مهتم/);
  assert.match(modalHtml, /id="prof-delete-confirm-btn"/);
});

test("5. supabase/12_delete_account.sql safely deletes storage objects, profile cascades, and auth.users for authenticated caller", () => {
  const sql = readFileSync(path.join(ROOT, "supabase", "12_delete_account.sql"), "utf8");
  assert.match(sql, /create or replace function public\.delete_my_account\(\)/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /if v_uid is null then/i);
  assert.match(sql, /public\.admin_users/i);
  assert.match(sql, /delete from storage\.objects/i);
  assert.match(sql, /delete from public\.profiles where user_id = v_uid/i);
  assert.match(sql, /delete from auth\.users where id = v_uid/i);
  assert.match(sql, /grant execute on function public\.delete_my_account\(\) to authenticated/i);
});

test("6. js/place.js renders icon-only #detail-share-btn beside .detail-google-search-btn and builds app + copy-link share data", () => {
  const placeSrc = readFileSync(path.join(ROOT, "js", "place.js"), "utf8");
  assert.match(
    placeSrc,
    /<div class="place-detail__title-actions">[\s\S]*?class="detail-google-search-btn"[\s\S]*?<button[\s\S]*?id="detail-share-btn"[\s\S]*?<svg[\s\S]*?<\/svg>[\s\S]*?<\/button>/,
    "Share icon button must be positioned next to Google Search button",
  );

  // Ensure the icon-only button has no visible span/text node inside it
  const shareBtnMatch = /<button[^>]*?id="detail-share-btn"[^>]*>([\s\S]*?)<\/button>/.exec(placeSrc);
  assert.ok(shareBtnMatch);
  const innerWithoutSvg = shareBtnMatch[1]
    .replace(/<svg[\s\S]*?<\/svg>/, "")
    .trim();
  assert.equal(innerWithoutSvg, "", "Share button beside Google Search must be icon-only with no visible text");

  assert.match(placeSrc, /id="detail-share-copy-btn"/);
  assert.match(placeSrc, /نسخ الرابط/);
  assert.match(placeSrc, /navigator\.share/);

  const shareApi = createPlaceShareSandbox("https://spotly.example/pages/place.html?id=99&utm=noise#sec");
  const data = shareApi.buildPlaceShareData(
    {
      id: "99",
      name: "كافيه النيل",
      district: "الزمالك",
      governorateName: "القاهرة",
      source: "directory",
    },
    "https://spotly.example/pages/place.html?id=99&utm=noise#sec",
  );

  assert.equal(data.url, "https://spotly.example/pages/place.html?id=99&source=directory");
  const appIds = [...data.apps.map((a) => a.id)];
  assert.deepEqual(appIds, ["whatsapp", "telegram", "facebook", "x", "sms"]);
  assert.match(data.apps.find((a) => a.id === "whatsapp").href, /^https:\/\/wa\.me\/\?text=/);
  assert.match(data.apps.find((a) => a.id === "telegram").href, /^https:\/\/t\.me\/share\/url\?/);
});
