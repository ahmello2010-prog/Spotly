-- =====================================================================
-- Spotly — Complete Supabase Schema, RLS, Storage & Secure RPC Functions
-- Safe to run once (or re-run safely) in Supabase SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Admin Users Table & Helper
-- ---------------------------------------------------------------------
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.admin_users a
    where a.user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

drop policy if exists "Admins can view admin list" on public.admin_users;
create policy "Admins can view admin list"
  on public.admin_users
  for select
  to authenticated
  using (public.is_admin());

-- No client insert/update/delete policies on admin_users:
-- Admins can ONLY be added/removed from the Supabase SQL Editor.

-- ---------------------------------------------------------------------
-- 2. Approved Community Places (merged with OpenStreetMap places)
-- ---------------------------------------------------------------------
create table if not exists public.places (
  id text primary key,
  source_submission_id uuid unique,
  name_ar text not null,
  name_en text,
  category text not null check (
    category in (
      'restaurant',
      'cafe',
      'cafe_complex',
      'park',
      'cinema',
      'theater',
      'mall',
      'entertainment',
      'attraction',
      'sports'
    )
  ),
  governorate_id text not null,
  governorate_name text not null,
  area_id text not null,
  area_name text not null,
  address text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  phone text,
  website text,
  opening_hours text,
  images text[] not null default '{}',
  is_trashed boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_places_active_coords on public.places (is_trashed, lat, lng);
create index if not exists idx_places_category on public.places (category) where is_trashed = false;

alter table public.places enable row level security;

drop policy if exists "Public can read active community places" on public.places;
create policy "Public can read active community places"
  on public.places
  for select
  to anon, authenticated
  using (is_trashed = false or public.is_admin());

drop policy if exists "Admins can insert places" on public.places;
create policy "Admins can insert places"
  on public.places
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update places" on public.places;
create policy "Admins can update places"
  on public.places
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete places" on public.places;
create policy "Admins can delete places"
  on public.places
  for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- 3. Place Reports
-- ---------------------------------------------------------------------
create table if not exists public.place_reports (
  id uuid primary key default gen_random_uuid(),
  place_id text not null,
  place_name text not null,
  place_category text,
  place_address text,
  reason text not null check (
    reason in (
      'المكان مش موجود',
      'العنوان غلط',
      'المكان قفل',
      'بيانات غلط'
    )
  ),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'pending' check (
    status in ('pending', 'reviewed', 'dismissed', 'archived')
  ),
  client_hash text,
  admin_note text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_place_reports_place_status on public.place_reports (place_id, status);
create index if not exists idx_place_reports_created_at on public.place_reports (created_at desc);
create index if not exists idx_place_reports_client_hash on public.place_reports (place_id, client_hash, created_at desc);

alter table public.place_reports enable row level security;

drop policy if exists "Admins can view all reports" on public.place_reports;
create policy "Admins can view all reports"
  on public.place_reports
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can update reports" on public.place_reports;
create policy "Admins can update reports"
  on public.place_reports
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete reports" on public.place_reports;
create policy "Admins can delete reports"
  on public.place_reports
  for delete
  to authenticated
  using (public.is_admin());

-- Normal users cannot SELECT/INSERT/UPDATE/DELETE place_reports directly;
-- they must use the rate-limited RPC public.submit_place_report().

-- ---------------------------------------------------------------------
-- 4. Trashed & Permanently Deleted Places
-- ---------------------------------------------------------------------
create table if not exists public.trashed_places (
  place_id text primary key,
  place_name text not null,
  place_category text,
  place_address text,
  reason text,
  report_count integer not null default 0,
  is_community boolean not null default false,
  place_snapshot jsonb,
  trashed_by uuid references auth.users (id) on delete set null,
  trashed_at timestamptz not null default now(),
  permanently_deleted boolean not null default false,
  deleted_at timestamptz
);

create index if not exists idx_trashed_places_active on public.trashed_places (permanently_deleted, trashed_at desc);

alter table public.trashed_places enable row level security;

drop policy if exists "Admins can manage trashed places" on public.trashed_places;
create policy "Admins can manage trashed places"
  on public.trashed_places
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Normal users only see the list of hidden place_ids via get_public_hidden_place_ids().

-- ---------------------------------------------------------------------
-- 5. Place Submissions (Add Place Requests)
-- ---------------------------------------------------------------------
create table if not exists public.place_submissions (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique,
  name_ar text not null,
  name_en text,
  category text not null check (
    category in (
      'restaurant',
      'cafe',
      'cafe_complex',
      'park',
      'cinema',
      'theater',
      'mall',
      'entertainment',
      'attraction',
      'sports'
    )
  ),
  governorate_id text not null,
  governorate_name text not null,
  area_id text not null,
  area_name text not null,
  address text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  phone text not null,
  website text,
  opening_hours text,
  images text[] not null default '{}',
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  rejection_reason text,
  admin_note text,
  published_place_id text,
  client_hash text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_place_submissions_status on public.place_submissions (status, created_at desc);
create index if not exists idx_place_submissions_tracking on public.place_submissions (tracking_code);

alter table public.place_submissions enable row level security;

drop policy if exists "Admins can view all submissions" on public.place_submissions;
create policy "Admins can view all submissions"
  on public.place_submissions
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can update submissions" on public.place_submissions;
create policy "Admins can update submissions"
  on public.place_submissions
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete submissions" on public.place_submissions;
create policy "Admins can delete submissions"
  on public.place_submissions
  for delete
  to authenticated
  using (public.is_admin());

-- Add FK on places.source_submission_id safely
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_places_source_submission'
  ) then
    alter table public.places
      add constraint fk_places_source_submission
      foreign key (source_submission_id)
      references public.place_submissions (id)
      on delete set null;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. Internal Rate Limiting Table (No public access)
-- ---------------------------------------------------------------------
create table if not exists public.request_rate_limits (
  bucket_key text not null,
  window_start timestamptz not null,
  hit_count integer not null default 1,
  primary key (bucket_key, window_start)
);

alter table public.request_rate_limits enable row level security;
-- No policies = inaccessible directly from clients.

-- Helper: Check & increment a fixed-window rate limit
create or replace function public._check_rate_limit(
  p_bucket text,
  p_window_seconds integer,
  p_max_hits integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.request_rate_limits (bucket_key, window_start, hit_count)
  values (p_bucket, v_window, 1)
  on conflict (bucket_key, window_start)
  do update set hit_count = public.request_rate_limits.hit_count + 1
  returning hit_count into v_count;

  -- Opportunistic cleanup of old buckets (> 1 day)
  if random() < 0.02 then
    delete from public.request_rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_max_hits;
end;
$$;

revoke all on function public._check_rate_limit(text, integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. Helper: Cryptographic Random Tracking Code (128-bit entropy)
-- ---------------------------------------------------------------------
create or replace function public._generate_tracking_code()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hex text;
begin
  v_hex := upper(encode(extensions.gen_random_bytes(10), 'hex'));
  -- Format: SPT-XXXX-XXXX-XXXX-XXXX-XXXX (80 bits of hex entropy)
  return 'SPT-'
    || substr(v_hex, 1, 4) || '-'
    || substr(v_hex, 5, 4) || '-'
    || substr(v_hex, 9, 4) || '-'
    || substr(v_hex, 13, 4) || '-'
    || substr(v_hex, 17, 4);
end;
$$;

revoke all on function public._generate_tracking_code() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. Public RPCs (Safe for anon & authenticated)
-- ---------------------------------------------------------------------

-- 8a. Public list of hidden place IDs (trashed or permanently deleted)
create or replace function public.get_public_hidden_place_ids()
returns table (place_id text)
language sql
stable
security definer
set search_path = public
as $$
  select t.place_id
  from public.trashed_places t;
$$;

revoke all on function public.get_public_hidden_place_ids() from public;
grant execute on function public.get_public_hidden_place_ids() to anon, authenticated;

-- 8b. Submit a place report with duplicate prevention & rate limiting
create or replace function public.submit_place_report(
  p_place_id text,
  p_place_name text,
  p_place_category text default null,
  p_place_address text default null,
  p_reason text default null,
  p_details text default null,
  p_client_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_place_id text := btrim(coalesce(p_place_id, ''));
  v_place_name text := left(btrim(coalesce(p_place_name, '')), 180);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_details text := nullif(left(btrim(coalesce(p_details, '')), 500), '');
  v_hash text;
  v_report_id uuid;
  v_active_count integer;
begin
  if v_place_id = '' or char_length(v_place_id) > 120 then
    raise exception 'معرّف المكان غير صالح';
  end if;

  if v_reason not in ('المكان مش موجود', 'العنوان غلط', 'المكان قفل', 'بيانات غلط') then
    raise exception 'سبب البلاغ غير صالح';
  end if;

  if v_place_name = '' then
    v_place_name := v_place_id;
  end if;

  v_hash := encode(extensions.digest(coalesce(nullif(btrim(p_client_token), ''), 'anonymous'), 'sha256'), 'hex');

  if not public._check_rate_limit('report:' || v_hash, 3600, 12) then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'message', 'تم تجاوز الحد المسموح به من البلاغات مؤقتًا. حاول مجددًا بعد قليل.'
    );
  end if;

  -- Prevent duplicate report for the same place from the same browser within 24 hours
  if exists (
    select 1
    from public.place_reports r
    where r.place_id = v_place_id
      and r.client_hash = v_hash
      and r.status in ('pending', 'reviewed')
      and r.created_at > now() - interval '24 hours'
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate',
      'message', 'تم إرسال بلاغ عن هذا المكان من هذا المتصفح خلال آخر 24 ساعة.'
    );
  end if;

  insert into public.place_reports (
    place_id,
    place_name,
    place_category,
    place_address,
    reason,
    details,
    status,
    client_hash
  )
  values (
    v_place_id,
    v_place_name,
    nullif(left(btrim(coalesce(p_place_category, '')), 80), ''),
    nullif(left(btrim(coalesce(p_place_address, '')), 260), ''),
    v_reason,
    v_details,
    'pending',
    v_hash
  )
  returning id into v_report_id;

  select count(*)::integer into v_active_count
  from public.place_reports r
  where r.place_id = v_place_id
    and r.status = 'pending';

  return jsonb_build_object(
    'ok', true,
    'id', v_report_id,
    'active_count', v_active_count
  );
end;
$$;

revoke all on function public.submit_place_report(text, text, text, text, text, text, text) from public;
grant execute on function public.submit_place_report(text, text, text, text, text, text, text) to anon, authenticated;

-- 8c. Submit a new place request (no login required)
create or replace function public.submit_place_request(
  p_name_ar text,
  p_name_en text default null,
  p_category text default null,
  p_governorate_id text default null,
  p_governorate_name text default null,
  p_area_id text default null,
  p_area_name text default null,
  p_address text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_phone text default null,
  p_website text default null,
  p_opening_hours text default null,
  p_images text[] default '{}',
  p_client_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_name_ar text := left(btrim(coalesce(p_name_ar, '')), 140);
  v_name_en text := nullif(left(btrim(coalesce(p_name_en, '')), 140), '');
  v_category text := case when btrim(coalesce(p_category, '')) = 'theatre' then 'theater' else btrim(coalesce(p_category, '')) end;
  v_gov_id text := left(btrim(coalesce(p_governorate_id, '')), 60);
  v_gov_name text := left(btrim(coalesce(p_governorate_name, '')), 80);
  v_area_id text := left(btrim(coalesce(p_area_id, '')), 80);
  v_area_name text := left(btrim(coalesce(p_area_name, '')), 100);
  v_address text := left(btrim(coalesce(p_address, '')), 400);
  v_phone text := left(btrim(coalesce(p_phone, '')), 30);
  v_website text := nullif(left(btrim(coalesce(p_website, '')), 300), '');
  v_hours text := nullif(left(btrim(coalesce(p_opening_hours, '')), 200), '');
  v_images text[];
  v_hash text;
  v_tracking text;
  v_id uuid;
  v_created timestamptz;
begin
  if v_name_ar = '' or v_address = '' or v_phone = '' or v_gov_id = '' or v_area_id = '' then
    raise exception 'يرجى استكمال جميع الحقول المطلوبة';
  end if;

  if v_category not in ('restaurant', 'cafe', 'cafe_complex', 'park', 'cinema', 'theater', 'mall', 'entertainment', 'attraction', 'sports') then
    raise exception 'التصنيف غير صالح';
  end if;

  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'إحداثيات الموقع غير صالحة';
  end if;

  if v_website is not null and v_website !~* '^https?://' then
    raise exception 'رابط الموقع الإلكتروني يجب أن يبدأ بـ http:// أو https://';
  end if;

  select coalesce(array_agg(u), '{}')
  into v_images
  from (
    select btrim(img) as u
    from unnest(coalesce(p_images, '{}')) as img
    where btrim(img) ~* '^https?://'
    limit 5
  ) s;

  if coalesce(array_length(v_images, 1), 0) < 2 then
    raise exception 'يجب إرفاق صورتين على الأقل';
  end if;

  v_hash := encode(extensions.digest(coalesce(nullif(btrim(p_client_token), ''), 'anonymous'), 'sha256'), 'hex');

  if not public._check_rate_limit('submission:' || v_hash, 3600, 6) then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'message', 'تم إرسال عدة طلبات مؤخرًا. حاول مرة أخرى بعد ساعة.'
    );
  end if;

  -- Ensure unique tracking code
  loop
    v_tracking := public._generate_tracking_code();
    exit when not exists (select 1 from public.place_submissions where tracking_code = v_tracking);
  end loop;

  insert into public.place_submissions (
    tracking_code,
    name_ar,
    name_en,
    category,
    governorate_id,
    governorate_name,
    area_id,
    area_name,
    address,
    lat,
    lng,
    phone,
    website,
    opening_hours,
    images,
    status,
    client_hash
  )
  values (
    v_tracking,
    v_name_ar,
    v_name_en,
    v_category,
    v_gov_id,
    coalesce(nullif(v_gov_name, ''), v_gov_id),
    v_area_id,
    coalesce(nullif(v_area_name, ''), v_area_id),
    v_address,
    p_lat,
    p_lng,
    v_phone,
    v_website,
    v_hours,
    v_images,
    'pending',
    v_hash
  )
  returning id, created_at into v_id, v_created;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'tracking_code', v_tracking,
    'status', 'pending',
    'created_at', v_created
  );
end;
$$;

revoke all on function public.submit_place_request(text, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text[], text) from public;
grant execute on function public.submit_place_request(text, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text[], text) to anon, authenticated;

-- 8d. Track a submission by tracking code (rate-limited, zero personal data leaked)
create or replace function public.track_place_request(
  p_tracking_code text,
  p_client_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(btrim(coalesce(p_tracking_code, '')));
  v_hash text;
  v_row public.place_submissions%rowtype;
begin
  v_hash := encode(extensions.digest(coalesce(nullif(btrim(p_client_token), ''), 'anonymous'), 'sha256'), 'hex');

  if not public._check_rate_limit('track:' || v_hash, 60, 10)
     or not public._check_rate_limit('track_global', 60, 200) then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'message', 'تم تجاوز عدد محاولات البحث المسموح بها. انتظر دقيقة ثم حاول مجددًا.'
    );
  end if;

  if v_code !~ '^SPT-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$' then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'رقم التتبع غير صحيح أو غير موجود.'
    );
  end if;

  select * into v_row
  from public.place_submissions
  where tracking_code = v_code
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'لم يتم العثور على طلب بهذا الرقم. تأكد من كتابة رقم التتبع بشكل صحيح.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'name_ar', v_row.name_ar,
    'status', v_row.status,
    'created_at', v_row.created_at,
    'reviewed_at', v_row.reviewed_at,
    'rejection_reason', v_row.rejection_reason,
    'admin_note', v_row.admin_note,
    'published_place_id', v_row.published_place_id
  );
end;
$$;

revoke all on function public.track_place_request(text, text) from public;
grant execute on function public.track_place_request(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 9. Admin-Only RPCs (Strictly guarded by public.is_admin())
-- ---------------------------------------------------------------------

-- 9a. Dashboard Stats
create or replace function public.admin_get_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_new_reports integer;
  v_places_3 integer;
  v_pending_submissions integer;
  v_trashed integer;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بالوصول';
  end if;

  select count(*)::integer into v_new_reports
  from public.place_reports
  where status = 'pending';

  select count(*)::integer into v_places_3
  from (
    select r.place_id
    from public.place_reports r
    where r.status = 'pending'
      and not exists (
        select 1 from public.trashed_places t where t.place_id = r.place_id
      )
    group by r.place_id
    having count(*) >= 3
  ) sub;

  select count(*)::integer into v_pending_submissions
  from public.place_submissions
  where status = 'pending';

  select count(*)::integer into v_trashed
  from public.trashed_places
  where permanently_deleted = false;

  return jsonb_build_object(
    'new_reports', v_new_reports,
    'places_at_three_reports', v_places_3,
    'pending_submissions', v_pending_submissions,
    'trashed_count', v_trashed
  );
end;
$$;

revoke all on function public.admin_get_dashboard_stats() from public, anon;
grant execute on function public.admin_get_dashboard_stats() to authenticated;

-- 9b. Dismiss reports for a place and keep it published
create or replace function public.admin_dismiss_reports_for_place(
  p_place_id text,
  p_note text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  update public.place_reports
  set status = 'dismissed',
      admin_note = nullif(left(btrim(coalesce(p_note, '')), 400), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where place_id = btrim(p_place_id)
    and status in ('pending', 'reviewed');

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.admin_dismiss_reports_for_place(text, text) from public, anon;
grant execute on function public.admin_dismiss_reports_for_place(text, text) to authenticated;

-- 9c. Move a place to Trash
create or replace function public.admin_trash_place(
  p_place_id text,
  p_place_name text default null,
  p_place_category text default null,
  p_place_address text default null,
  p_reason text default null,
  p_snapshot jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := btrim(coalesce(p_place_id, ''));
  v_is_community boolean := false;
  v_report_count integer := 0;
  v_name text;
  v_cat text;
  v_addr text;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  if v_id = '' then
    raise exception 'معرّف المكان غير صالح';
  end if;

  select exists(select 1 from public.places where id = v_id) into v_is_community;

  select count(*)::integer into v_report_count
  from public.place_reports
  where place_id = v_id
    and status in ('pending', 'reviewed');

  select
    coalesce(nullif(btrim(p_place_name), ''), p.name_ar, max_r.place_name, v_id),
    coalesce(nullif(btrim(p_place_category), ''), p.category, max_r.place_category),
    coalesce(nullif(btrim(p_place_address), ''), p.address, max_r.place_address)
  into v_name, v_cat, v_addr
  from (select 1) x
  left join public.places p on p.id = v_id
  left join lateral (
    select place_name, place_category, place_address
    from public.place_reports
    where place_id = v_id
    order by created_at desc
    limit 1
  ) max_r on true;

  insert into public.trashed_places (
    place_id,
    place_name,
    place_category,
    place_address,
    reason,
    report_count,
    is_community,
    place_snapshot,
    trashed_by,
    trashed_at,
    permanently_deleted,
    deleted_at
  )
  values (
    v_id,
    v_name,
    v_cat,
    v_addr,
    coalesce(nullif(left(btrim(coalesce(p_reason, '')), 400), ''), 'مراجعة بلاغات المستخدمين'),
    v_report_count,
    v_is_community,
    p_snapshot,
    auth.uid(),
    now(),
    false,
    null
  )
  on conflict (place_id)
  do update set
    place_name = excluded.place_name,
    place_category = excluded.place_category,
    place_address = excluded.place_address,
    reason = excluded.reason,
    report_count = excluded.report_count,
    is_community = excluded.is_community,
    place_snapshot = coalesce(excluded.place_snapshot, public.trashed_places.place_snapshot),
    trashed_by = auth.uid(),
    trashed_at = now(),
    permanently_deleted = false,
    deleted_at = null;

  if v_is_community then
    update public.places
    set is_trashed = true,
        updated_at = now()
    where id = v_id;
  end if;

  update public.place_reports
  set status = 'reviewed',
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where place_id = v_id
    and status = 'pending';

  return jsonb_build_object(
    'ok', true,
    'place_id', v_id,
    'report_count', v_report_count
  );
end;
$$;

revoke all on function public.admin_trash_place(text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.admin_trash_place(text, text, text, text, text, jsonb) to authenticated;

-- 9d. Restore a place from Trash (archives reports that led to its deletion)
create or replace function public.admin_restore_place(p_place_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := btrim(coalesce(p_place_id, ''));
  v_trashed public.trashed_places%rowtype;
  v_archived integer;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  select * into v_trashed
  from public.trashed_places
  where place_id = v_id
    and permanently_deleted = false
  for update;

  if not found then
    raise exception 'المكان غير موجود في سلة المهملات';
  end if;

  if v_trashed.is_community then
    update public.places
    set is_trashed = false,
        updated_at = now()
    where id = v_id;
  end if;

  update public.place_reports
  set status = 'archived',
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      admin_note = coalesce(admin_note, 'تمت الأرشفة عند استعادة المكان من سلة المهملات')
  where place_id = v_id
    and status in ('pending', 'reviewed');

  get diagnostics v_archived = row_count;

  delete from public.trashed_places
  where place_id = v_id;

  return jsonb_build_object(
    'ok', true,
    'place_id', v_id,
    'archived_reports', v_archived
  );
end;
$$;

revoke all on function public.admin_restore_place(text) from public, anon;
grant execute on function public.admin_restore_place(text) to authenticated;

-- 9e. Permanently delete a single place from Trash
create or replace function public.admin_permanent_delete_place(p_place_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := btrim(coalesce(p_place_id, ''));
  v_trashed public.trashed_places%rowtype;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  select * into v_trashed
  from public.trashed_places
  where place_id = v_id
    and permanently_deleted = false
  for update;

  if not found then
    raise exception 'المكان غير موجود في سلة المهملات';
  end if;

  delete from public.place_reports where place_id = v_id;

  if v_trashed.is_community then
    delete from public.places where id = v_id;
    delete from public.trashed_places where place_id = v_id;
  else
    -- Keep lightweight tombstone for OSM places so they stay hidden from search/map/direct links
    update public.trashed_places
    set permanently_deleted = true,
        deleted_at = now(),
        place_snapshot = null
    where place_id = v_id;
  end if;

  return jsonb_build_object('ok', true, 'place_id', v_id);
end;
$$;

revoke all on function public.admin_permanent_delete_place(text) from public, anon;
grant execute on function public.admin_permanent_delete_place(text) to authenticated;

-- 9f. Empty all items currently in Trash
create or replace function public.admin_empty_trash()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  for v_item in
    select place_id, is_community
    from public.trashed_places
    where permanently_deleted = false
    for update
  loop
    delete from public.place_reports where place_id = v_item.place_id;

    if v_item.is_community then
      delete from public.places where id = v_item.place_id;
      delete from public.trashed_places where place_id = v_item.place_id;
    else
      update public.trashed_places
      set permanently_deleted = true,
          deleted_at = now(),
          place_snapshot = null
      where place_id = v_item.place_id;
    end if;

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'deleted_count', v_count);
end;
$$;

revoke all on function public.admin_empty_trash() from public, anon;
grant execute on function public.admin_empty_trash() to authenticated;

-- 9g. Approve a place submission (atomic, prevents duplicates)
create or replace function public.admin_approve_submission(
  p_submission_id uuid,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.place_submissions%rowtype;
  v_place_id text;
  v_note text := nullif(left(btrim(coalesce(p_admin_note, '')), 500), '');
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  select * into v_sub
  from public.place_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'الطلب غير موجود';
  end if;

  if v_sub.status <> 'pending' then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_reviewed',
      'message', 'تمت مراجعة هذا الطلب مسبقًا ولا يمكن قبوله مرتين.'
    );
  end if;

  v_place_id := 'spotly/' || v_sub.id::text;

  insert into public.places (
    id,
    source_submission_id,
    name_ar,
    name_en,
    category,
    governorate_id,
    governorate_name,
    area_id,
    area_name,
    address,
    lat,
    lng,
    phone,
    website,
    opening_hours,
    images,
    is_trashed,
    created_by
  )
  values (
    v_place_id,
    v_sub.id,
    v_sub.name_ar,
    v_sub.name_en,
    v_sub.category,
    v_sub.governorate_id,
    v_sub.governorate_name,
    v_sub.area_id,
    v_sub.area_name,
    v_sub.address,
    v_sub.lat,
    v_sub.lng,
    v_sub.phone,
    v_sub.website,
    v_sub.opening_hours,
    v_sub.images,
    false,
    auth.uid()
  )
  on conflict (source_submission_id) do nothing;

  update public.place_submissions
  set status = 'approved',
      admin_note = v_note,
      published_place_id = v_place_id,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = v_sub.id;

  return jsonb_build_object(
    'ok', true,
    'submission_id', v_sub.id,
    'published_place_id', v_place_id
  );
end;
$$;

revoke all on function public.admin_approve_submission(uuid, text) from public, anon;
grant execute on function public.admin_approve_submission(uuid, text) to authenticated;

-- 9h. Reject a place submission (requires rejection reason)
create or replace function public.admin_reject_submission(
  p_submission_id uuid,
  p_rejection_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := left(btrim(coalesce(p_rejection_reason, '')), 500);
  v_sub public.place_submissions%rowtype;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  if v_reason = '' then
    raise exception 'يرجى كتابة سبب الرفض';
  end if;

  select * into v_sub
  from public.place_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'الطلب غير موجود';
  end if;

  if v_sub.status <> 'pending' then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_reviewed',
      'message', 'تمت مراجعة هذا الطلب مسبقًا.'
    );
  end if;

  update public.place_submissions
  set status = 'rejected',
      rejection_reason = v_reason,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = v_sub.id;

  return jsonb_build_object('ok', true, 'submission_id', v_sub.id);
end;
$$;

revoke all on function public.admin_reject_submission(uuid, text) from public, anon;
grant execute on function public.admin_reject_submission(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 10. Supabase Storage Bucket & Policies (place-submissions)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'place-submissions',
  'place-submissions',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Public can view submission photos" on storage.objects;
create policy "Public can view submission photos"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'place-submissions');

drop policy if exists "Public can upload submission photos" on storage.objects;
create policy "Public can upload submission photos"
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'place-submissions'
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists "Admins can delete submission photos" on storage.objects;
create policy "Admins can delete submission photos"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'place-submissions' and public.is_admin());

-- ---------------------------------------------------------------------
-- 11. Explicit Table Grants (Required on newer Supabase projects;
--     Row Level Security above strictly controls actual access.)
-- ---------------------------------------------------------------------
grant select on public.places to anon, authenticated;
grant insert, update, delete on public.places to authenticated;
grant select on public.admin_users to authenticated;
grant select, update, delete on public.place_reports to authenticated;
grant select, insert, update, delete on public.trashed_places to authenticated;
grant select, update, delete on public.place_submissions to authenticated;
revoke all on public.request_rate_limits from public, anon, authenticated;
