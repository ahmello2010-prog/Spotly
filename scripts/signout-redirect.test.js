import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createAuthSandbox({ pathname = "/profile.html", initialUser = null, signOutBehavior = "ok" } = {}) {
  const authCode = readFileSync(path.join(ROOT, "js", "auth.js"), "utf8");
  const redirects = [];
  const signOutCalls = [];
  let guestFlag = "1";
  let authListener = null;

  const sessionObj = initialUser ? { user: initialUser } : null;

  const mockClient = {
    auth: {
      onAuthStateChange: (cb) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      getSession: async () => ({ data: { session: sessionObj }, error: null }),
      signOut: async (opts) => {
        signOutCalls.push(opts || null);
        if (signOutBehavior === "fail-global" && !opts?.scope) {
          throw new Error("network error");
        }
        if (authListener) {
          await authListener("SIGNED_OUT", null);
        }
        return { error: null };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  };

  const sandbox = {
    window: {
      location: {
        href: `http://127.0.0.1:3000${pathname}`,
        origin: "http://127.0.0.1:3000",
        pathname,
        search: "",
        hash: "",
        replace: (url) => redirects.push(url),
      },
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
    getGuestFlag: () => guestFlag,
    triggerAuthEvent: async (event, session = null) => {
      if (authListener) await authListener(event, session);
    },
  };
}

test("1. SpotlyAuth.signOut redirects immediately to index.html from root pages and clears guest flag", async () => {
  const ctx = createAuthSandbox({
    pathname: "/profile.html",
    initialUser: { id: "user-1", email: "user@example.com" },
  });
  await ctx.SpotlyAuth.init();
  await ctx.SpotlyAuth.signOut();

  assert.equal(ctx.signOutCalls.length, 1);
  assert.equal(ctx.getGuestFlag(), null);
  assert.deepEqual(ctx.redirects, ["index.html"]);
});

test("2. SpotlyAuth.signOut falls back to local signOut and still navigates to index.html on network error", async () => {
  const ctx = createAuthSandbox({
    pathname: "/main.html",
    initialUser: { id: "user-1", email: "user@example.com" },
    signOutBehavior: "fail-global",
  });
  await ctx.SpotlyAuth.init();
  await ctx.SpotlyAuth.signOut();

  assert.equal(ctx.signOutCalls.length, 2);
  assert.equal(ctx.signOutCalls[1]?.scope, "local");
  assert.deepEqual(ctx.redirects, ["index.html"]);
});

test("3. SpotlyAuth.signOut from nested /pages/* resolves ../index.html", async () => {
  const ctx = createAuthSandbox({
    pathname: "/pages/place.html",
    initialUser: { id: "user-1", email: "user@example.com" },
  });
  await ctx.SpotlyAuth.init();
  await ctx.SpotlyAuth.signOut();

  assert.deepEqual(ctx.redirects, ["../index.html"]);
});

test("4. SpotlyAuth.signOut while already on index.html or / does not trigger a redirect loop", async () => {
  const onIndex = createAuthSandbox({
    pathname: "/index.html",
    initialUser: { id: "user-1", email: "user@example.com" },
  });
  await onIndex.SpotlyAuth.init();
  await onIndex.SpotlyAuth.signOut();
  assert.deepEqual(onIndex.redirects, []);
  assert.equal(onIndex.SpotlyAuth.isGuest(), true);

  const onRoot = createAuthSandbox({
    pathname: "/",
    initialUser: { id: "user-1", email: "user@example.com" },
  });
  await onRoot.SpotlyAuth.init();
  await onRoot.SpotlyAuth.signOut();
  assert.deepEqual(onRoot.redirects, []);
});

test("5. Cross-tab SIGNED_OUT redirects authenticated users to index.html without redirecting guests", async () => {
  const authed = createAuthSandbox({
    pathname: "/outing.html",
    initialUser: { id: "user-1", email: "user@example.com" },
  });
  await authed.SpotlyAuth.init();
  await authed.triggerAuthEvent("SIGNED_OUT", null);
  assert.deepEqual(authed.redirects, ["index.html"]);

  const guest = createAuthSandbox({
    pathname: "/outing.html",
    initialUser: null,
  });
  await guest.SpotlyAuth.init();
  await guest.triggerAuthEvent("SIGNED_OUT", null);
  assert.deepEqual(guest.redirects, []);
});

test("6. Admin dashboard #logout-btn navigates to index.html on click", () => {
  const dashSrc = readFileSync(path.join(ROOT, "js", "dashboard.js"), "utf8");
  assert.match(dashSrc, /byId\("logout-btn"\)\?\.addEventListener\("click"[\s\S]*window\.location\.replace\("index\.html"\)/);
});
