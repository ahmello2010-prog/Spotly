import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

test("1. First-time signup triggers official follow banner ONLY once until X is clicked", async () => {
  const authCode = readFileSync(path.join(ROOT, "js/auth.js"), "utf8");
  const local = createStorageMock();
  const session = createStorageMock();

  const mockClient = {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getSession: async () => ({ data: { session: null }, error: null }),
      signUp: async (payload) => ({
        data: {
          user: {
            id: "new-user-99",
            email: payload.email,
            created_at: new Date().toISOString(),
            last_sign_in_at: new Date().toISOString(),
            user_metadata: payload.options?.data || {},
          },
          session: {
            access_token: "tok",
            user: {
              id: "new-user-99",
              email: payload.email,
              created_at: new Date().toISOString(),
              last_sign_in_at: new Date().toISOString(),
              user_metadata: payload.options?.data || {},
            },
          },
        },
        error: null,
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { user_id: "new-user-99", display_name: "سارة", username: "sara_99" }, error: null }),
        }),
      }),
      update: () => ({ eq: () => ({ is: async () => ({ data: null, error: null }) }) }),
    }),
  };

  const sandbox = {
    window: {
      location: { href: "http://127.0.0.1:3000/main.html", origin: "http://127.0.0.1:3000", pathname: "/main.html", search: "", hash: "" },
      SpotlySupabase: {
        getClient: () => mockClient,
        escapeHtml: (v) => String(v ?? ""),
        isOfficialAdminUsername: (u) => /^spotlyadmin\d+$/i.test(String(u || "")),
      },
    },
    document: { readyState: "complete", querySelectorAll: () => [], getElementById: () => null, addEventListener: () => {} },
    localStorage: local,
    sessionStorage: session,
    URL,
    console,
    setTimeout,
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(authCode, sandbox);

  const auth = sandbox.window.SpotlyAuth;
  await auth.init();

  // Existing older user logging in should NOT see banner
  const olderUser = {
    id: "old-user-1",
    email: "old@example.com",
    created_at: "2025-01-01T00:00:00.000Z",
    last_sign_in_at: new Date().toISOString(),
  };
  assert.equal(auth.shouldShowOfficialFollowBanner(olderUser), false);

  // New signup should see banner
  const res = await auth.signUpWithEmail({
    email: "newbie@example.com",
    password: "password123",
    displayName: "سارة",
    privacyAccepted: true,
  });
  assert.equal(auth.shouldShowOfficialFollowBanner(res.user), true);

  // Once dismissed via X, banner stays hidden for this user
  auth.dismissOfficialFollowBanner(res.user.id);
  assert.equal(auth.shouldShowOfficialFollowBanner(res.user), false);
});

test("2. main.html loads banner CSS/JS and banner links to official Spotly profile with shake-left-fly-right CSS", () => {
  const mainHtml = readFileSync(path.join(ROOT, "main.html"), "utf8");
  assert.match(mainHtml, /href="css\/official-follow-banner\.css"/);
  assert.match(mainHtml, /src="js\/official-follow-banner\.js"/);

  const bannerJs = readFileSync(path.join(ROOT, "js/official-follow-banner.js"), "utf8");
  assert.match(bannerJs, /profile\.html\?u=spotlyadmin1/);
  assert.match(bannerJs, /اهتم بصفحة Spotly الرسمية/);
  assert.match(bannerJs, /is-dismissing/);

  const bannerCss = readFileSync(path.join(ROOT, "css/official-follow-banner.css"), "utf8");
  assert.match(bannerCss, /#14224a/i);
  assert.match(bannerCss, /spOfficialDropIn/);
  assert.match(bannerCss, /spOfficialShakeFlyRight/);
  assert.match(bannerCss, /translateX\(-22px\)/);
  assert.match(bannerCss, /translateX\(120vw\)/);
});
