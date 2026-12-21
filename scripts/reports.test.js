import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function createReportsSandbox() {
  const store = new Map();
  const ctx = {
    window: {},
    Date,
    Intl,
    Math,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  vm.runInNewContext(readFileSync(path.join(ROOT, "js", "reports.js"), "utf8"), ctx);
  return { api: ctx.window.WTPReports, store };
}

test("1. Exact four Arabic reasons are enforced and reports persist placeId, reason, and ISO date in localStorage", () => {
  const { api, store } = createReportsSandbox();
  assert.deepEqual([...api.REASONS], [
    "المكان مش موجود",
    "العنوان غلط",
    "المكان قفل",
    "بيانات غلط",
  ]);
  assert.equal(api.addReport("node/1", "سبب غير صالح", "مكان"), null);

  const r1 = api.addReport("node/101", "المكان مش موجود", "كافيه تجريبي");
  assert.ok(r1);
  assert.equal(r1.count, 1);
  assert.equal(r1.hiddenNow, false);
  assert.equal(api.isHiddenByReports("node/101"), false);

  const saved = JSON.parse(store.get(api.STORAGE_KEY));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].placeId, "node/101");
  assert.equal(saved[0].reason, "المكان مش موجود");
  assert.ok(Number.isFinite(Date.parse(saved[0].date)));
});

test("2. Places with >= 2 reports are hidden until cleared, without affecting other reported places", () => {
  const { api } = createReportsSandbox();
  api.addReport("node/201", "العنوان غلط", "مطعم أ");
  api.addReport("node/201", "المكان قفل", "مطعم أ");
  api.addReport("node/202", "بيانات غلط", "مطعم ب");

  assert.equal(api.isHiddenByReports("node/201"), true);
  assert.equal(api.isHiddenByReports("node/202"), false);
  assert.deepEqual([...api.getHiddenPlaceIds()], ["node/201"]);

  const grouped = api.getGroupedReports();
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].placeId, "node/201");
  assert.equal(grouped[0].count, 2);
  assert.equal(grouped[0].hidden, true);
  assert.equal(grouped[1].placeId, "node/202");
  assert.equal(grouped[1].count, 1);
  assert.equal(grouped[1].hidden, false);

  const removed = api.clearReportsForPlace("node/201");
  assert.equal(removed, 2);
  assert.equal(api.isHiddenByReports("node/201"), false);
  assert.equal(api.getReportCount("node/202"), 1);
});

test("3. reports.html is hidden from public nav, marked noindex, served by server.js, and copied to dist/", () => {
  const reportsHtml = readFileSync(path.join(ROOT, "reports.html"), "utf8");
  assert.match(reportsHtml, /noindex,\s*nofollow/i);
  assert.match(reportsHtml, /js\/reports\.js/);
  assert.match(reportsHtml, /js\/reports-page\.js/);
  assert.ok(existsSync(path.join(ROOT, "dist", "reports.html")), "dist/reports.html should exist after build");

  for (const pub of ["index.html", "outing.html", "add.html", path.join("pages", "place.html")]) {
    const html = readFileSync(path.join(ROOT, pub), "utf8");
    assert.equal(/href=["'][^"']*reports\.html/.test(html), false, `${pub} must not link to hidden reports.html`);
  }

  const serverSrc = readFileSync(path.join(ROOT, "server.js"), "utf8");
  assert.match(serverSrc, /\/reports\.html/);
});

test("4. outing.js & place.js wire hiding from search/map, report button inside details card only, and remove hide button", () => {
  const outingSrc = readFileSync(path.join(ROOT, "js", "outing.js"), "utf8");
  assert.match(outingSrc, /reportsApi\?\.isHiddenByReports\?\.\(place\.id\)/);
  assert.match(outingSrc, /filtered\.filter\(\(p\) => !reportsApi\.isHiddenByReports\(p\.id\)\)/);
  assert.equal(/data-report-id/.test(outingSrc), false, "outing.js cards should not render the report button");
  assert.equal(/openReportDialog/.test(outingSrc), false, "outing.js cards should not open the report dialog directly");

  const placeSrc = readFileSync(path.join(ROOT, "js", "place.js"), "utf8");
  assert.match(placeSrc, /هذا المكان مخفي مؤقتًا من نتائج البحث والخريطة/);
  assert.match(placeSrc, /الإبلاغ عن مشكلة/);
  assert.match(placeSrc, /openReportDialog/);
  assert.equal(/detail-hide-btn/.test(placeSrc), false, "place.js should not render the removed hide place button");
});
