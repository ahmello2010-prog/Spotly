import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

test("1. supabase/13_in_app_notifications.sql defines table, RLS, 4 event triggers, and mark_my_notifications_read", () => {
  const sql = readFileSync(path.join(ROOT, "supabase", "13_in_app_notifications.sql"), "utf8");

  assert.match(sql, /alter table public\.place_submissions[\s\S]*add column if not exists submitted_by uuid/i);
  assert.match(sql, /create table if not exists public\.user_notifications/i);
  assert.match(sql, /check \(type in \('comment', 'like', 'follow', 'place_approved'\)\)/i);
  assert.match(sql, /alter table public\.user_notifications enable row level security/i);
  assert.match(sql, /grant select, delete on table public\.user_notifications to authenticated/i);
  assert.match(sql, /grant update \(is_read, read_at\) on table public\.user_notifications to authenticated/i);

  assert.match(sql, /create trigger trg_notify_post_comment/i);
  assert.match(sql, /create trigger trg_notify_post_like/i);
  assert.match(sql, /create trigger trg_notify_user_follow/i);
  assert.match(sql, /create trigger trg_notify_place_approved/i);
  assert.match(sql, /create or replace function public\.mark_my_notifications_read/i);
});

test("2. profile.html places the in-app notifications bell in the default profile view beside the avatar", () => {
  const html = readFileSync(path.join(ROOT, "profile.html"), "utf8");
  const postsPanelMatch = /<section id="panel-prof-posts"[\s\S]*?<\/section>/.exec(html);
  assert.ok(postsPanelMatch, "Expected #panel-prof-posts section in profile.html");

  const panelHtml = postsPanelMatch[0];
  assert.match(panelHtml, /class="prof-identity-hero-row"/);
  assert.match(panelHtml, /id="prof-avatar-box"/);
  assert.match(panelHtml, /id="prof-notif-bell-wrap"/);
  assert.match(panelHtml, /id="prof-notif-bell-btn"/);
  assert.match(panelHtml, /id="prof-notif-badge"/);
  assert.match(panelHtml, /id="prof-notif-panel"/);
  assert.match(panelHtml, /id="prof-notif-list"/);
  assert.match(panelHtml, /id="prof-notif-mark-all-btn"/);

  const avatarIdx = panelHtml.indexOf('id="prof-avatar-box"');
  const bellIdx = panelHtml.indexOf('id="prof-notif-bell-wrap"');
  assert.ok(avatarIdx !== -1 && bellIdx > avatarIdx, "Expected bell slot alongside profile avatar in RTL hero row");
});

test("3. css/profile.css and js/profile.js wire bell layout, link sanitization, and read/realtime handling", () => {
  const css = readFileSync(path.join(ROOT, "css", "profile.css"), "utf8");
  assert.match(css, /\.prof-identity-hero-row\s*\{/);
  assert.match(css, /\.prof-notif-slot\s*\{/);
  assert.match(css, /\.prof-notif-bell-btn\s*\{/);
  assert.match(css, /\.prof-notif-panel\s*\{/);

  const js = readFileSync(path.join(ROOT, "js", "profile.js"), "utf8");
  assert.match(js, /from\("user_notifications"\)/);
  assert.match(js, /mark_my_notifications_read/);
  assert.match(js, /sanitizeNotificationLink/);
  assert.match(js, /"place_approved"/);
  assert.match(js, /if \(isViewingOther\)[\s\S]*?els\.notifBellWrap\.hidden = true/);
});
