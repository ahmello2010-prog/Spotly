-- =====================================================================
-- Spotly — Phase 6: Nationwide 4-Spot Daily Challenges (24h Lock),
-- Photo/Video Community Uploads, Post XP + First Post Badge,
-- & Personalized Monthly Recap Push Notifications
-- Safe additive migration: run in Supabase SQL Editor after 01..05
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Expand Nationwide Mystery Challenges Pool Across Egypt
-- ---------------------------------------------------------------------
insert into public.challenges (
  id, title, mystery_description, hints, category, area_name, governorate_name,
  difficulty, xp_reward, is_hidden_spot, revealed_place_id, revealed_place_name, revealed_address, revealed_lat, revealed_lng
)
values
  (
    '11111111-1111-4111-8111-111111111105',
    'تراس أثري وسط القاهرة الفاطمية',
    'إطلالة مفتوحة على المآذن والقباب التاريخية وقت العصر، مثالية لصور مختلفـة وأجواء هادئة بعيدًا عن صخب الشارع.',
    array['بالقرب من شارع المعز', 'منظر بانورامي للمآذن', 'أجواء تراثية مميزة وقت الغروب'],
    'attraction', 'الحسين والجمالية', 'القاهرة', 'medium', 100, true,
    'curated/azhar-panoramic-view', 'مطل القباب التاريخي — القاهرة الفاطمية', 'حي الجمالية، القاهرة', 30.0478, 31.2622
  ),
  (
    '11111111-1111-4111-8111-111111111106',
    'ركن قهوة وكتب على الطراز القديم في وسط البلد',
    'ممر داخلي هادئ يأخذك لأجواء القاهرة في الخمسينات، إضاءة دافئة وموسيقى خفيفة لقعدة طويلة.',
    array['متفرع من شارع طلعت حرب', 'ديكور كلاسيكي قديم', 'يناسب القراءة أو العمل'],
    'cafe', 'وسط البلد', 'القاهرة', 'easy', 100, true,
    'curated/downtown-vintage-passage', 'ممر القهوة الكلاسيكي — وسط البلد', 'وسط البلد، القاهرة', 30.0462, 31.2395
  ),
  (
    '11111111-1111-4111-8111-111111111107',
    'زاوية هادئة أمام أهرامات الجيزة وقت الشروق',
    'نقطة خارج المسارات المزدحمة تمنحك خلفية مفتوحة للأهرامات مع إفطار أو مشروب صباحي.',
    array['في منطقة نزلة السمان / هضبة الأهرام', 'أفضل وقت للزيارة الصبح بدري', 'مناسبة جدًا للتصوير'],
    'attraction', 'الهرم', 'الجيزة', 'hard', 100, true,
    'curated/giza-sunrise-terrace', 'إطلالة شروق الأهرامات — الجيزة', 'منطقة الأهرامات، الجيزة', 29.9792, 31.1342
  ),
  (
    '11111111-1111-4111-8111-111111111108',
    'ممشى ومرفأ معديات بورسعيد التراثي',
    'تمشية بحرية أمام السفن العابرة للقناة مع هوا نقي وأكشاك مشروبات سريعة على الرصيف.',
    array['على ضفاف قناة السويس', 'تشاهد منه السفن والمعديات', 'أجواء مسائية مبهجة'],
    'park', 'حي الشرق', 'بورسعيد', 'easy', 100, true,
    'curated/portsaid-ferry-corniche', 'ممشى المعدية والكورنيش — بورسعيد', 'شارع فلسطين، حي الشرق، بورسعيد', 31.2653, 32.3019
  ),
  (
    '11111111-1111-4111-8111-111111111109',
    'قعدة نيلية بين الشجر في المنصورة',
    'زاوية خضراء مطلة مباشرة على فرع دمياط، ممتازة لتغيير الجو وقت المغرب.',
    array['على كورنيش النيل بالمنصورة', 'جلسات مفتوحة أمام المياه', 'مثالية لشلة أصحاب أو خروجة هادية'],
    'cafe', 'المشاية السفلية', 'الدقهلية', 'easy', 100, true,
    'curated/mansoura-nile-lounge', 'استراحة النيل الخضراء — المنصورة', 'المشاية السفلية، المنصورة، الدقهلية', 31.0409, 31.3785
  ),
  (
    '11111111-1111-4111-8111-111111111110',
    'شاطئ بحيرة قارون وسحر الهدوء في الفيوم',
    'مكان طبيعي مفتوح بعيد عن زحمة المدينة، يجمع بين المياه والصحراء وأجواء التخييم الخفيف.',
    array['أمام بحيرة قارون', 'قرية تونس أو ضفاف البحيرة', 'مناسب للغروب والتصوير'],
    'park', 'تونس وبحيرة قارون', 'الفيوم', 'medium', 100, true,
    'curated/fayoum-tunis-shore', 'ضفاف بحيرة قارون — قرية تونس', 'قرية تونس، الفيوم', 29.3924, 30.4912
  ),
  (
    '11111111-1111-4111-8111-111111111111',
    'غروب الفلوكة على النيل في أسوان',
    'زاوية ساحرة أمام الجزر النيلية والصخور الجرانيتية مع شاي بالنعناع على الصوت الهادي للمياه.',
    array['على كورنيش أسوان القديم', 'أمام جزيرة الفنتين', 'مشهد غروب لا يُنسى'],
    'attraction', 'الكورنيش', 'أسوان', 'medium', 100, true,
    'curated/aswan-elephantine-view', 'مطل جزيرة الفنتين — أسوان', 'كورنيش النيل، أسوان', 24.0889, 32.8998
  ),
  (
    '11111111-1111-4111-8111-111111111112',
    'ممشى نمرة 6 الأخضر في الإسماعيلية',
    'شارع وممشى محاط بالأشجار القديمة وأجواء هادئة تطل على قناة السويس.',
    array['حي نمرة 6 الهادئ', 'أشجار كثيفة ومساحات مشي', 'قريب من بحيرة التمساح'],
    'park', 'نمرة 6', 'الإسماعيلية', 'easy', 100, true,
    'curated/ismailia-nomra6-walk', 'ممشى نمرة 6 الأخضر — الإسماعيلية', 'حي نمرة 6، الإسماعيلية', 30.5852, 32.2654
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 2. User 24-Hour Mystery Challenge Batches (4 Places Nationwide per Day)
-- ---------------------------------------------------------------------
create table if not exists public.user_challenge_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  challenge_ids uuid[] not null,
  chosen_challenge_id uuid references public.challenges (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'chosen', 'completed')),
  completion_post_id uuid references public.posts (id) on delete set null,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  chosen_at timestamptz,
  completed_at timestamptz
);

