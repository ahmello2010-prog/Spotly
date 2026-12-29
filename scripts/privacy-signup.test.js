import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const FOOTER_PRIVACY_PAGES = [
  "index.html",
  "about.html",
  "privacy.html",
];

const OTHER_HTML_PAGES = [
  "main.html",
  "community.html",
  "outing.html",
  "track.html",
  "reports.html",
  "add.html",
  "challenges.html",
  "post.html",
  "profile.html",
  "search.html",
  "dashboard.html",
  "pages/place.html",
];

test("privacy.html exists with RTL, 9 sections, real services, and contact email", () => {
  const html = fs.readFileSync(path.join(rootDir, "privacy.html"), "utf8");
  assert.match(html, /<html[^>]+lang="ar"[^>]+dir="rtl"/i);
  for (let i = 1; i <= 9; i += 1) {
    assert.match(html, new RegExp(`id="sec-${i}"`), `Missing section sec-${i}`);
  }
  assert.match(html, /البيانات اللي بنجمعها/);
  assert.match(html, /بنستخدمها في إيه/);
  assert.match(html, /مين بيشوفها/);
  assert.match(html, /المحتوى اللي تنشره/);
  assert.match(html, /مدة الاحتفاظ/);
  assert.match(html, /حقوق المستخدم/);
  assert.match(html, /الأطفال/);
  assert.match(html, /التغييرات/);
  assert.match(html, /التواصل/);
  assert.match(html, /Supabase/);
  assert.match(html, /OpenStreetMap/);
  assert.match(html, /Overpass API/);
  assert.match(html, /Leaflet\.js/);
  assert.match(html, /admin@spotly\.app/);
});

test("only index.html and about.html footers (plus privacy.html) have سياسة الخصوصية link", () => {
  for (const relPath of FOOTER_PRIVACY_PAGES) {
    const fullPath = path.join(rootDir, relPath);
    const html = fs.readFileSync(fullPath, "utf8");
    const footerMatch = html.match(/<footer\b[\s\S]*?<\/footer>/i);
    assert.ok(footerMatch, `${relPath} must have a <footer>`);
    assert.match(
      footerMatch[0],
      /<a[^>]+href="privacy\.html"[^>]*>سياسة الخصوصية<\/a>/,
      `${relPath} footer must link to privacy.html`,
    );
  }

  for (const relPath of OTHER_HTML_PAGES) {
    const fullPath = path.join(rootDir, relPath);
    const html = fs.readFileSync(fullPath, "utf8");
    assert.equal(
      /privacy\.html|spotly-min-footer|site-footer__privacy/i.test(html),
      false,
      `${relPath} must not have extra privacy footer links or spotly-min-footer`,
    );
  }
});

test("index.html and js/auth.js contain accessible mandatory privacy checkbox", () => {
  const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
  assert.match(indexHtml, /<input[^>]+type="checkbox"[^>]+id="welcome-privacy-consent"/);
  assert.match(indexHtml, /<label[^>]+for="welcome-privacy-consent"[^>]*>[\s\S]*أوافق إني قرأت[\s\S]*<a[^>]+href="privacy\.html"[^>]+target="_blank"[^>]*>سياسة الخصوصية<\/a>/);
  assert.match(indexHtml, /id="welcome-privacy-error"/);

  const welcomeJs = fs.readFileSync(path.join(rootDir, "js/welcome.js"), "utf8");
  assert.match(welcomeJs, /لازم توافق على سياسة الخصوصية الأول/);

  const authJs = fs.readFileSync(path.join(rootDir, "js/auth.js"), "utf8");
  assert.match(authJs, /id="spotly-modal-privacy-consent"/);
  assert.match(authJs, /for="spotly-modal-privacy-consent"/);
  assert.match(authJs, /target="_blank"/);
  assert.match(authJs, /لازم توافق على سياسة الخصوصية الأول/);
  assert.match(authJs, /privacy_accepted_at/);
});

