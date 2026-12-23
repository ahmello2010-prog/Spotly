-- =====================================================================
-- Spotly — Web Push Notifications Schema, RLS & Secure RPC Functions
-- Safe additive migration: does NOT modify or delete existing tables.
-- Paste and run in Supabase SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Push Settings (singleton row id = 1)
--    IMPORTANT: Only the PUBLIC VAPID key may be stored here.
--    NEVER store VAPID_PRIVATE_KEY or service_role here!
-- ---------------------------------------------------------------------
create table if not exists public.push_settings (
  id integer primary key default 1 check (id = 1),
  weekly_enabled boolean not null default true,
  timezone text not null default 'Africa/Cairo',
  max_per_week integer not null default 2 check (max_per_week between 1 and 7),
  quiet_start_hour integer not null default 2 check (quiet_start_hour between 0 and 23),
  quiet_end_hour integer not null default 12 check (quiet_end_hour between 0 and 23),
  thursday_enabled boolean not null default true,
  thursday_hour integer not null default 15 check (thursday_hour between 0 and 23),
  thursday_minute integer not null default 0 check (thursday_minute between 0 and 59),
  friday_enabled boolean not null default true,
  friday_hour integer not null default 14 check (friday_hour between 0 and 23),
  friday_minute integer not null default 0 check (friday_minute between 0 and 59),
  saturday_enabled boolean not null default false,
  saturday_hour integer not null default 14 check (saturday_hour between 0 and 23),
  saturday_minute integer not null default 0 check (saturday_minute between 0 and 59),
  weekstart_enabled boolean not null default false,
  weekstart_hour integer not null default 12 check (weekstart_hour between 0 and 23),
  weekstart_minute integer not null default 0 check (weekstart_minute between 0 and 59),
  inactivity_enabled boolean not null default true,
  inactivity_days integer not null default 10 check (inactivity_days between 3 and 60),
  vapid_public_key text,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.push_settings (id) values (1) on conflict (id) do nothing;

alter table public.push_settings enable row level security;

drop policy if exists "Admins can manage push settings" on public.push_settings;
create policy "Admins can manage push settings"
  on public.push_settings
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 2. Notification Templates Library
-- ---------------------------------------------------------------------
create table if not exists public.push_templates (
  id uuid primary key default gen_random_uuid(),
  template_key text unique not null,
  label text not null,
  category text not null check (
    category in ('weekly', 'cafes', 'restaurants', 'planning', 'add_place', 'solo', 'comeback', 'custom')
  ),
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 260),
  target_url text not null default 'outing.html',
  requires_new_places boolean not null default false,
  is_enabled boolean not null default true,
  is_system boolean not null default false,
  last_used_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_templates enable row level security;

drop policy if exists "Admins can manage push templates" on public.push_templates;
create policy "Admins can manage push templates"
  on public.push_templates
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Pre-seed all requested Spotly Egyptian-Arabic notification templates
insert into public.push_templates (template_key, label, category, title, body, target_url, requires_new_places, is_system)
values
  (
    'thursday',
    'الخميس',
    'weekly',
    'Spotly',
    'النهاردة الخميس.. مش ناوي تخرج وتفك عن نفسك شوية؟ 😉',
    'outing.html',
    false,
    true
  ),
  (
    'friday',
    'الجمعة',
    'weekly',
    'Spotly',
    'الجمعة دي محتاجة خروجة حلوة.. يلا نختار مكان! ☀️',
    'outing.html',
    false,
    true
  ),
  (
    'saturday',
    'السبت',
    'weekly',
    'Spotly',
    'لسه محتار هتخرج فين؟ Spotly عندها اقتراحات ليك 📍',
    'outing.html',
    false,
    true
  ),
  (
    'week_start',
    'بداية الأسبوع',
    'weekly',
    'Spotly',
    'أسبوع جديد، وأماكن جديدة تستاهل تكتشفها ✨',
    'outing.html',
    true,
    true
  ),
  (
    'add_place',
    'إضافة مكان',
    'add_place',
    'Spotly',
    'اكتشفت مكان جديد ومخبي علينا؟ ضيفه وروّق على باقي الناس 😎',
    'add.html',
    false,
    true
  ),
  (
    'cafes',
    'الكافيهات',
    'cafes',
    'Spotly',
    'قهوتك الجاية فين؟ اكتشف كافيهات قريبة منك ☕',
    'outing.html?category=cafe',
    false,
    true
  ),
  (
    'restaurants',
    'المطاعم',
    'restaurants',
    'Spotly',
    'جعان ومش عارف تاكل فين؟ شوف المطاعم على Spotly 🍔',
    'outing.html?category=restaurant',
    false,
    true
  ),
  (
    'planning',
    'التخطيط',
    'planning',
    'Spotly',
    'شلة الأصحاب مستنياك.. خطط خروجة من Spotly 🗺️',
    'outing.html#planner-section',
    false,
    true
  ),
  (
    'comeback',
    'العودة للموقع',
    'comeback',
    'Spotly',
    'بقالك فترة مختفي.. في أماكن جديدة مستنياك 👀',
    'outing.html',
    true,
    true
  ),
  (
    'solo_bored',
    'لوحدك وزهقان',
    'solo',
    'Spotly',
    'لوحدك وقاعد زهقان؟ افتح Spotly وشوف خروجة تليق بوحدتك وتشُم هوا 🌿😉',
    'outing.html',
    false,
    true
  )
on conflict (template_key) do nothing;

-- ---------------------------------------------------------------------
-- 3. Push Subscriptions (strictly locked: no public SELECT/INSERT/UPDATE)
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  client_token text unique not null check (char_length(client_token) between 16 and 128),
  endpoint text unique not null check (endpoint ~ '^https://'),
  p256dh text not null check (char_length(p256dh) between 20 and 256),
  auth text not null check (char_length(auth) between 8 and 128),
  platform text not null default 'unknown',
  browser text not null default 'unknown',
  is_standalone boolean not null default false,
  is_admin_device boolean not null default false,
  admin_user_id uuid references auth.users (id) on delete set null,
  preferences jsonb not null default jsonb_build_object(
    'weekly', true,
    'cafes', true,
    'restaurants', true,
    'planning', true,
    'add_place', true,
    'solo', true,
    'comeback', true
  ),
  is_active boolean not null default true,
  fail_count integer not null default 0,
  last_error text,
  last_seen_at timestamptz not null default now(),
  last_sent_at timestamptz,
  weekly_sent_count integer not null default 0,
  weekly_window_start timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subs_active on public.push_subscriptions (is_active) where is_active = true;
create index if not exists idx_push_subs_admin_device on public.push_subscriptions (admin_user_id) where is_admin_device = true and is_active = true;

alter table public.push_subscriptions enable row level security;

-- Deliberately NO policies granting anon or regular authenticated users access to push_subscriptions.
-- Public users can ONLY subscribe/update/unsubscribe their own random client_token via SECURITY DEFINER RPCs below.
-- Only Edge Functions (using server-side service_role) read endpoints/keys to send Web Push messages.

-- ---------------------------------------------------------------------
-- 4. Push Campaigns (manual, scheduled, auto weekly, admin test)
-- ---------------------------------------------------------------------
create table if not exists public.push_campaigns (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text unique,
  source text not null default 'manual' check (source in ('manual', 'scheduled', 'auto_weekly', 'test')),
  template_id uuid references public.push_templates (id) on delete set null,
  category text not null default 'weekly' check (
    category in ('weekly', 'cafes', 'restaurants', 'planning', 'add_place', 'solo', 'comeback', 'custom', 'test')
  ),
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 260),
  target_url text not null default 'outing.html',
  scheduled_for timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '6 hours'),
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'cancelled', 'expired', 'failed')),
  total_targets integer not null default 0,
  accepted_count integer not null default 0,
  failed_count integer not null default 0,
  expired_cleaned_count integer not null default 0,
  click_count integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_push_campaigns_due on public.push_campaigns (status, scheduled_for) where status = 'pending';