create index if not exists idx_user_challenge_batches_user on public.user_challenge_batches (user_id, activated_at desc);

alter table public.user_challenge_batches enable row level security;

drop policy if exists "Users read own challenge batches" on public.user_challenge_batches;
create policy "Users read own challenge batches"
  on public.user_challenge_batches
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Helper to build the safe payload for a batch (revealing ONLY chosen_challenge_id)
create or replace function public._format_mystery_batch(p_batch public.user_challenge_batches)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_batch.id,
    'status', p_batch.status,
    'chosen_challenge_id', p_batch.chosen_challenge_id,
    'completion_post_id', p_batch.completion_post_id,
    'activated_at', p_batch.activated_at,
    'expires_at', p_batch.expires_at,
    'retry_after_hours', greatest(1, ceil(extract(epoch from (p_batch.expires_at - now())) / 3600.0)::integer),
    'challenges', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', c.id,
            'title', c.title,
            'mystery_description', c.mystery_description,
            'hints', c.hints,
            'category', c.category,
            'area_name', c.area_name,
            'governorate_name', c.governorate_name,
            'difficulty', c.difficulty,
            'xp_reward', 100,
            'is_chosen', (p_batch.chosen_challenge_id = c.id),
            'is_locked', (p_batch.chosen_challenge_id is not null and p_batch.chosen_challenge_id <> c.id),
            'is_completed', (p_batch.status = 'completed' and p_batch.chosen_challenge_id = c.id),
            'revealed', case
              when p_batch.chosen_challenge_id = c.id then jsonb_build_object(
                'place_id', c.revealed_place_id,
                'place_name', c.revealed_place_name,
                'address', c.revealed_address,
                'lat', c.revealed_lat,
                'lng', c.revealed_lng
              )
              else null
            end
          )
          order by array_position(p_batch.challenge_ids, c.id)
        )
        from public.challenges c
        where c.id = any(p_batch.challenge_ids)
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public._format_mystery_batch(public.user_challenge_batches) from public, anon, authenticated;

