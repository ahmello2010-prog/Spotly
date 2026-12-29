import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function loadDashboardSandbox() {
  const code = readFileSync(path.join(ROOT, "js", "dashboard.js"), "utf8");
  const noopEl = {
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    innerHTML: "",
    addEventListener: () => {},
    querySelectorAll: () => [],
  };
  const sandbox = {
    window: {
      location: { href: "http://localhost:3000/dashboard.html" },
      SpotlySupabase: { isConfigured: () => false },
    },
    document: {
      getElementById: () => ({ ...noopEl }),
      querySelectorAll: () => [],
      addEventListener: () => {},
      dispatchEvent: () => {},
    },
    CustomEvent: class CustomEvent {},
    Date,
    Intl,
    Map,
    Set,
    console,
    setTimeout,
    clearTimeout,
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(code, sandbox);
  return sandbox.window.SpotlyDashboardHelpers;
}

function loadSupportSandbox() {
  const code = readFileSync(path.join(ROOT, "js", "dashboard-support.js"), "utf8");
  const noopEl = {
    hidden: false,
    value: "",
    textContent: "",
    innerHTML: "",
    addEventListener: () => {},
    querySelectorAll: () => [],
  };
  const sandbox = {
    window: {
      SpotlySupabase: {
        escapeHtml: (v) => String(v ?? ""),
        sanitizeUrl: (u) => String(u || ""),
      },
    },
    document: {
      hidden: false,
      getElementById: () => ({ ...noopEl }),
      addEventListener: () => {},
    },
    Date,
    Intl,
    Map,
    CSS: { escape: (s) => String(s) },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(code, sandbox);
  return sandbox.window.SpotlySupportHelpers;
}

test("1. dashboard.html provides newest-first and oldest-first selectors for both Submissions and Support", () => {
  const html = readFileSync(path.join(ROOT, "dashboard.html"), "utf8");

  const subsPanel = /<section class="dash-panel" id="panel-submissions"[\s\S]*?<\/section>/.exec(html)?.[0] || "";
  assert.match(subsPanel, /id="submissions-sort-order"/);
  assert.match(subsPanel, /<option value="desc" selected>الأحدث إلى الأقدم<\/option>/);
  assert.match(subsPanel, /<option value="asc">الأقدم إلى الأحدث<\/option>/);

  const supportPanel = /<section class="dash-panel" id="panel-support"[\s\S]*?<\/section>/.exec(html)?.[0] || "";
  assert.match(supportPanel, /id="support-sort-order"/);
  assert.match(supportPanel, /<option value="desc" selected>الأحدث إلى الأقدم<\/option>/);
  assert.match(supportPanel, /<option value="asc">الأقدم إلى الأحدث<\/option>/);
});

test("2. sortSubmissions sorts from newest to oldest (desc) and oldest to newest (asc) without mutating input", () => {
  const helpers = loadDashboardSandbox();
  const sample = [
    { id: "sub-mid", created_at: "2026-12-20T12:00:00Z" },
    { id: "sub-old", created_at: "2026-12-10T08:30:00Z" },
    { id: "sub-new", created_at: "2026-12-28T21:15:00Z" },
  ];
  const originalOrder = sample.map((s) => s.id);

  const desc = [...helpers.sortSubmissions(sample, "desc").map((s) => s.id)];
  const asc = [...helpers.sortSubmissions(sample, "asc").map((s) => s.id)];

  assert.deepEqual(desc, ["sub-new", "sub-mid", "sub-old"]);
  assert.deepEqual(asc, ["sub-old", "sub-mid", "sub-new"]);
  assert.deepEqual(sample.map((s) => s.id), originalOrder);
});

test("3. sortSupportTickets sorts by latest activity timestamp (last_message_at fallback to created_at) in both directions", () => {
  const helpers = loadSupportSandbox();
  const sample = [
    {
      id: "t-mid",
      status: "answered",
      created_at: "2026-12-15T10:00:00Z",
      last_message_at: "2026-12-22T14:00:00Z",
    },
    {
      id: "t-old",
      status: "open",
      created_at: "2026-12-05T09:00:00Z",
      last_message_at: "2026-12-05T09:00:00Z",
    },
    {
      id: "t-new",
      status: "open",
      created_at: "2026-12-01T07:00:00Z",
      // No last_message_at -> fallback to messages / updated_at / created_at
      updated_at: "2026-12-29T01:00:00Z",
    },
  ];

  const desc = [...helpers.sortSupportTickets(sample, "desc").map((t) => t.id)];
  const asc = [...helpers.sortSupportTickets(sample, "asc").map((t) => t.id)];

  assert.deepEqual(desc, ["t-new", "t-mid", "t-old"]);
  assert.deepEqual(asc, ["t-old", "t-mid", "t-new"]);
});
