// Spotly — Supabase Edge Function: send-push
// Handles:
//  - action: "send_now"                    (Admin JWT required)
//  - action: "test_admin_device"           (Admin JWT required)
//  - action: "dispatch_campaign"           (Admin JWT required)
//  - action: "dispatch_actor_notifications"(Authenticated User JWT required — delivers pending user_notifications)
//  - action: "dispatch_notification" / DB Webhook INSERT (x-cron-secret required)
//  - action: "run_scheduler"               (x-cron-secret required — invoked by pg_cron every 15 min)
//  - action: "get_public_key"              (Public — returns only VAPID_PUBLIC_KEY)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { sendWebPush, type VapidConfig } from "../_shared/webpush.ts";
import {
  constantTimeEqual,
  getLocalTimeInZone,
  isQuietHour,
  isSlotDue,
  sanitizeSpotlyUrl,
} from "../_shared/schedule.ts";

interface SubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  preferences: Record<string, boolean> | null;
  weekly_sent_count: number;
  weekly_window_start: string | null;
  last_seen_at: string | null;
  fail_count: number;
  is_admin_device: boolean;
  admin_user_id: string | null;
  user_id?: string | null;
}

interface CampaignRow {
  id: string;
  source: string;
  category: string;
  title: string;
  body: string;
  target_url: string;
  expires_at: string;
  status: string;
}

interface UserNotificationRow {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: string;
  title: string;
  body: string | null;
  link_url: string | null;
  is_read?: boolean;
  push_sent_at?: string | null;
  created_at?: string;
}

function getEnv(name: string): string {
  return (Deno.env.get(name) || "").trim();
}

function cleanSecret(value: string, envPrefix: string): string {
  return value.replace(new RegExp(`^${envPrefix}=`, "i"), "").replace(/\s+/g, "");
}