-- Get current user's active 24h batch (or cooldown info)
create or replace function public.get_mystery_challenge_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.user_challenge_batches%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object(
      'authenticated', false,
      'can_activate', true,
      'retry_after_hours', 0,
      'active_batch', null
    );
  end if;

  select * into v_batch
  from public.user_challenge_batches
  where user_id = v_uid
    and expires_at > now()
  order by activated_at desc
  limit 1;

  if not found then
    return jsonb_build_object(
      'authenticated', true,
      'can_activate', true,
      'retry_after_hours', 0,
      'active_batch', null
    );
  end if;

  return jsonb_build_object(
    'authenticated', true,
    'can_activate', false,
    'retry_after_hours', greatest(1, ceil(extract(epoch from (v_batch.expires_at - now())) / 3600.0)::integer),
    'active_batch', public._format_mystery_batch(v_batch)
  );
end;
$$;

revoke all on function public.get_mystery_challenge_state() from public;
grant execute on function public.get_mystery_challenge_state() to anon, authenticated;

-- Activate a fresh 4-place batch across Egypt (only once every 24 hours)
create or replace function public.activate_mystery_batch()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.user_challenge_batches%rowtype;
  v_prev_ids uuid[] := '{}';
  v_picked uuid[];
  v_created public.user_challenge_batches%rowtype;
  v_hours integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'سجّل دخولك أولًا لتفعيل تحدي الأماكن الغامضة.');
  end if;

  select * into v_existing
  from public.user_challenge_batches
  where user_id = v_uid
    and expires_at > now()
  order by activated_at desc
  limit 1;

  if found then
    v_hours := greatest(1, ceil(extract(epoch from (v_existing.expires_at - now())) / 3600.0)::integer);
    return jsonb_build_object(
      'ok', false,
      'code', 'cooldown',
      'retry_after_hours', v_hours,
      'active_batch', public._format_mystery_batch(v_existing),
      'message', 'أعد المحاولة بعد ' || v_hours || ' ساعة.'
    );
  end if;

  -- Prefer unseen / not-from-last-batch challenges to ensure a fresh variety
  select challenge_ids into v_prev_ids
  from public.user_challenge_batches
  where user_id = v_uid
  order by activated_at desc
  limit 1;

  select array_agg(id) into v_picked
  from (
    select id
    from public.challenges
    where is_active = true
    order by
      case when v_prev_ids is not null and id = any(v_prev_ids) then 1 else 0 end asc,
      random()
    limit 4
  ) sub;

  if v_picked is null or array_length(v_picked, 1) = 0 then
    return jsonb_build_object('ok', false, 'message', 'لا توجد تحديات متاحة حاليًا.');
  end if;

  insert into public.user_challenge_batches (user_id, challenge_ids, status, activated_at, expires_at)
  values (v_uid, v_picked, 'active', now(), now() + interval '24 hours')
  returning * into v_created;

  return jsonb_build_object(
    'ok', true,
    'retry_after_hours', 24,
    'active_batch', public._format_mystery_batch(v_created),
    'message', 'تم تفعيل 4 تحديات غامضة من أنحاء الجمهورية! اختر المكان الذي يناسبك.'
  );
end;
$$;

revoke all on function public.activate_mystery_batch() from public, anon;
grant execute on function public.activate_mystery_batch() to authenticated;

