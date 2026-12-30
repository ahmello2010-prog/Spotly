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
  assert.match(sql, /check \(type in \('comment', 'like', 'comment_like', 'follow', 'place_approved'\)\)/i);
  assert.match(sql, /alter table public\.user_notifications enable row level security/i);
  assert.match(sql, /grant select, delete on table public\.user_notifications to authenticated/i);
  assert.match(sql, /grant update \(is_read, read_at\) on table public\.user_notifications to authenticated/i);

  assert.match(sql, /create trigger trg_notify_post_comment/i);
  assert.match(sql, /create trigger trg_notify_post_like/i);
  assert.match(sql, /create trigger trg_notify_user_follow/i);
  assert.match(sql, /create trigger trg_notify_place_approved/i);
  assert.match(sql, /create or replace function public\.mark_my_notifications_read/i);
  assert.match(sql, /add column if not exists push_sent_at timestamptz/i);
  assert.match(sql, /idx_user_notifications_pending_push/i);
  assert.match(sql, /link_push_subscription_user/i);
  assert.ok(sql.includes(" اهتم بصفحتك"), "Expected follow notification to use Spotly مهتمين / اهتم بصفحتك wording");
  assert.equal(sql.includes("انضم لشلتك"), false, "Should not use old شلتك wording");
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
  assert.ok(js.includes("يهتم بصفحتك"), "Expected empty bell copy to use يهتم بصفحتك wording");
});

test("4. send-push Edge Function and client action triggers bridge user_notifications to Web Push", () => {
  const edgeSrc = readFileSync(path.join(ROOT, "supabase", "functions", "send-push", "index.ts"), "utf8");
  assert.match(edgeSrc, /dispatchPendingUserNotifications/);
  assert.match(edgeSrc, /action === "dispatch_actor_notifications"/);
  assert.match(edgeSrc, /action === "dispatch_notification" \|\| isWebhookInsert/);
  assert.match(edgeSrc, /\.from\("user_notifications"\)/);

  const supaSrc = readFileSync(path.join(ROOT, "js", "supabase-client.js"), "utf8");
  assert.match(supaSrc, /async function dispatchInteractionPush\(/);
  assert.match(supaSrc, /dispatch_actor_notifications/);
  assert.match(supaSrc, /adminApproveSubmission[\s\S]*?dispatchInteractionPush/);

  for (const rel of [
    "js/profile.js",
    "js/community-actions.js",
    "js/post.js",
    "js/dashboard-moderation.js",
  ]) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    assert.match(src, /dispatchInteractionPush/, `Expected ${rel} to trigger Web Push dispatch for interaction notifications`);
  }

  const pushClient = readFileSync(path.join(ROOT, "js", "push-client.js"), "utf8");
  assert.match(pushClient, /onAuthStateChange[\s\S]*?linkUserSubscription/);
});

test("5. comment_likes SQL, compact heart buttons, and comment_like notifications work across UI & push", () => {
  const sql14 = readFileSync(path.join(ROOT, "supabase", "14_comment_likes.sql"), "utf8");
  assert.match(sql14, /create table if not exists public\.comment_likes/i);
  assert.match(sql14, /alter table public\.comment_likes enable row level security/i);
  assert.match(sql14, /'comment_like'/);
  assert.match(sql14, /create trigger trg_notify_comment_like/i);
  assert.match(sql14, /'&comment=' \|\| new\.comment_id::text/i);

  const commCss = readFileSync(path.join(ROOT, "css", "community.css"), "utf8");
  assert.match(commCss, /\.comment-like-btn\s*\{/);
  assert.match(commCss, /\.comment-like-btn\.is-liked\s*\{/);
  assert.match(commCss, /\.comment-item--target\s*\{/);

  const commActions = readFileSync(path.join(ROOT, "js", "community-actions.js"), "utf8");
  assert.match(commActions, /from\("comment_likes"\)/);
  assert.match(commActions, /data-social-comment-like/);
  assert.match(commActions, /toggleCommentLike[\s\S]*?dispatchInteractionPush/);

  const postJs = readFileSync(path.join(ROOT, "js", "post.js"), "utf8");
  assert.match(postJs, /from\("comment_likes"\)/);
  assert.match(postJs, /data-like-comment/);
  assert.match(postJs, /urlParams\.get\("comment"\)/);

  const profileJs = readFileSync(path.join(ROOT, "js", "profile.js"), "utf8");
  assert.match(profileJs, /"comment_like"/);

  const profileCss = readFileSync(path.join(ROOT, "css", "profile.css"), "utf8");
  assert.match(profileCss, /\.prof-notif-item__type-badge--comment_like/);

  const edgeSrc = readFileSync(path.join(ROOT, "supabase", "functions", "send-push", "index.ts"), "utf8");
  assert.match(edgeSrc, /case "comment_like":/);
});

test("6. place_rejected SQL trigger, profile notifications UI, and push dispatch include admin rejection reason", () => {
  const sql17 = readFileSync(path.join(ROOT, "supabase", "17_place_rejection_notifications.sql"), "utf8");
  assert.match(sql17, /'place_rejected'/);
  assert.match(sql17, /create or replace function public\._notify_on_place_rejected\(\)/i);
  assert.match(sql17, /create trigger trg_notify_place_rejected/i);
  assert.match(sql17, /new\.rejection_reason/);
  assert.match(sql17, /'سبب الرفض: ' \|\| v_reason/);

  const supaSrc = readFileSync(path.join(ROOT, "js", "supabase-client.js"), "utf8");
  assert.match(supaSrc, /adminRejectSubmission[\s\S]*?dispatchInteractionPush/);

  const profileJs = readFileSync(path.join(ROOT, "js", "profile.js"), "utf8");
  assert.match(profileJs, /"place_rejected"/);
  assert.match(profileJs, /track\\\.html/);
  assert.match(profileJs, /prof-notif-item__body--full/);

  const profileCss = readFileSync(path.join(ROOT, "css", "profile.css"), "utf8");
  assert.match(profileCss, /\.prof-notif-item__type-badge--place_rejected/);
  assert.match(profileCss, /\.prof-notif-item__avatar--rejected/);
  assert.match(profileCss, /\.prof-notif-item__body--full/);

  const edgeSrc = readFileSync(path.join(ROOT, "supabase", "functions", "send-push", "index.ts"), "utf8");
  assert.match(edgeSrc, /case "place_rejected":/);
  assert.match(edgeSrc, /place_approved,place_rejected,comment,badge_earned/);
});