function getVapidConfig(): VapidConfig | null {
  const publicKey = cleanSecret(getEnv("VAPID_PUBLIC_KEY"), "VAPID_PUBLIC_KEY");
  const privateKey = cleanSecret(getEnv("VAPID_PRIVATE_KEY"), "VAPID_PRIVATE_KEY");
  const subject =
    getEnv("VAPID_SUBJECT").replace(/^VAPID_SUBJECT=/i, "").replace(/[\r\n\s]+/g, "") || "mailto:admin@spotly.app";
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

function isWithinWeeklyCap(sub: SubRow, maxPerWeek: number, nowMs: number): { allowed: boolean; resetWindow: boolean } {
  const windowMs = sub.weekly_window_start ? Date.parse(sub.weekly_window_start) : 0;
  const sevenDays = 7 * 24 * 60 * 60 * 1000;
  if (!windowMs || nowMs - windowMs >= sevenDays) {
    return { allowed: true, resetWindow: true };
  }
  return { allowed: (sub.weekly_sent_count || 0) < maxPerWeek, resetWindow: false };
}

function matchesPreferences(sub: SubRow, category: string): boolean {
  if (category === "test" || category === "custom") return true;
  const prefs = sub.preferences || {};
  if (category in prefs) return prefs[category] !== false;
  return true;
}

async function dispatchCampaignToTargets(
  supabaseAdmin: ReturnType<typeof createClient>,
  vapid: VapidConfig,
  campaign: CampaignRow,
  targets: SubRow[],
  { enforceWeeklyCap = true, maxPerWeek = 2 }: { enforceWeeklyCap?: boolean; maxPerWeek?: number } = {},
) {
  const nowMs = Date.now();
  const safeUrl = sanitizeSpotlyUrl(campaign.target_url);

  // Atomically claim campaign so concurrent cron runs can never double-send
  const { data: claimed } = await supabaseAdmin
    .from("push_campaigns")
    .update({ status: "processing", total_targets: targets.length })
    .eq("id", campaign.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (!claimed) {
    return {
      campaign_id: campaign.id,
      status: "skipped_already_claimed",
      total_targets: 0,
      accepted_count: 0,
      failed_count: 0,
      expired_cleaned_count: 0,
    };
  }

  let acceptedCount = 0;
  let failedCount = 0;
  let expiredCleanedCount = 0;

  // Lookup display_name for any authenticated subscriptions so {name} or (...) personalizes cleanly
  const userIds = Array.from(
    new Set(
      targets
        .map((s) => s.user_id || s.admin_user_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const nameByUserId = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profilesData } = await supabaseAdmin
      .from("profiles")
      .select("user_id, display_name")
      .in("user_id", userIds);
    if (Array.isArray(profilesData)) {
      for (const p of profilesData) {
        if (p?.user_id && p?.display_name) {
          nameByUserId.set(String(p.user_id), String(p.display_name).trim());
        }
      }
    }
  }

  const personalizeText = (raw: string, displayName: string) =>
    String(raw || "")
      .replace(/\{name\}|\(\.\.\.\)|\(…\)/g, displayName);

  for (const sub of targets) {
    if (campaign.source !== "test" && !matchesPreferences(sub, campaign.category)) {
      await supabaseAdmin.from("push_delivery_logs").insert({
        campaign_id: campaign.id,
        subscription_id: sub.id,
        status: "skipped",
        error_message: "User preference disabled for this category",
      });
      continue;
    }

    let capState = { allowed: true, resetWindow: false };
    if (enforceWeeklyCap && campaign.source !== "test") {
      capState = isWithinWeeklyCap(sub, maxPerWeek, nowMs);
      if (!capState.allowed) {
        await supabaseAdmin.from("push_delivery_logs").insert({
          campaign_id: campaign.id,
          subscription_id: sub.id,
          status: "skipped",
          error_message: "Weekly send cap reached",
        });
        continue;
      }
    }

    const uid = sub.user_id || sub.admin_user_id || "";
    const subscriberName = (uid && nameByUserId.get(uid)) || "مستكشف Spotly";

    const payload = {
      title: personalizeText(campaign.title, subscriberName),
      body: personalizeText(campaign.body, subscriberName),
      url: safeUrl,
      campaignId: campaign.id,
      tag: `spotly-${campaign.category}-${campaign.id.slice(0, 8)}`,
    };

    const result = await sendWebPush(
      { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
      payload,
      vapid,
    );

    if (result.ok) {
      acceptedCount++;
      await supabaseAdmin.from("push_delivery_logs").insert({
        campaign_id: campaign.id,
        subscription_id: sub.id,
        status: "accepted",
        http_status: result.status,
      });

      const nextCount = capState.resetWindow ? 1 : (sub.weekly_sent_count || 0) + 1;
      const updateSub: Record<string, unknown> = {
        last_sent_at: new Date(nowMs).toISOString(),
        fail_count: 0,
        last_error: null,
        updated_at: new Date(nowMs).toISOString(),
      };
      if (campaign.source === "auto_weekly") {
        updateSub.weekly_sent_count = nextCount;
        if (capState.resetWindow) updateSub.weekly_window_start = new Date(nowMs).toISOString();
      }
      await supabaseAdmin.from("push_subscriptions").update(updateSub).eq("id", sub.id);
    } else if (result.expired) {
      expiredCleanedCount++;
      await supabaseAdmin.from("push_delivery_logs").insert({
        campaign_id: campaign.id,
        subscription_id: sub.id,
        status: "expired",
        http_status: result.status,
        error_message: result.error || "Expired subscription",
      });
      await supabaseAdmin
        .from("push_subscriptions")
        .update({
          is_active: false,
          last_error: result.error || `HTTP ${result.status}`,
          updated_at: new Date(nowMs).toISOString(),
        })
        .eq("id", sub.id);
    } else {
      failedCount++;
      const nextFails = (sub.fail_count || 0) + 1;
      await supabaseAdmin.from("push_delivery_logs").insert({
        campaign_id: campaign.id,
        subscription_id: sub.id,
        status: "failed",
        http_status: result.status,
        error_message: result.error || "Delivery failed",
      });
      await supabaseAdmin
        .from("push_subscriptions")
        .update({
          fail_count: nextFails,
          is_active: nextFails >= 5 ? false : true,
          last_error: result.error || `HTTP ${result.status}`,
          updated_at: new Date(nowMs).toISOString(),
        })
        .eq("id", sub.id);
    }
  }

  const finalStatus = acceptedCount > 0 || (failedCount === 0 && expiredCleanedCount === 0) ? "sent" : "failed";
  await supabaseAdmin
    .from("push_campaigns")
    .update({
      status: finalStatus,
      accepted_count: acceptedCount,
      failed_count: failedCount,
      expired_cleaned_count: expiredCleanedCount,
      sent_at: new Date().toISOString(),
    })
    .eq("id", campaign.id);

  return {
    campaign_id: campaign.id,
    status: finalStatus,
    total_targets: targets.length,
    accepted_count: acceptedCount,
    failed_count: failedCount,
    expired_cleaned_count: expiredCleanedCount,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function defaultUserNotificationBody(type: string): string {
  switch (type) {
    case "comment":
      return "اضغط لقراءة التعليق والرد عليه على Spotly.";
    case "like":
      return "اضغط لمشاهدة منشورك وتفاعلات المجتمع على Spotly.";
    case "comment_like":
      return "اضغط لمشاهدة تعليقك وتفاعلات المجتمع على Spotly.";
    case "follow":
      return "اضغط لعرض صفحته ومشاهدة خروجاته على Spotly.";
    case "place_approved":
      return "تم نشر المكان وأصبح ظاهرًا للجميع على Spotly.";
    case "place_rejected":
      return "تم رفض طلب إضافة المكان. اضغط لمشاهدة سبب الرفض وتفاصيل الطلب.";
    case "badge_earned":
      return "مبروك! حصلت على وسام جديد في جواز الاستكشاف على Spotly.";
    default:
      return "لديك إشعار تفاعل جديد على Spotly.";
  }
}

async function dispatchPendingUserNotifications(
  supabaseAdmin: ReturnType<typeof createClient>,
  vapid: VapidConfig,
  rows: UserNotificationRow[],
) {
  let claimedCount = 0;
  let acceptedCount = 0;
  let failedCount = 0;
  let expiredCleanedCount = 0;

  for (const row of rows) {
    if (!row?.id || !row?.user_id || !UUID_RE.test(String(row.user_id))) continue;
    const nowIso = new Date().toISOString();

    // Atomically claim notification so concurrent client/webhook/cron calls never double-send
    const { data: claimed } = await supabaseAdmin
      .from("user_notifications")
      .update({ push_sent_at: nowIso })
      .eq("id", row.id)
      .is("push_sent_at", null)
      .select("id")
      .maybeSingle();

    if (!claimed) continue;
    claimedCount++;

    const uid = String(row.user_id);
    const { data: subs, error: subsErr } = await supabaseAdmin
      .from("push_subscriptions")
      .select("*")
      .eq("is_active", true)
      .or(`user_id.eq.${uid},and(is_admin_device.eq.true,admin_user_id.eq.${uid})`);

    if (subsErr || !Array.isArray(subs) || subs.length === 0) continue;

    // Deduplicate subscriptions by endpoint/id
    const seenEndpoints = new Set<string>();
    const targets: SubRow[] = [];
    for (const sub of subs as SubRow[]) {
      if (!sub?.endpoint || seenEndpoints.has(sub.endpoint)) continue;
      if (sub.preferences && sub.preferences.interactions === false) continue;
      seenEndpoints.add(sub.endpoint);
      targets.push(sub);
    }

    if (!targets.length) continue;

    const payload = {
      title: String(row.title || "Spotly").trim().slice(0, 80) || "Spotly",
      body: String(row.body || defaultUserNotificationBody(row.type)).trim().slice(0, 260),
      url: sanitizeSpotlyUrl(row.link_url || "profile.html"),
      tag: `spotly-user-${String(row.type || "notif").slice(0, 20)}-${String(row.id).slice(0, 8)}`,
    };

    for (const sub of targets) {
      const result = await sendWebPush(
        { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
        payload,
        vapid,
      );

      if (result.ok) {
        acceptedCount++;
        await supabaseAdmin
          .from("push_subscriptions")
          .update({
            last_sent_at: nowIso,
            fail_count: 0,
            last_error: null,
            updated_at: nowIso,
          })
          .eq("id", sub.id);
      } else if (result.expired) {
        expiredCleanedCount++;
        await supabaseAdmin
          .from("push_subscriptions")
          .update({
            is_active: false,
            last_error: result.error || `HTTP ${result.status}`,
            updated_at: nowIso,
          })
          .eq("id", sub.id);
      } else {
        failedCount++;
        const nextFails = (sub.fail_count || 0) + 1;
        await supabaseAdmin
          .from("push_subscriptions")
          .update({
            fail_count: nextFails,
            is_active: nextFails >= 5 ? false : true,
            last_error: result.error || `HTTP ${result.status}`,
            updated_at: nowIso,
          })
          .eq("id", sub.id);
      }
    }
  }

  return {
    claimed_count: claimedCount,
    accepted_count: acceptedCount,
    failed_count: failedCount,
    expired_cleaned_count: expiredCleanedCount,
  };
}

async function verifyAuthenticatedUser(
  supabaseUrl: string,
  anonKey: string,
  supabaseAdmin: ReturnType<typeof createClient>,
  authHeader: string | null,
): Promise<{ id: string; email?: string; isAdmin: boolean } | null> {
  if (!authHeader || !/^Bearer\s+/i.test(authHeader)) return null;
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return null;

  // In stateless Edge Functions (persistSession: false), auth.getUser() without a JWT
  // returns AuthSessionMissingError; always pass the extracted Bearer JWT explicitly.
  let user: { id: string; email?: string } | null = null;
  const { data: adminUserData, error: adminUserErr } = await supabaseAdmin.auth.getUser(jwt);
  if (!adminUserErr && adminUserData?.user?.id) {
    user = adminUserData.user;
  } else {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: fallbackData, error: fallbackErr } = await userClient.auth.getUser(jwt);
    if (!fallbackErr && fallbackData?.user?.id) {
      user = fallbackData.user;
    }
  }

  if (!user?.id) return null;

  let isAdmin = false;
  const { data: adminRow, error: adminRowErr } = await supabaseAdmin
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!adminRowErr && adminRow?.user_id) {
    isAdmin = true;
  } else {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: rpcIsAdmin } = await userClient.rpc("is_admin");
    isAdmin = Boolean(rpcIsAdmin);
  }

  return { id: user.id, email: user.email, isAdmin };
}

async function verifyAdminUser(
  supabaseUrl: string,
  anonKey: string,
  supabaseAdmin: ReturnType<typeof createClient>,
  authHeader: string | null,
): Promise<{ id: string; email?: string } | null> {
  const user = await verifyAuthenticatedUser(supabaseUrl, anonKey, supabaseAdmin, authHeader);
  if (!user || !user.isAdmin) return null;
  return { id: user.id, email: user.email };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "Method not allowed" }, 405);

  const supabaseUrl = getEnv("SUPABASE_URL");
  const serviceRoleKey = getEnv("SUPABASE_SECRET_KEY") || getEnv("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = getEnv("SUPABASE_ANON_KEY") || getEnv("SUPABASE_PUBLISHABLE_KEY");
  const cronSecret = cleanSecret(getEnv("PUSH_CRON_SECRET"), "PUSH_CRON_SECRET");

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse({ ok: false, error: "Missing Supabase runtime environment variables" }, 500);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const action = String(body.action || "").trim();
  const vapid = getVapidConfig();

  if (action === "get_public_key") {
    return jsonResponse({
      ok: Boolean(vapid?.publicKey),
      vapid_public_key: vapid?.publicKey || null,
    });
  }

  if (!vapid) {
    return jsonResponse(
      { ok: false, error: "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not configured in Edge Function Secrets" },
      500,
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  // ---- 1) Automated Cron Scheduler ----
  if (action === "run_scheduler") {
    const reqSecret = (req.headers.get("x-cron-secret") || "").replace(/\s+/g, "");
    if (!cronSecret || !constantTimeEqual(reqSecret, cronSecret)) {
      return jsonResponse({ ok: false, error: "Unauthorized scheduler call" }, 401);
    }

    const { data: settings, error: settingsErr } = await supabaseAdmin.from("push_settings").select("*").eq("id", 1).maybeSingle();
    if (settingsErr) return jsonResponse({ ok: false, error: `push_settings error: ${settingsErr.message}` }, 500);
    if (!settings) return jsonResponse({ ok: false, error: "push_settings row missing" }, 500);

    const tz = settings.timezone || "Africa/Cairo";
    const local = getLocalTimeInZone(new Date(), tz);
    const inQuietHours = isQuietHour(local.hour, settings.quiet_start_hour ?? 2, settings.quiet_end_hour ?? 12);

    // Expire overdue pending campaigns so stale notifications are never sent late
    const { data: expiredRows } = await supabaseAdmin
      .from("push_campaigns")
      .update({ status: "expired" })
      .eq("status", "pending")
      .lt("expires_at", new Date().toISOString())
      .select("id");

    const results: unknown[] = [];
    const errors: string[] = [];

    if (!inQuietHours) {
      // A) Create due weekly auto-campaigns (dedupe_key prevents duplicate sends on retries)
      if (settings.weekly_enabled) {
        const slotMap: Array<{ enabled: boolean; weekday: string; hour: number; minute: number; key: string; fallbackKey: string }> = [
          { enabled: settings.thursday_enabled, weekday: "Thu", hour: settings.thursday_hour, minute: settings.thursday_minute, key: "thursday", fallbackKey: "cafes" },
          { enabled: settings.friday_enabled, weekday: "Fri", hour: settings.friday_hour, minute: settings.friday_minute, key: "friday", fallbackKey: "restaurants" },
          { enabled: settings.saturday_enabled, weekday: "Sat", hour: settings.saturday_hour, minute: settings.saturday_minute, key: "saturday", fallbackKey: "solo_bored" },
          { enabled: settings.weekstart_enabled, weekday: "Sun", hour: settings.weekstart_hour, minute: settings.weekstart_minute, key: "week_start", fallbackKey: "planning" },
        ];

        // Check whether there are actually recently approved places before using templates requiring new places
        const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { count: recentPlacesCount } = await supabaseAdmin
          .from("places")
          .select("id", { count: "exact", head: true })
          .eq("is_trashed", false)
          .gte("created_at", weekAgoIso);

        for (const slot of slotMap) {
          if (!slot.enabled || local.weekday !== slot.weekday) continue;
          // 179-minute catch-up window (dedupe_key prevents any duplicate send on the same day)
          if (!isSlotDue(local, slot.hour, slot.minute, 179)) continue;

          const dedupeKey = `auto-${slot.key}-${local.dateKey}`;
          const { data: existing } = await supabaseAdmin
            .from("push_campaigns")
            .select("id")
            .eq("dedupe_key", dedupeKey)
            .maybeSingle();
          if (existing) continue;

          // Load preferred template + fallback enabled varied templates
          const { data: templates, error: tplErr } = await supabaseAdmin
            .from("push_templates")
            .select("*")
            .eq("is_enabled", true)
            .order("last_used_at", { ascending: true, nullsFirst: true });

          if (tplErr) {
            errors.push(`push_templates: ${tplErr.message}`);
            continue;
          }
          if (!templates || templates.length === 0) continue;

          const eligible = templates.filter((t) => !t.requires_new_places || (recentPlacesCount || 0) > 0);
          const pool = eligible.length ? eligible : templates.filter((t) => !t.requires_new_places);
          if (!pool.length) continue;

          // Prefer matching day template first, else least-recently-used non-stale template for variety
          const exactDay = pool.find((t) => t.template_key === slot.key);
          const alt = pool.find((t) => t.template_key === slot.fallbackKey);
          const chosen = exactDay || alt || pool[0];

          const { data: created, error: createErr } = await supabaseAdmin
            .from("push_campaigns")
            .insert({
              dedupe_key: dedupeKey,
              source: "auto_weekly",
              template_id: chosen.id,
              category: chosen.category === "custom" ? "weekly" : chosen.category,
              title: chosen.title,
              body: chosen.body,
              target_url: sanitizeSpotlyUrl(chosen.target_url),
              scheduled_for: new Date().toISOString(),
              expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
              status: "pending",
            })
            .select("*")
            .maybeSingle();

          if (createErr) {
            errors.push(`create(${slot.key}): ${createErr.message}`);
          } else if (created) {
            await supabaseAdmin
              .from("push_templates")
              .update({ last_used_at: new Date().toISOString() })
              .eq("id", chosen.id);
          }
        }
      }

      // B) Dispatch due pending campaigns (manual scheduled + newly queued auto)
      const { data: dueCampaigns, error: dueErr } = await supabaseAdmin
        .from("push_campaigns")
        .select("*")
        .eq("status", "pending")
        .lte("scheduled_for", new Date().toISOString())
        .gte("expires_at", new Date().toISOString())
        .order("scheduled_for", { ascending: true })
        .limit(10);

      if (dueErr) {
        errors.push(`dueCampaigns: ${dueErr.message}`);
      } else if (dueCampaigns && dueCampaigns.length > 0) {
        const { data: subs, error: subsErr } = await supabaseAdmin
          .from("push_subscriptions")
          .select("*")
          .eq("is_active", true);

        if (subsErr) {
          errors.push(`push_subscriptions: ${subsErr.message}`);
        } else {
          const activeSubs = (subs || []) as SubRow[];
          for (const camp of dueCampaigns as CampaignRow[]) {
            results.push(
              await dispatchCampaignToTargets(supabaseAdmin, vapid, camp, activeSubs, {
                enforceWeeklyCap: camp.source === "auto_weekly",
                maxPerWeek: settings.max_per_week || 2,
              }),
            );
          }
        }
      }

      // C) Inactivity comeback reminder (ONLY when real new approved places exist since user's last visit)
      if (settings.inactivity_enabled) {
        const comebackKey = `auto-comeback-${local.dateKey}`;
        const { data: existingComeback } = await supabaseAdmin
          .from("push_campaigns")
          .select("id")
          .eq("dedupe_key", comebackKey)
          .maybeSingle();

        if (!existingComeback && local.hour >= 13 && local.hour <= 20) {
          const cutoffIso = new Date(Date.now() - (settings.inactivity_days || 10) * 24 * 60 * 60 * 1000).toISOString();
          const { count: newPlacesSinceCutoff } = await supabaseAdmin
            .from("places")
            .select("id", { count: "exact", head: true })
            .eq("is_trashed", false)
            .gte("created_at", cutoffIso);

          if ((newPlacesSinceCutoff || 0) > 0) {
            const { data: comebackTpl } = await supabaseAdmin
              .from("push_templates")
              .select("*")
              .eq("template_key", "comeback")
              .eq("is_enabled", true)
              .maybeSingle();

            if (comebackTpl) {
              const { data: staleSubs } = await supabaseAdmin
                .from("push_subscriptions")
                .select("*")
                .eq("is_active", true)
                .lt("last_seen_at", cutoffIso);

              if (staleSubs && staleSubs.length > 0) {
                const { data: cbCamp } = await supabaseAdmin
                  .from("push_campaigns")
                  .insert({
                    dedupe_key: comebackKey,
                    source: "auto_weekly",
                    template_id: comebackTpl.id,
                    category: "comeback",
                    title: comebackTpl.title,
                    body: comebackTpl.body,
                    target_url: sanitizeSpotlyUrl(comebackTpl.target_url),
                    scheduled_for: new Date().toISOString(),
                    expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
                    status: "pending",
                  })
                  .select("*")
                  .maybeSingle();

                if (cbCamp) {
                  results.push(
                    await dispatchCampaignToTargets(supabaseAdmin, vapid, cbCamp as CampaignRow, staleSubs as SubRow[], {
                      enforceWeeklyCap: true,
                      maxPerWeek: settings.max_per_week || 2,
                    }),
                  );
                }
              }
            }
          }
        }
      }

      // D) End-of-Month Personalized Recap Reminder ("مرحبا {name}، عدى شهر! ...")
      const tomorrowLocal = getLocalTimeInZone(new Date(Date.now() + 24 * 60 * 60 * 1000), tz);
      const isLastDayOfMonth = tomorrowLocal.dateKey.slice(5, 7) !== local.dateKey.slice(5, 7);
      if (isLastDayOfMonth && local.hour >= 17) {
        const monthKey = local.dateKey.slice(0, 7);
        const monthlyDedupeKey = `auto-monthly-${monthKey}`;
        const { data: existingMonthly } = await supabaseAdmin
          .from("push_campaigns")
          .select("id")
          .eq("dedupe_key", monthlyDedupeKey)
          .maybeSingle();

        if (!existingMonthly) {
          const { data: monthlyTpl } = await supabaseAdmin
            .from("push_templates")
            .select("*")
            .eq("template_key", "monthly_recap")
            .eq("is_enabled", true)
            .maybeSingle();

          const mTitle = monthlyTpl?.title || "Spotly — ملخص شهرك جاهز ✨";
          const mBody =
            monthlyTpl?.body ||
            "مرحبا {name}، عدى شهر! خش اتفرج على ملخص خروجاتك هذا الشهر وشاركهم مع المجتمع 🌟";
          const mUrl = sanitizeSpotlyUrl(monthlyTpl?.target_url || "profile.html?tab=memories&recap=monthly");

          const { data: activeSubsAll } = await supabaseAdmin
            .from("push_subscriptions")
            .select("*")
            .eq("is_active", true);

          if (activeSubsAll && activeSubsAll.length > 0) {
            const { data: mCamp } = await supabaseAdmin
              .from("push_campaigns")
              .insert({
                dedupe_key: monthlyDedupeKey,
                source: "auto_weekly",
                template_id: monthlyTpl?.id || null,
                category: "monthly",
                title: mTitle,
                body: mBody,
                target_url: mUrl,
                scheduled_for: new Date().toISOString(),
                expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
                status: "pending",
              })
              .select("*")
              .maybeSingle();

            if (mCamp) {
              results.push(
                await dispatchCampaignToTargets(supabaseAdmin, vapid, mCamp as CampaignRow, activeSubsAll as SubRow[], {
                  enforceWeeklyCap: false,
                }),
              );
            }
          }
        }
      }
    }

    // E) Safety sweep: deliver Web Push for any unread user interaction notifications not yet pushed
    let userNotifSummary: Record<string, number> | null = null;
    try {
      const sixHoursAgoIso = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
      const { data: pendingUserNotifs, error: userNotifErr } = await supabaseAdmin
        .from("user_notifications")
        .select("id, user_id, actor_id, type, title, body, link_url, is_read, push_sent_at, created_at")
        .is("push_sent_at", null)
        .eq("is_read", false)
        .gte("created_at", sixHoursAgoIso)
        .order("created_at", { ascending: true })
        .limit(50);

      if (userNotifErr) {
        errors.push(`user_notifications: ${userNotifErr.message}`);
      } else if (pendingUserNotifs && pendingUserNotifs.length > 0) {
        userNotifSummary = await dispatchPendingUserNotifications(
          supabaseAdmin,
          vapid,
          pendingUserNotifs as UserNotificationRow[],
        );
      }
    } catch (unErr) {
      errors.push(`user_notifications: ${unErr instanceof Error ? unErr.message : String(unErr)}`);
    }

    return jsonResponse({
      ok: errors.length === 0,
      local_time: local,
      quiet_hours: inQuietHours,
      expired_campaigns: expiredRows?.length || 0,
      dispatched: results,
      user_notifications: userNotifSummary,
      errors,
    });
  }

  // ---- 1b) Direct Webhook / Cron Dispatch for a Single User Notification ----
  const isWebhookInsert =
    String(body.type || "").toUpperCase() === "INSERT" &&
    String(body.table || "") === "user_notifications" &&
    Boolean((body.record as Record<string, unknown> | undefined)?.id);

  if (action === "dispatch_notification" || isWebhookInsert) {
    const reqSecret = (req.headers.get("x-cron-secret") || "").replace(/\s+/g, "");
    if (!cronSecret || !constantTimeEqual(reqSecret, cronSecret)) {
      return jsonResponse({ ok: false, error: "Unauthorized notification dispatch call" }, 401);
    }

    let rows: UserNotificationRow[] = [];
    if (isWebhookInsert) {
      rows = [body.record as unknown as UserNotificationRow];
    } else {
      const notifId = String(body.notification_id || "").trim();
      if (!UUID_RE.test(notifId)) {
        return jsonResponse({ ok: false, error: "Valid notification_id required" }, 400);
      }
      const { data: row } = await supabaseAdmin
        .from("user_notifications")
        .select("id, user_id, actor_id, type, title, body, link_url, is_read, push_sent_at, created_at")
        .eq("id", notifId)
        .maybeSingle();
      if (row) rows = [row as UserNotificationRow];
    }

    const summary = await dispatchPendingUserNotifications(supabaseAdmin, vapid, rows);
    return jsonResponse({ ok: true, ...summary });
  }

  // ---- 1c) Authenticated User Instant Trigger for Recent Interaction Notifications ----
  if (action === "dispatch_actor_notifications") {
    const caller = await verifyAuthenticatedUser(supabaseUrl, anonKey, supabaseAdmin, req.headers.get("Authorization"));
    if (!caller) {
      return jsonResponse({ ok: false, error: "Authentication required" }, 401);
    }

    const sinceIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    let query = supabaseAdmin
      .from("user_notifications")
      .select("id, user_id, actor_id, type, title, body, link_url, is_read, push_sent_at, created_at")
      .is("push_sent_at", null)
      .eq("is_read", false)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(20);

    if (caller.isAdmin) {
      query = query.or(`actor_id.eq.${caller.id},type.in.(place_approved,place_rejected,comment,badge_earned)`);
    } else {
      query = query.eq("actor_id", caller.id);
    }

    const { data: rows, error: rowsErr } = await query;
    if (rowsErr) {
      return jsonResponse({ ok: false, error: rowsErr.message }, 500);
    }

    const summary = await dispatchPendingUserNotifications(
      supabaseAdmin,
      vapid,
      (rows || []) as UserNotificationRow[],
    );
    return jsonResponse({ ok: true, ...summary });
  }

  // ---- 2) Admin-Protected Actions ----
  const admin = await verifyAdminUser(supabaseUrl, anonKey, supabaseAdmin, req.headers.get("Authorization"));
  if (!admin) {
    return jsonResponse({ ok: false, error: "غير مصرح لك بإرسال الإشعارات" }, 401);
  }

  if (action === "test_admin_device") {
    const title = String(body.title || "Spotly — تجربة الإشعار").trim().slice(0, 80);
    const msg = String(body.body || "مبروك! إشعارات Spotly شغالة بنجاح على جهازك 🎉").trim().slice(0, 260);
    const targetUrl = sanitizeSpotlyUrl(String(body.target_url || "outing.html"));

    const { data: devices, error: devErr } = await supabaseAdmin
      .from("push_subscriptions")
      .select("*")
      .eq("is_active", true)
      .eq("is_admin_device", true)
      .eq("admin_user_id", admin.id);

    if (devErr) {
      return jsonResponse({ ok: false, error: `تعذر قراءة أجهزة الأدمن: ${devErr.message}` }, 500);
    }

    if (!devices || devices.length === 0) {
      return jsonResponse(
        {
          ok: false,
          error: "لا يوجد جهاز أدمن مشترك حاليًا. اضغط أولًا على زر «تفعيل هذا الجهاز كجهاز أدمن».",
        },
        400,
      );
    }

    const { data: camp, error: campErr } = await supabaseAdmin
      .from("push_campaigns")
      .insert({
        source: "test",
        category: "test",
        title,
        body: msg,
        target_url: targetUrl,
        scheduled_for: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        status: "pending",
        created_by: admin.id,
      })
      .select("*")
      .single();

    if (campErr || !camp) return jsonResponse({ ok: false, error: campErr?.message || "Failed to create test campaign" }, 500);
    const summary = await dispatchCampaignToTargets(supabaseAdmin, vapid, camp as CampaignRow, devices as SubRow[], {
      enforceWeeklyCap: false,
    });
    return jsonResponse({ ok: true, ...summary });
  }

  if (action === "send_now") {
    const title = String(body.title || "").trim().slice(0, 80);
    const msg = String(body.body || "").trim().slice(0, 260);
    const targetUrl = sanitizeSpotlyUrl(String(body.target_url || "outing.html"));
    const category = String(body.category || "weekly").trim().toLowerCase();
    const safeCat = ["weekly", "cafes", "restaurants", "planning", "add_place", "solo", "comeback", "monthly", "custom"].includes(category)
      ? category
      : "custom";

    if (!title || !msg) {
      return jsonResponse({ ok: false, error: "العنوان ونص الإشعار مطلوبان." }, 400);
    }

    const { data: subs, error: subsErr } = await supabaseAdmin.from("push_subscriptions").select("*").eq("is_active", true);
    if (subsErr) return jsonResponse({ ok: false, error: `تعذر قراءة الاشتراكات: ${subsErr.message}` }, 500);
    const { data: camp, error: campErr } = await supabaseAdmin
      .from("push_campaigns")
      .insert({
        source: "manual",
        category: safeCat,
        title,
        body: msg,
        target_url: targetUrl,
        template_id: body.template_id ? String(body.template_id) : null,
        scheduled_for: new Date().toISOString(),
        expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
        status: "pending",
        created_by: admin.id,
      })
      .select("*")
      .single();

    if (campErr || !camp) return jsonResponse({ ok: false, error: campErr?.message || "Failed to create campaign" }, 500);
    const summary = await dispatchCampaignToTargets(supabaseAdmin, vapid, camp as CampaignRow, (subs || []) as SubRow[], {
      enforceWeeklyCap: false,
    });
    return jsonResponse({ ok: true, ...summary });
  }

  if (action === "dispatch_campaign") {
    const campaignId = String(body.campaign_id || "").trim();
    if (!campaignId) return jsonResponse({ ok: false, error: "campaign_id required" }, 400);

    const { data: camp } = await supabaseAdmin
      .from("push_campaigns")
      .select("*")
      .eq("id", campaignId)
      .eq("status", "pending")
      .maybeSingle();

    if (!camp) return jsonResponse({ ok: false, error: "الإشعار غير موجود أو تم إرساله/إلغاؤه بالفعل." }, 404);
    const { data: subs, error: subsErr } = await supabaseAdmin.from("push_subscriptions").select("*").eq("is_active", true);
    if (subsErr) return jsonResponse({ ok: false, error: `تعذر قراءة الاشتراكات: ${subsErr.message}` }, 500);
    const summary = await dispatchCampaignToTargets(supabaseAdmin, vapid, camp as CampaignRow, (subs || []) as SubRow[], {
      enforceWeeklyCap: false,
    });
    return jsonResponse({ ok: true, ...summary });
  }

  return jsonResponse({ ok: false, error: "Unknown action" }, 400);
});