-- User clicks "تم" on one of the 4 cards -> reveals ONLY that card & locks the other 3
-- Does NOT award 100 XP yet; XP is awarded only upon publishing a post with photos!
create or replace function public.choose_mystery_challenge(
  p_batch_id uuid,
  p_challenge_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.user_challenge_batches%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'سجّل دخولك أولًا.');
  end if;

  select * into v_batch
  from public.user_challenge_batches
  where id = p_batch_id and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'التحدي غير موجود.');
  end if;

  if v_batch.expires_at <= now() then
    return jsonb_build_object('ok', false, 'message', 'انتهت مدة هذه التشكيلة. فعّل تحديًا جديدًا.');
  end if;

  if not (p_challenge_id = any(v_batch.challenge_ids)) then
    return jsonb_build_object('ok', false, 'message', 'هذا المكان لا ينتمي للتشكيلة الحالية.');
  end if;

  if v_batch.chosen_challenge_id is not null and v_batch.chosen_challenge_id <> p_challenge_id then
    return jsonb_build_object('ok', false, 'message', 'تم قفل باقي الأماكن بعد اختيارك الأول حتى انتهاء الـ 24 ساعة.');
  end if;

  if v_batch.chosen_challenge_id is null then
    update public.user_challenge_batches
    set chosen_challenge_id = p_challenge_id,
        status = 'chosen',
        chosen_at = now()
    where id = v_batch.id
    returning * into v_batch;

    insert into public.challenge_completions (challenge_id, user_id, status)
    values (p_challenge_id, v_uid, 'accepted')
    on conflict (challenge_id, user_id) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'active_batch', public._format_mystery_batch(v_batch),
    'message', 'تم كشف المكان وإغلاق باقي الأماكن! زُره وانشر صوره في بوست جديد لكسب +100 نقطة.'
  );
end;
$$;

revoke all on function public.choose_mystery_challenge(uuid, uuid) from public, anon;
grant execute on function public.choose_mystery_challenge(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Support Videos + Photos in Community & Memories Storage Buckets
-- ---------------------------------------------------------------------
alter table public.post_images
  add column if not exists media_type text not null default 'image'
  check (media_type in ('image', 'video'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'community-images',
  'community-images',
  true,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 26214400,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];

drop policy if exists "Authenticated users can upload own community images" on storage.objects;
create policy "Authenticated users can upload own community images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'community-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm', 'mov')
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'memories-images',
  'memories-images',
  false,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];

drop policy if exists "Users can upload own memory images" on storage.objects;
create policy "Users can upload own memory images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'memories-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm', 'mov')
  );

-- ---------------------------------------------------------------------
-- 4. First-Post Badge & Updated Post/Challenge XP Reward RPC (+50 / +100 XP)
-- ---------------------------------------------------------------------
insert into public.badges (id, name_ar, description_ar, icon, level_rank, required_visits, required_areas, required_hidden, required_xp)
values
  ('first_post', 'أول خروجة منشورة', 'خرجت وشاركت أول بوست لك مع مجتمع Spotly.', '✨', 1, 0, 0, 0, 0)
on conflict (id) do update set
  name_ar = excluded.name_ar,
  description_ar = excluded.description_ar,
  icon = excluded.icon;