create index if not exists idx_push_campaigns_created on public.push_campaigns (created_at desc);

alter table public.push_campaigns enable row level security;

drop policy if exists "Admins can view and manage push campaigns" on public.push_campaigns;
create policy "Admins can view and manage push campaigns"
  on public.push_campaigns
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 5. Push Delivery Logs
-- ---------------------------------------------------------------------
create table if not exists public.push_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.push_campaigns (id) on delete cascade,
  subscription_id uuid references public.push_subscriptions (id) on delete set null,
  status text not null check (status in ('accepted', 'expired', 'failed', 'skipped')),
  http_status integer,
  error_message text,
  clicked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_push_logs_campaign on public.push_delivery_logs (campaign_id, created_at desc);

alter table public.push_delivery_logs enable row level security;

drop policy if exists "Admins can read push delivery logs" on public.push_delivery_logs;
create policy "Admins can read push delivery logs"
  on public.push_delivery_logs
  for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- 6. Safe Relative URL Validator (blocks external or javascript: URLs)
-- ---------------------------------------------------------------------
create or replace function public.sanitize_spotly_push_url(p_url text)
returns text
language plpgsql
immutable
as $$
declare
  v_url text := btrim(coalesce(p_url, ''));
begin
  if v_url = '' then
    return 'outing.html';
  end if;
  -- Strip optional leading slash
  v_url := regexp_replace(v_url, '^/+', '');
  -- Block schemes, protocol-relative URLs, path traversal, or external hosts
  if v_url ~* '^(https?:|javascript:|data:|vbscript:|//)' or v_url ~ '\.\.' then
    return 'outing.html';
  end if;
  if v_url ~ '^(index\.html|outing\.html|add\.html|track\.html|pages/place\.html)([?#][A-Za-z0-9_=&%+.\-/]*)?$' then
    return v_url;
  end if;
  return 'outing.html';
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Public RPCs (No account required, protected by random client_token)
-- ---------------------------------------------------------------------
create or replace function public.get_push_public_config()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'configured', coalesce(nullif(btrim(vapid_public_key), ''), '') <> '',
    'vapid_public_key', nullif(btrim(vapid_public_key), ''),
    'weekly_enabled', weekly_enabled
  )
  from public.push_settings
  where id = 1;