test("supabase/11_privacy_consent.sql adds privacy_accepted_at and updates handle_new_user", () => {
  const sql = fs.readFileSync(path.join(rootDir, "supabase/11_privacy_consent.sql"), "utf8");
  assert.match(sql, /add column if not exists privacy_accepted_at timestamptz/i);
  assert.match(sql, /create or replace function public\.handle_new_user\(\)/i);
  assert.match(sql, /privacy_accepted_at/i);
});

test("server.js, build.js, and sw.js include privacy.html", () => {
  const serverJs = fs.readFileSync(path.join(rootDir, "server.js"), "utf8");
  assert.match(serverJs, /\/privacy\.html/);

  const buildJs = fs.readFileSync(path.join(rootDir, "scripts/build.js"), "utf8");
  assert.match(buildJs, /"privacy\.html"/);

  const swJs = fs.readFileSync(path.join(rootDir, "sw.js"), "utf8");
  assert.match(swJs, /privacy\\\.html/);
});

test("SpotlyAuth.signUpWithEmail blocks missing consent and persists privacy_accepted_at when accepted", async () => {
  const authCode = fs.readFileSync(path.join(rootDir, "js/auth.js"), "utf8");
  const signUpCalls = [];
  const profileUpdates = [];

  const mockClient = {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      getSession: async () => ({ data: { session: null }, error: null }),
      signUp: async (payload) => {
        signUpCalls.push(payload);
        return {
          data: {
            user: {
              id: "user-123",
              email: payload.email,
              user_metadata: payload.options?.data || {},
            },
            session: {
              access_token: "tok",
              user: {
                id: "user-123",
                email: payload.email,
                user_metadata: payload.options?.data || {},
              },
            },
          },
          error: null,
        };
      },
    },
    from: (table) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "profiles" ? { user_id: "user-123", display_name: "أحمد", username: "ahmed_123" } : null,
            error: null,
          }),
        }),
      }),
      update: (patch) => {
        profileUpdates.push({ table, patch });
        return {
          eq: () => ({
            is: async () => ({ data: null, error: null }),
          }),
        };
      },
    }),
  };

  const sandbox = {
    window: {
      location: { href: "http://127.0.0.1:3000/index.html", origin: "http://127.0.0.1:3000", pathname: "/index.html", search: "", hash: "" },
      SpotlySupabase: {
        getClient: () => mockClient,
        escapeHtml: (v) => String(v ?? ""),
      },
    },
    document: {
      readyState: "complete",
      querySelectorAll: () => [],
      getElementById: () => null,
      addEventListener: () => {},
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    URL,
    console,
    setTimeout,
  };
  sandbox.window.window = sandbox.window;

  vm.runInNewContext(authCode, sandbox);
  const SpotlyAuth = sandbox.window.SpotlyAuth;
  await SpotlyAuth.init();

  // Without consent -> must fail with exact error and NOT invoke Supabase signUp
  await assert.rejects(
    () => SpotlyAuth.signUpWithEmail({
      email: "user@example.com",
      password: "password123",
      displayName: "أحمد",
      privacyAccepted: false,
    }),
    /لازم توافق على سياسة الخصوصية الأول/,
  );
  assert.equal(signUpCalls.length, 0);

  // With consent -> must succeed, attach privacy_accepted_at in metadata & persist to profiles
  const acceptedAt = "2026-12-29T08:00:00.000Z";
  const res = await SpotlyAuth.signUpWithEmail({
    email: "user@example.com",
    password: "password123",
    displayName: "أحمد",
    privacyAccepted: true,
    privacyAcceptedAt: acceptedAt,
  });

  assert.equal(signUpCalls.length, 1);
  assert.equal(signUpCalls[0].options.data.privacy_accepted_at, acceptedAt);
  assert.ok(res?.session?.user);
  assert.equal(profileUpdates.length, 1);
  assert.equal(profileUpdates[0].table, "profiles");
  assert.equal(profileUpdates[0].patch.privacy_accepted_at, acceptedAt);
});
