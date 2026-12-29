import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

test("1. supabase/15_place_submission_badges.sql defines شريك Spotly (1) and سفير Spotly (20) tied to approved place_submissions", () => {
  const sql = readFileSync(path.join(ROOT, "supabase", "15_place_submission_badges.sql"), "utf8");

  assert.match(sql, /add column if not exists required_approved_places integer not null default 0/i);
  assert.match(sql, /'spotly_partner'/);
  assert.match(sql, /'شريك Spotly'/);
  assert.match(sql, /مبروك بقى ليك بصمة معانا \.\. اول مكان من اقتراحك بقى متاح للناس/);

  assert.match(sql, /'spotly_ambassador'/);
  assert.match(sql, /'سفير Spotly'/);
  assert.match(sql, /مبروك بقيت سفير رسمي للمنصة و ليك اشتراك سبوتلي بريميوم اول شهرين مجانا كمكافأة/);

  assert.match(sql, /from public\.place_submissions[\s\S]*where submitted_by = p_user_id[\s\S]*status = 'approved'/i);
  assert.match(sql, /v_approved_places >= coalesce\(required_approved_places, 0\)/i);
  assert.match(sql, /create trigger trg_award_place_submission_badges[\s\S]*on public\.place_submissions/i);
  assert.match(sql, /'badge_earned'/);
  assert.match(sql, /approved_places_count/i);
  assert.match(sql, /has_ambassador_reward/i);
});

test("2. js/passport.js renders both badges with progress and Premium-not-ready notice", () => {
  const js = readFileSync(path.join(ROOT, "js", "passport.js"), "utf8");

  assert.match(js, /id:\s*"spotly_partner"/);
  assert.match(js, /name_ar:\s*"شريك Spotly"/);
  assert.match(js, /مبروك بقى ليك بصمة معانا \.\. اول مكان من اقتراحك بقى متاح للناس/);

  assert.match(js, /id:\s*"spotly_ambassador"/);
  assert.match(js, /name_ar:\s*"سفير Spotly"/);
  assert.match(js, /مبروك بقيت سفير رسمي للمنصة و ليك اشتراك سبوتلي بريميوم اول شهرين مجانا كمكافأة/);
  assert.match(js, /لسه باقة Spotly Premium مش جاهزة لسه/);
  assert.match(js, /approved_places_count/);
  assert.match(js, /sync_my_badges/);
});

test("3. profile.html, js/profile.js, css/profile.css, and send-push support rank badges, Premium notice, and badge_earned notifications", () => {
  const html = readFileSync(path.join(ROOT, "profile.html"), "utf8");
  assert.match(html, /id="prof-rank-badges"/);
  assert.match(html, /id="premium-ambassador-banner"/);
  assert.match(html, /لسه باقة <strong>Spotly Premium<\/strong> مش جاهزة لسه/);

  const profileJs = readFileSync(path.join(ROOT, "js", "profile.js"), "utf8");
  assert.match(profileJs, /loadProfileHeaderBadges/);
  assert.match(profileJs, /"badge_earned"/);
  assert.match(profileJs, /tab=\(passport\|premium\)/);

  const css = readFileSync(path.join(ROOT, "css", "profile.css"), "utf8");
  assert.match(css, /\.prof-rank-badge--partner/);
  assert.match(css, /\.prof-rank-badge--ambassador/);
  assert.match(css, /\.badge-card__notice/);
  assert.match(css, /\.prof-premium-notice/);

  const edgeSrc = readFileSync(path.join(ROOT, "supabase", "functions", "send-push", "index.ts"), "utf8");
  assert.match(edgeSrc, /case "badge_earned":/);
  assert.match(edgeSrc, /place_approved,comment,badge_earned/);
});
