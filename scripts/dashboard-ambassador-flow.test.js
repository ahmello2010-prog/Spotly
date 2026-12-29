import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

test("1. js/auth.js supports onSuccess / continueAfterAuth callback on modal close when authenticated", () => {
  const authJs = readFileSync(path.join(ROOT, "js", "auth.js"), "utf8");
  assert.match(authJs, /let pendingOnSuccess = null/);
  assert.match(authJs, /modalEl\.addEventListener\("close"/);
  assert.match(authJs, /promptOptions\?\.continueAfterAuth/);
  assert.match(authJs, /modalOptions\.onSuccess = actionFn/);
});

test("2. js/add.js and js/track.js open SpotlyAuth modal on submit/lookup when unauthenticated and continue after auth", () => {
  const addJs = readFileSync(path.join(ROOT, "js", "add.js"), "utf8");
  assert.match(addJs, /const executeSubmission = async \(\) =>/);
  assert.match(addJs, /auth\.requireAuth\(executeSubmission,/);
  assert.match(addJs, /continueAfterAuth:\s*true/);

  const trackJs = readFileSync(path.join(ROOT, "js", "track.js"), "utf8");
  assert.match(trackJs, /async function runLookup\(clean\)/);
  assert.match(trackJs, /auth\.requireAuth\(\(\) => runLookup\(clean\),/);
  assert.match(trackJs, /continueAfterAuth:\s*true/);
});

test("3. supabase/16_dashboard_submission_ambassador.sql enriches submissions with submitter counts and sends automated support message at 20+", () => {
  const sql = readFileSync(path.join(ROOT, "supabase", "16_dashboard_submission_ambassador.sql"), "utf8");
  assert.match(sql, /add column if not exists ambassador_support_sent_at timestamptz/i);
  assert.match(sql, /function public\.admin_list_place_submissions\(\)/i);
  assert.match(sql, /submitter_username/);
  assert.match(sql, /submitter_avatar_url/);
  assert.match(sql, /submitter_approved_count/);
  assert.match(sql, /ambassador_message_sent/);

  assert.match(sql, /function public\.admin_send_ambassador_support_message\(p_user_id uuid\)/i);
  assert.match(sql, /if v_approved_count < 20 then/i);
  assert.match(sql, /insert into public\.support_tickets/i);
  assert.match(sql, /insert into public\.support_messages/i);
  assert.match(
    sql,
    /مبروك بقيت سفير سبوتلي \.\. استنى خلال 24 ساعة و يتفعل ليك Spotly بريميوم/,
  );
});

test("4. Dashboard client & UI render submitter avatar, @username, 0/20 counter, disabled-until-20 button, and support auto-send", () => {
  const clientJs = readFileSync(path.join(ROOT, "js", "supabase-client.js"), "utf8");
  assert.match(clientJs, /client\.rpc\("admin_list_place_submissions"\)/);
  assert.match(clientJs, /client\.rpc\("admin_send_ambassador_support_message"/);
  assert.match(clientJs, /\badminSendAmbassadorSupportMessage,/);

  const dashJs = readFileSync(path.join(ROOT, "js", "dashboard.js"), "utf8");
  assert.match(dashJs, /dash-submitter-bar/);
  assert.match(dashJs, /dash-submitter-counter/);
  assert.match(dashJs, /الأماكن المقبولة:\s*<strong>\$\{approvedCount\}<\/strong>\s*\/\s*20/);
  assert.match(dashJs, /approvedCount >= 20/);
  assert.match(dashJs, /data-send-ambassador-msg=/);
  assert.match(dashJs, /\$\{canSendAmbassador \? "" : "disabled"\}/);
  assert.match(dashJs, /supa\.adminSendAmbassadorSupportMessage\(userId\)/);

  const dashCss = readFileSync(path.join(ROOT, "css", "dashboard.css"), "utf8");
  assert.match(dashCss, /\.dash-submitter-bar\b/);
  assert.match(dashCss, /\.dash-submitter-counter\.is-ready\b/);
  assert.match(dashCss, /\.dash-ambassador-btn\b/);
});
