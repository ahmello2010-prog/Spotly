import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

test("1. dashboard.html and track.html exist, are built into dist/, and have no public dashboard links", () => {
  assert.ok(existsSync(path.join(ROOT, "dashboard.html")));
  assert.ok(existsSync(path.join(ROOT, "track.html")));
  assert.ok(existsSync(path.join(ROOT, "dist", "dashboard.html")));
  assert.ok(existsSync(path.join(ROOT, "dist", "track.html")));

  const dashboardHtml = readFileSync(path.join(ROOT, "dashboard.html"), "utf8");
  assert.match(dashboardHtml, /noindex,\s*nofollow/i);
  assert.match(dashboardHtml, /مراجعة البلاغات/);
  assert.match(dashboardHtml, /طلبات إضافة الأماكن/);
  assert.match(dashboardHtml, /سلة المهملات/);

  for (const pub of ["index.html", "outing.html", "add.html", "track.html", path.join("pages", "place.html")]) {
    const html = readFileSync(path.join(ROOT, pub), "utf8");
    assert.equal(/href=["'][^"']*dashboard\.html/.test(html), false, `${pub} should not link to dashboard.html`);
  }

  const serverSrc = readFileSync(path.join(ROOT, "server.js"), "utf8");
  assert.match(serverSrc, /\/dashboard\.html/);
  assert.match(serverSrc, /\/track\.html/);
});

test("2. supabase/schema.sql enables RLS on all tables, protects admin RPCs, and configures storage bucket", () => {
  const sql = readFileSync(path.join(ROOT, "supabase", "schema.sql"), "utf8");
  for (const tbl of ["admin_users", "places", "place_reports", "trashed_places", "place_submissions", "request_rate_limits"]) {
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security`, "i"));
  }
  for (const rpc of [
    "is_admin",
    "get_public_hidden_place_ids",
    "submit_place_report",
    "submit_place_request",
    "track_place_request",
    "admin_get_dashboard_stats",
    "admin_dismiss_reports_for_place",
    "admin_trash_place",
    "admin_restore_place",
    "admin_permanent_delete_place",
    "admin_empty_trash",
    "admin_approve_submission",
    "admin_reject_submission",
  ]) {
    assert.match(sql, new RegExp(`function public\\.${rpc}\\b`, "i"));
  }
  assert.match(sql, /place-submissions/);
  assert.match(sql, /gen_random_bytes/);
  assert.match(sql, /status = 'archived'/);
  assert.match(sql, /on conflict \(source_submission_id\) do nothing/i);
});

test("3. Frontend JS contains no service_role secret keys and exposes the 3-report warning text", () => {
  const jsFiles = readdirSync(path.join(ROOT, "js")).filter((f) => f.endsWith(".js"));
  for (const file of jsFiles) {
    const src = readFileSync(path.join(ROOT, "js", file), "utf8");
    assert.equal(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(src), false, `No JWT key allowed in js/${file}`);
    assert.equal(/sb_secret_[A-Za-z0-9_-]+/.test(src), false, `No secret key allowed in js/${file}`);
  }

  const dashJs = readFileSync(path.join(ROOT, "js", "dashboard.js"), "utf8");
  assert.match(dashJs, /هذا المكان عليه 3 بلاغات أو أكثر ويجب مراجعته للحذف/);
});
