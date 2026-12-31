-- =====================================================================
-- Spotly: Make phone number optional in place submissions
-- Safe to run multiple times in Supabase SQL Editor.
-- =====================================================================

alter table public.place_submissions
  alter column phone drop not null;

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
  v_phone text := nullif(nullif(left(btrim(coalesce(p_phone, '')), 30), ''), '-');
  v_website text := nullif(left(btrim(coalesce(p_website, '')), 300), '');
  v_hours text := nullif(left(btrim(coalesce(p_opening_hours, '')), 200), '');
  v_images text[];
  v_hash text;
  v_tracking text;
  v_id uuid;
  v_created timestamptz;
begin
  if v_name_ar = '' or v_address = '' or v_gov_id = '' or v_area_id = '' then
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
    client_hash,
    submitted_by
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
    v_hash,
    auth.uid()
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