$$;

revoke all on function public.get_push_public_config() from public;
grant execute on function public.get_push_public_config() to anon, authenticated;

create or replace function public.upsert_push_subscription(
  p_client_token text,
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_platform text default 'unknown',
  p_browser text default 'unknown',
  p_is_standalone boolean default false,
  p_preferences jsonb default null,
  p_mark_admin_device boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text := btrim(coalesce(p_client_token, ''));
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
  v_p256dh text := btrim(coalesce(p_p256dh, ''));
  v_auth text := btrim(coalesce(p_auth, ''));
  v_is_admin_req boolean := false;
  v_admin_uid uuid := null;
  v_prefs jsonb;
  v_sub_id uuid;
begin
  if char_length(v_token) < 16 or char_length(v_token) > 128 then
    return jsonb_build_object('ok', false, 'message', 'معرّف الجهاز غير صالح.');
  end if;
  if v_endpoint !~ '^https://' or char_length(v_endpoint) > 1024 then
    return jsonb_build_object('ok', false, 'message', 'عنوان الاشتراك غير صالح.');
  end if;
  if char_length(v_p256dh) < 20 or char_length(v_auth) < 8 then
    return jsonb_build_object('ok', false, 'message', 'بيانات التشفير غير مكتملة.');
  end if;

  if p_mark_admin_device and public.is_admin() then
    v_is_admin_req := true;
    v_admin_uid := auth.uid();
  end if;

  v_prefs := jsonb_build_object(
    'weekly', coalesce((p_preferences->>'weekly')::boolean, true),
    'cafes', coalesce((p_preferences->>'cafes')::boolean, true),
    'restaurants', coalesce((p_preferences->>'restaurants')::boolean, true),
    'planning', coalesce((p_preferences->>'planning')::boolean, true),
    'add_place', coalesce((p_preferences->>'add_place')::boolean, true),
    'solo', coalesce((p_preferences->>'solo')::boolean, true),
    'comeback', coalesce((p_preferences->>'comeback')::boolean, true)
  );

  -- Remove conflicting row with same endpoint owned by a different token
  delete from public.push_subscriptions
  where endpoint = v_endpoint
    and client_token <> v_token;

  insert into public.push_subscriptions (
    client_token,
    endpoint,
    p256dh,
    auth,
    platform,
    browser,
    is_standalone,
    is_admin_device,
    admin_user_id,
    preferences,
    is_active,
    fail_count,
    last_error,
    last_seen_at,
    updated_at
  )
  values (
    v_token,
    v_endpoint,
    v_p256dh,
    v_auth,
    left(coalesce(nullif(btrim(p_platform), ''), 'unknown'), 40),
    left(coalesce(nullif(btrim(p_browser), ''), 'unknown'), 60),
    coalesce(p_is_standalone, false),
    v_is_admin_req,
    v_admin_uid,
    v_prefs,
    true,
    0,
    null,
    now(),
    now()
  )
  on conflict (client_token)
  do update set
    endpoint = excluded.endpoint,
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    platform = excluded.platform,
    browser = excluded.browser,
    is_standalone = excluded.is_standalone,
    is_admin_device = case when v_is_admin_req then true else public.push_subscriptions.is_admin_device end,
    admin_user_id = case when v_is_admin_req then v_admin_uid else public.push_subscriptions.admin_user_id end,
    preferences = excluded.preferences,
    is_active = true,
    fail_count = 0,
    last_error = null,
    last_seen_at = now(),
    updated_at = now()
  returning id into v_sub_id;

  return jsonb_build_object(
    'ok', true,
    'subscription_id', v_sub_id,
    'is_admin_device', v_is_admin_req
  );
end;
$$;

revoke all on function public.upsert_push_subscription(text, text, text, text, text, text, boolean, jsonb, boolean) from public;
grant execute on function public.upsert_push_subscription(text, text, text, text, text, text, boolean, jsonb, boolean) to anon, authenticated;

create or replace function public.update_push_preferences(
  p_client_token text,
  p_preferences jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text := btrim(coalesce(p_client_token, ''));
  v_prefs jsonb;
  v_updated integer;
begin
  v_prefs := jsonb_build_object(
    'weekly', coalesce((p_preferences->>'weekly')::boolean, true),
    'cafes', coalesce((p_preferences->>'cafes')::boolean, true),
    'restaurants', coalesce((p_preferences->>'restaurants')::boolean, true),
    'planning', coalesce((p_preferences->>'planning')::boolean, true),
    'add_place', coalesce((p_preferences->>'add_place')::boolean, true),
    'solo', coalesce((p_preferences->>'solo')::boolean, true),
    'comeback', coalesce((p_preferences->>'comeback')::boolean, true)
  );

  update public.push_subscriptions
  set preferences = v_prefs,
      last_seen_at = now(),
      updated_at = now()
  where client_token = v_token;

  get diagnostics v_updated = row_count;
  return jsonb_build_object('ok', v_updated > 0, 'updated', v_updated);
end;
$$;

revoke all on function public.update_push_preferences(text, jsonb) from public;
grant execute on function public.update_push_preferences(text, jsonb) to anon, authenticated;

create or replace function public.unsubscribe_push(p_client_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.push_subscriptions
  set is_active = false,
      updated_at = now()
  where client_token = btrim(coalesce(p_client_token, ''));

  get diagnostics v_updated = row_count;
  return jsonb_build_object('ok', true, 'updated', v_updated);
end;
$$;

revoke all on function public.unsubscribe_push(text) from public;
grant execute on function public.unsubscribe_push(text) to anon, authenticated;

create or replace function public.touch_push_last_seen(p_client_token text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.push_subscriptions
  set last_seen_at = now()
  where client_token = btrim(coalesce(p_client_token, ''))
    and is_active = true;
$$;

revoke all on function public.touch_push_last_seen(text) from public;
grant execute on function public.touch_push_last_seen(text) to anon, authenticated;

create or replace function public.track_push_click(
  p_campaign_id uuid,
  p_client_token text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub_id uuid;
begin
  if p_campaign_id is null then
    return;
  end if;

  update public.push_campaigns
  set click_count = click_count + 1
  where id = p_campaign_id;

  if nullif(btrim(coalesce(p_client_token, '')), '') is not null then
    select id into v_sub_id
    from public.push_subscriptions
    where client_token = btrim(p_client_token)
    limit 1;

    if v_sub_id is not null then
      update public.push_delivery_logs
      set clicked_at = coalesce(clicked_at, now())
      where campaign_id = p_campaign_id
        and subscription_id = v_sub_id;
    end if;
  end if;
end;
$$;

revoke all on function public.track_push_click(uuid, text) from public;
grant execute on function public.track_push_click(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. Admin RPCs (strictly guarded by public.is_admin())
-- ---------------------------------------------------------------------
create or replace function public.admin_get_push_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_active integer;
  v_total_subs integer;
  v_admin_devices integer;
  v_accepted integer;
  v_failed integer;
  v_clicks integer;
  v_scheduled integer;
  v_expired_cleaned integer;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بالوصول إلى بيانات الإشعارات';
  end if;

  select count(*)::integer into v_active from public.push_subscriptions where is_active = true;
  select count(*)::integer into v_total_subs from public.push_subscriptions;
  select count(*)::integer into v_admin_devices
    from public.push_subscriptions
    where is_active = true and is_admin_device = true and admin_user_id = auth.uid();

  select
    coalesce(sum(accepted_count), 0)::integer,
    coalesce(sum(failed_count), 0)::integer,
    coalesce(sum(click_count), 0)::integer,
    coalesce(sum(expired_cleaned_count), 0)::integer
  into v_accepted, v_failed, v_clicks, v_expired_cleaned
  from public.push_campaigns;

  select count(*)::integer into v_scheduled
  from public.push_campaigns
  where status = 'pending';

  return jsonb_build_object(
    'active_subscriptions', v_active,
    'total_subscriptions', v_total_subs,
    'admin_devices', v_admin_devices,
    'accepted_count', v_accepted,
    'failed_count', v_failed,
    'click_count', v_clicks,
    'scheduled_count', v_scheduled,
    'expired_cleaned_count', v_expired_cleaned
  );
end;
$$;

revoke all on function public.admin_get_push_overview() from public, anon;
grant execute on function public.admin_get_push_overview() to authenticated;

create or replace function public.admin_save_push_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pub_key text := nullif(btrim(coalesce(p_settings->>'vapid_public_key', '')), '');
  v_row public.push_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتعديل إعدادات الإشعارات';
  end if;

  update public.push_settings
  set weekly_enabled = coalesce((p_settings->>'weekly_enabled')::boolean, weekly_enabled),
      max_per_week = greatest(1, least(7, coalesce((p_settings->>'max_per_week')::integer, max_per_week))),
      quiet_start_hour = greatest(0, least(23, coalesce((p_settings->>'quiet_start_hour')::integer, quiet_start_hour))),
      quiet_end_hour = greatest(0, least(23, coalesce((p_settings->>'quiet_end_hour')::integer, quiet_end_hour))),
      thursday_enabled = coalesce((p_settings->>'thursday_enabled')::boolean, thursday_enabled),
      thursday_hour = greatest(0, least(23, coalesce((p_settings->>'thursday_hour')::integer, thursday_hour))),
      thursday_minute = greatest(0, least(59, coalesce((p_settings->>'thursday_minute')::integer, thursday_minute))),
      friday_enabled = coalesce((p_settings->>'friday_enabled')::boolean, friday_enabled),
      friday_hour = greatest(0, least(23, coalesce((p_settings->>'friday_hour')::integer, friday_hour))),
      friday_minute = greatest(0, least(59, coalesce((p_settings->>'friday_minute')::integer, friday_minute))),
      saturday_enabled = coalesce((p_settings->>'saturday_enabled')::boolean, saturday_enabled),
      saturday_hour = greatest(0, least(23, coalesce((p_settings->>'saturday_hour')::integer, saturday_hour))),
      saturday_minute = greatest(0, least(59, coalesce((p_settings->>'saturday_minute')::integer, saturday_minute))),
      weekstart_enabled = coalesce((p_settings->>'weekstart_enabled')::boolean, weekstart_enabled),
      weekstart_hour = greatest(0, least(23, coalesce((p_settings->>'weekstart_hour')::integer, weekstart_hour))),
      weekstart_minute = greatest(0, least(59, coalesce((p_settings->>'weekstart_minute')::integer, weekstart_minute))),
      inactivity_enabled = coalesce((p_settings->>'inactivity_enabled')::boolean, inactivity_enabled),
      inactivity_days = greatest(3, least(60, coalesce((p_settings->>'inactivity_days')::integer, inactivity_days))),
      vapid_public_key = case when p_settings ? 'vapid_public_key' then v_pub_key else vapid_public_key end,
      updated_by = auth.uid(),
      updated_at = now()
  where id = 1
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.admin_save_push_settings(jsonb) from public, anon;
grant execute on function public.admin_save_push_settings(jsonb) to authenticated;

create or replace function public.admin_schedule_push_campaign(
  p_title text,
  p_body text,
  p_target_url text default 'outing.html',
  p_category text default 'weekly',
  p_scheduled_for timestamptz default now(),
  p_template_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := left(btrim(coalesce(p_title, '')), 80);
  v_body text := left(btrim(coalesce(p_body, '')), 260);
  v_url text := public.sanitize_spotly_push_url(p_target_url);
  v_cat text := lower(btrim(coalesce(p_category, 'weekly')));
  v_when timestamptz := coalesce(p_scheduled_for, now());
  v_row public.push_campaigns%rowtype;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بإنشاء أو جدولة الإشعارات';
  end if;
  if v_title = '' or v_body = '' then
    raise exception 'العنوان ونص الإشعار مطلوبان';
  end if;
  if v_cat not in ('weekly', 'cafes', 'restaurants', 'planning', 'add_place', 'solo', 'comeback', 'custom') then
    v_cat := 'custom';
  end if;

  insert into public.push_campaigns (
    source,
    template_id,
    category,
    title,
    body,
    target_url,
    scheduled_for,
    expires_at,
    status,
    created_by
  )
  values (
    'scheduled',
    p_template_id,
    v_cat,
    v_title,
    v_body,
    v_url,
    v_when,
    v_when + interval '6 hours',
    'pending',
    auth.uid()
  )
  returning * into v_row;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.admin_schedule_push_campaign(text, text, text, text, timestamptz, uuid) from public, anon;
grant execute on function public.admin_schedule_push_campaign(text, text, text, text, timestamptz, uuid) to authenticated;

create or replace function public.admin_cancel_push_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بإلغاء الإشعار';
  end if;

  update public.push_campaigns
  set status = 'cancelled'
  where id = p_campaign_id
    and status = 'pending';

  get diagnostics v_updated = row_count;
  return jsonb_build_object('ok', v_updated > 0, 'updated', v_updated);
end;
$$;

revoke all on function public.admin_cancel_push_campaign(uuid) from public, anon;
grant execute on function public.admin_cancel_push_campaign(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 9. Explicit Table Grants (strict least privilege; RLS enforced)
-- ---------------------------------------------------------------------
revoke all on public.push_subscriptions from public, anon, authenticated;
grant all on public.push_settings, public.push_templates, public.push_subscriptions, public.push_campaigns, public.push_delivery_logs to service_role;
grant select, insert, update, delete on public.push_settings to authenticated;
grant select, insert, update, delete on public.push_templates to authenticated;
grant select, insert, update, delete on public.push_campaigns to authenticated;
grant select on public.push_delivery_logs to authenticated;