create or replace function public._sync_user_badges(p_user_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_visits integer := 0;
  v_areas integer := 0;
  v_hidden integer := 0;
  v_xp integer := 0;
  v_posts integer := 0;
  v_badge record;
  v_newly_awarded text[] := '{}';
begin
  select
    count(*)::integer,
    count(distinct nullif(btrim(coalesce(area_name, governorate_name, '')), ''))::integer,
    count(*) filter (where is_hidden_spot = true)::integer
  into v_visits, v_areas, v_hidden
  from public.passport_visits
  where user_id = p_user_id;

  select coalesce(sum(xp_amount), 0)::integer into v_xp
  from public.xp_transactions
  where user_id = p_user_id;

  select count(*)::integer into v_posts
  from public.posts
  where user_id = p_user_id and is_deleted = false;

  for v_badge in
    select * from public.badges
    where (
      id = 'first_post' and v_posts >= 1
    ) or (
      id <> 'first_post'
      and v_visits >= required_visits
      and v_areas >= required_areas
      and v_hidden >= required_hidden
      and v_xp >= required_xp
    )
  loop
    insert into public.user_badges (user_id, badge_id)
    values (p_user_id, v_badge.id)
    on conflict (user_id, badge_id) do nothing;

    if found then
      v_newly_awarded := array_append(v_newly_awarded, v_badge.name_ar);
    end if;
  end loop;

  return v_newly_awarded;
end;
$$;

revoke all on function public._sync_user_badges(uuid) from public, anon, authenticated;

-- Post publish reward:
--  - Every normal outing post: +50 XP (even without a tagged place; if tagged, stamps passport_visits too)
--  - Mystery Challenge post: MUST have >= 1 uploaded photo/video; completes challenge & awards +100 XP!
drop function if exists public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean);
create or replace function public.claim_post_visit_reward(
  p_post_id uuid,
  p_place_id text default null,
  p_place_name text default null,
  p_place_category text default null,
  p_area_name text default null,
  p_governorate_name text default null,
  p_is_hidden_spot boolean default false,
  p_challenge_id uuid default null,
  p_batch_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_place_id text := left(btrim(coalesce(p_place_id, '')), 140);
  v_place_name text := left(btrim(coalesce(p_place_name, '')), 180);
  v_challenge public.challenges%rowtype;
  v_batch public.user_challenge_batches%rowtype;
  v_media_count integer := 0;
  v_xp_added integer := 0;
  v_new_badges text[] := '{}';
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'يجب تسجيل الدخول أولًا.');
  end if;

  if p_post_id is null or not exists (
    select 1 from public.posts
    where id = p_post_id and user_id = v_uid and is_deleted = false
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid_post', 'message', 'لم يتم التحقق من ملكية المنشور.');
  end if;

  -- Case A: Mystery Challenge Outing Post (+100 XP, requires uploaded media!)
  if p_challenge_id is not null then
    select count(*)::integer into v_media_count
    from public.post_images
    where post_id = p_post_id and user_id = v_uid;

    if v_media_count < 1 then
      return jsonb_build_object(
        'ok', false,
        'code', 'photo_required',
        'message', 'لاحتساب +100 نقطة للتحدي السري يجب رفع صورة واحدة على الأقل للمكان داخل البوست.'
      );
    end if;

    select * into v_challenge from public.challenges where id = p_challenge_id and is_active = true;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'التحدي غير موجود.');
    end if;

    if p_batch_id is not null then
      select * into v_batch
      from public.user_challenge_batches
      where id = p_batch_id and user_id = v_uid and chosen_challenge_id = p_challenge_id
      for update;

      if not found then
        return jsonb_build_object('ok', false, 'message', 'يجب اختيار هذا المكان من التحدي أولًا.');
      end if;

      if v_batch.status = 'completed' then
        return jsonb_build_object('ok', true, 'xp_awarded', 0, 'new_badges', public._sync_user_badges(v_uid), 'message', 'تم نشر المنشور!');
      end if;

      update public.user_challenge_batches
      set status = 'completed',
          completion_post_id = p_post_id,
          completed_at = now()
      where id = v_batch.id;
    end if;

    insert into public.challenge_completions (challenge_id, user_id, status, completed_at)
    values (p_challenge_id, v_uid, 'completed', now())
    on conflict (challenge_id, user_id) do update
    set status = 'completed', completed_at = now();

    update public.posts
    set is_hidden_spot = true, updated_at = now()
    where id = p_post_id and user_id = v_uid;

    insert into public.passport_visits (
      user_id, place_id, place_name, place_category, area_name, governorate_name,
      lat, lng, is_hidden_spot, xp_awarded
    )
    values (
      v_uid,
      v_challenge.revealed_place_id,
      v_challenge.revealed_place_name,
      v_challenge.category,
      v_challenge.area_name,
      v_challenge.governorate_name,
      v_challenge.revealed_lat,
      v_challenge.revealed_lng,
      true,
      100
    )
    on conflict (user_id, place_id) do update
    set is_hidden_spot = true, xp_awarded = greatest(public.passport_visits.xp_awarded, 100);

    insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
    values (
      v_uid,
      'challenge',
      'post:' || p_post_id::text,
      100,
      'إتمام تحدي مكان غامض بالصور: ' || v_challenge.revealed_place_name
    )
    on conflict (user_id, source_type, source_ref) do nothing;

    if found then
      v_xp_added := 100;
    end if;

    v_new_badges := public._sync_user_badges(v_uid);
    return jsonb_build_object(
      'ok', true,
      'xp_awarded', v_xp_added,
      'is_hidden_spot', true,
      'new_badges', v_new_badges,
      'message', 'مبروك! أتممت تحدي المكان الغامض بنشر الصور وحصلت على +100 XP!'
    );
  end if;

  -- Case B: Regular Outing Post (+50 XP per published post + Passport stamp if place provided)
  if v_place_name <> '' then
    if v_place_id = '' then
      v_place_id := 'custom:' || left(lower(v_place_name), 120);
    end if;

    insert into public.passport_visits (
      user_id, place_id, place_name, place_category, area_name, governorate_name, is_hidden_spot, xp_awarded
    )
    values (
      v_uid,
      v_place_id,
      v_place_name,
      nullif(left(btrim(coalesce(p_place_category, '')), 60), ''),
      nullif(left(btrim(coalesce(p_area_name, '')), 100), ''),
      nullif(left(btrim(coalesce(p_governorate_name, '')), 80), ''),
      false,
      50
    )
    on conflict (user_id, place_id) do nothing;
  end if;

  insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
  values (
    v_uid,
    'place_visit',
    'post:' || p_post_id::text,
    50,
    case
      when v_place_name <> '' then 'نشر خروجة جديدة: ' || v_place_name
      else 'نشر خروجة جديدة في Spotly'
    end
  )
  on conflict (user_id, source_type, source_ref) do nothing;

  if found then
    v_xp_added := 50;
  end if;

  v_new_badges := public._sync_user_badges(v_uid);

  return jsonb_build_object(
    'ok', true,
    'xp_awarded', v_xp_added,
    'is_hidden_spot', false,
    'new_badges', v_new_badges,
    'message',
      case
        when v_xp_added > 0 then 'تم نشر خروجتك وإضافة +' || v_xp_added || ' XP!'
        else 'تم نشر خروجتك بنجاح!'
      end
  );
end;
$$;

revoke all on function public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean, uuid, uuid) from public, anon;
grant execute on function public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Monthly Personalized Push Notification Link & Template
-- ---------------------------------------------------------------------
alter table public.push_subscriptions
  add column if not exists user_id uuid references public.profiles (user_id) on delete set null;

create index if not exists idx_push_subs_user_id on public.push_subscriptions (user_id) where user_id is not null;

-- Update category constraints safely to include 'monthly'
alter table public.push_templates drop constraint if exists push_templates_category_check;
alter table public.push_templates
  add constraint push_templates_category_check
  check (category in ('weekly', 'cafes', 'restaurants', 'planning', 'add_place', 'solo', 'comeback', 'monthly', 'custom'));

alter table public.push_campaigns drop constraint if exists push_campaigns_category_check;
alter table public.push_campaigns
  add constraint push_campaigns_category_check
  check (category in ('weekly', 'cafes', 'restaurants', 'planning', 'add_place', 'solo', 'comeback', 'monthly', 'custom', 'test'));

insert into public.push_templates (template_key, label, category, title, body, target_url, requires_new_places, is_system)
values (
  'monthly_recap',
  'ملخص خروجات الشهر (مخصص بالاسم)',
  'monthly',
  'Spotly — ملخص شهرك جاهز ✨',
  'مرحبا {name}، عدى شهر! خش اتفرج على ملخص خروجاتك هذا الشهر وشاركهم مع المجتمع 🌟',
  'profile.html?tab=memories&recap=monthly',
  false,
  true
)
on conflict (template_key) do update set
  label = excluded.label,
  category = excluded.category,
  title = excluded.title,
  body = excluded.body,
  target_url = excluded.target_url;

-- Allow authenticated client to link its push subscription token to its profile user_id
create or replace function public.link_push_subscription_user(p_client_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or coalesce(btrim(p_client_token), '') = '' then
    return jsonb_build_object('ok', false);
  end if;

  update public.push_subscriptions
  set user_id = v_uid, updated_at = now()
  where client_token = btrim(p_client_token);

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.link_push_subscription_user(text) from public, anon;
grant execute on function public.link_push_subscription_user(text) to authenticated;
