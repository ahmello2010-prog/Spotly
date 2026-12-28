-- =====================================================================
-- Spotly — Phase 4A: Community Posts, Images, Comments, Moderation & Reports
-- Safe additive migration: run in Supabase SQL Editor after 01_profiles_and_auth.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Community Posts & Images
-- ---------------------------------------------------------------------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  content text not null check (char_length(btrim(content)) between 2 and 3000),
  places jsonb not null default '[]'::jsonb,
  is_public boolean not null default true,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_posts_public_created on public.posts (is_public, is_deleted, created_at desc);
create index if not exists idx_posts_user_created on public.posts (user_id, created_at desc);

alter table public.posts enable row level security;

drop policy if exists "Anyone can read public posts" on public.posts;
create policy "Anyone can read public posts"
  on public.posts
  for select
  to anon, authenticated
  using ((is_public = true and is_deleted = false) or auth.uid() = user_id or public.is_admin());

drop policy if exists "Authenticated users can create own posts" on public.posts;
create policy "Authenticated users can create own posts"
  on public.posts
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Owners can update own posts" on public.posts;
create policy "Owners can update own posts"
  on public.posts
  for update
  to authenticated
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists "Owners can delete own posts" on public.posts;
create policy "Owners can delete own posts"
  on public.posts
  for delete
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

create table if not exists public.post_images (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  image_url text not null,
  storage_path text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_post_images_post on public.post_images (post_id, sort_order);

alter table public.post_images enable row level security;

drop policy if exists "Anyone can view images of public posts" on public.post_images;
create policy "Anyone can view images of public posts"
  on public.post_images
  for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id
        and ((p.is_public = true and p.is_deleted = false) or p.user_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists "Post owners can add post images" on public.post_images;
create policy "Post owners can add post images"
  on public.post_images
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid())
  );

drop policy if exists "Post owners can delete post images" on public.post_images;
create policy "Post owners can delete post images"
  on public.post_images
  for delete
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

-- ---------------------------------------------------------------------
-- 2. Configurable Moderation Rules
-- ---------------------------------------------------------------------
create table if not exists public.moderation_rules (
  id uuid primary key default gen_random_uuid(),
  rule_key text unique,
  rule_type text not null check (rule_type in ('config', 'profanity', 'spam', 'ad_pattern', 'allowed_brand')),
  pattern text not null,
  severity text not null default 'reject' check (severity in ('reject', 'review', 'info')),
  is_regex boolean not null default false,
  is_active boolean not null default true,
  description text,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.moderation_rules enable row level security;

drop policy if exists "Only admins can read moderation rules" on public.moderation_rules;
create policy "Only admins can read moderation rules"
  on public.moderation_rules
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Only admins can manage moderation rules" on public.moderation_rules;
create policy "Only admins can manage moderation rules"
  on public.moderation_rules
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Seed configurable limits & baseline moderation patterns
insert into public.moderation_rules (rule_key, rule_type, pattern, severity, is_regex, description)
values
  ('max_comments_per_post', 'config', '4', 'info', false, 'الحد الأقصى لعدد التعليقات لكل مستخدم على المنشور الواحد'),
  ('comment_cooldown_seconds', 'config', '8', 'info', false, 'الفاصل الزمني الأدنى بالثواني بين تعليق وآخر'),
  ('comment_max_per_minute', 'config', '5', 'info', false, 'الحد الأقصى للتعليقات في الدقيقة الواحدة'),
  ('profanity_ar_1', 'profanity', 'كس امك|كسمك|ابن المتناك|متناك|شرموط|خول|عرص|منيوك|يلعن دين|يا وسخ|يا حقير', 'reject', true, 'شتائم عربية ومصرية واضحة'),
  ('profanity_ar_review', 'profanity', 'غبي|حمار|تافه|زباله|بقر|نصاب', 'review', true, 'عبارات مسيئة تحتاج مراجعة السياق'),
  ('profanity_en_1', 'profanity', '\b(fuck|fucking|bitch|asshole|motherfucker|bastard|dickhead|slut|whore|kill yourself)\b', 'reject', true, 'شتائم أو تهديدات إنجليزية واضحة'),
  ('ad_whatsapp_promo', 'ad_pattern', '(واتس|واتساب|whatsapp|للتواصل|للحجز|احجز الان|اشتري|اشتروا|اطلب الان|تخفيض|خصم خاص|مطلوب موظفين|كسب المال|ربح مضمون).{0,45}(01[0125][0-9]{8}|https?://|wa\.me|t\.me)', 'reject', true, 'ترويج تجاري مع وسيلة تواصل'),
  ('ad_direct_contact_ar', 'ad_pattern', '(اشتروا من عندي|تواصلوا على الرقم|راسلني خاص|ابعتلي خاص|اعلان مدفوع|للاعلان|بيع حسابات|شحن شدات|جواهر مجانا)', 'reject', true, 'عبارات إعلانية مباشرة'),
  ('ad_short_links', 'ad_pattern', '(wa\.me/|t\.me/|bit\.ly/|tinyurl\.com/)', 'review', true, 'روابط مختصرة أو دعائية تحتاج مراجعة')
on conflict (rule_key) do nothing;

-- ---------------------------------------------------------------------
-- 3. Post Comments & Anti-Reset Counters
-- ---------------------------------------------------------------------
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  normalized_body text not null,
  status text not null default 'published' check (status in ('published', 'pending_review', 'rejected', 'removed')),
  moderation_reason text,
  is_edited boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_post_comments_post_status on public.post_comments (post_id, status, created_at asc);
create index if not exists idx_post_comments_user on public.post_comments (user_id, created_at desc);

alter table public.post_comments enable row level security;

drop policy if exists "Public reads published comments and owners read own" on public.post_comments;
create policy "Public reads published comments and owners read own"
  on public.post_comments
  for select
  to anon, authenticated
  using (status = 'published' or auth.uid() = user_id or public.is_admin());

-- Note: No direct INSERT/UPDATE/DELETE policies for regular users on post_comments.
-- All writes go through secure RPC functions below so limits & moderation cannot be bypassed.

create table if not exists public.comment_user_post_counters (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  used_count integer not null default 0 check (used_count >= 0),
  last_comment_at timestamptz,
  primary key (post_id, user_id)
);

alter table public.comment_user_post_counters enable row level security;

drop policy if exists "Users can view own comment counter" on public.comment_user_post_counters;
create policy "Users can view own comment counter"
  on public.comment_user_post_counters
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

-- ---------------------------------------------------------------------
-- 4. Comment Reports & Moderation Audit Logs
-- ---------------------------------------------------------------------
create table if not exists public.comment_reports (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.post_comments (id) on delete cascade,
  reporter_id uuid not null references public.profiles (user_id) on delete cascade,
  reason text not null check (
    reason in ('سبام', 'إعلان غير مصرح به', 'شتائم أو إساءة', 'تنمر أو تحرش', 'محتوى غير مناسب', 'سبب آخر')
  ),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed')),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (comment_id, reporter_id)
);

create index if not exists idx_comment_reports_status on public.comment_reports (status, created_at desc);

alter table public.comment_reports enable row level security;

drop policy if exists "Users can read own reports and admins read all" on public.comment_reports;
create policy "Users can read own reports and admins read all"
  on public.comment_reports
  for select
  to authenticated
  using (auth.uid() = reporter_id or public.is_admin());

drop policy if exists "Admins can update comment reports" on public.comment_reports;
create policy "Admins can update comment reports"
  on public.comment_reports
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create table if not exists public.comment_moderation_logs (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid references public.post_comments (id) on delete set null,
  post_id uuid references public.posts (id) on delete set null,
  user_id uuid references public.profiles (user_id) on delete set null,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_comment_mod_logs_created on public.comment_moderation_logs (created_at desc);

alter table public.comment_moderation_logs enable row level security;

drop policy if exists "Only admins can read moderation logs" on public.comment_moderation_logs;
create policy "Only admins can read moderation logs"
  on public.comment_moderation_logs
  for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- 5. Text Normalization & Moderation Engine (Server-Side)
-- ---------------------------------------------------------------------
create or replace function public._get_mod_config_int(p_key text, p_default integer)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_val text;
begin
  select pattern into v_val
  from public.moderation_rules
  where rule_key = p_key
    and rule_type = 'config'
    and is_active = true
  limit 1;
  if v_val is null or v_val !~ '^[0-9]+$' then
    return p_default;
  end if;
  return v_val::integer;
end;
$$;

revoke all on function public._get_mod_config_int(text, integer) from public, anon, authenticated;

create or replace function public._normalize_comment_text(p_text text)
returns text
language plpgsql
immutable
as $$
declare
  v text := lower(btrim(coalesce(p_text, '')));
begin
  -- Remove Arabic diacritics (tashkeel) and tatweel
  v := regexp_replace(v, '[\u064B-\u065F\u0670\u0640]', '', 'g');
  -- Normalize Arabic letter variants
  v := translate(v, 'أإآٱىةؤئ', 'اااايهوي');
  -- Collapse whitespace
  v := regexp_replace(v, '\s+', ' ', 'g');
  return btrim(v);
end;
$$;

create or replace function public._evaluate_comment_text(
  p_user_id uuid,
  p_post_id uuid,
  p_raw_body text,
  p_exclude_comment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := btrim(coalesce(p_raw_body, ''));
  v_norm text := public._normalize_comment_text(v_clean);
  v_squashed text;
  v_url_count integer := 0;
  v_has_phone boolean := false;
  v_rule record;
  v_dup_count integer := 0;
  v_symbol_len integer := 0;
begin
  if v_clean = '' then
    return jsonb_build_object('decision', 'reject', 'message', 'اكتب تعليقًا أولًا قبل الإرسال.', 'reason', 'empty');
  end if;

  -- Squashed form catches spaced-out / obfuscated profanity like "ش ر م و ط" or "f.u.c.k"
  v_squashed := regexp_replace(v_norm, '[\s._\-*•|/\\]+', '', 'g');
  v_squashed := translate(v_squashed, '013457@$', 'oieasta$');

  -- 1. Check duplicate spam from the same user within 24h
  select count(*)::integer into v_dup_count
  from public.post_comments c
  where c.user_id = p_user_id
    and c.normalized_body = v_norm
    and c.status in ('published', 'pending_review')
    and (p_exclude_comment_id is null or c.id <> p_exclude_comment_id)
    and c.created_at > now() - interval '24 hours';

  if v_dup_count >= 2 then
    return jsonb_build_object(
      'decision', 'reject',
      'message', 'تم تكرار نفس التعليق أكثر من مرة. شاركنا رأيًا مختلفًا.',
      'reason', 'duplicate_spam'
    );
  end if;

  -- 2. Check excessive character repetition (e.g. aaaaaaaaaa) or pure symbol gibberish
  if v_clean ~ '(.)\1{7,}' then
    return jsonb_build_object(
      'decision', 'reject',
      'message', 'التعليق يحتوي على تكرار غير مفهوم للحروف.',
      'reason', 'gibberish_repeat'
    );
  end if;

  v_symbol_len := char_length(regexp_replace(v_clean, '[[:alnum:]\u0621-\u064A\s]', '', 'g'));
  if char_length(v_clean) >= 12 and v_symbol_len > (char_length(v_clean) * 0.6) then
    return jsonb_build_object(
      'decision', 'reject',
      'message', 'يرجى كتابة تعليق واضح بدون رموز عشوائية متكررة.',
      'reason', 'symbol_spam'
    );
  end if;

  -- 3. Detect URLs & phone numbers for unauthorized ads
  select count(*)::integer into v_url_count
  from regexp_matches(v_clean, 'https?://\S+|www\.\S+', 'gi');

  v_has_phone := v_clean ~ '((\+?20|0020)?0?1[0125][0-9]{8}|\+?[0-9]{10,14})';

  if v_url_count >= 2 then
    return jsonb_build_object(
      'decision', 'reject',
      'message', 'يبدو أن التعليق يحتوي على روابط دعائية غير مسموح بها.',
      'reason', 'multiple_urls'
    );
  end if;

  -- Check profanity & ad rules from moderation_rules table
  for v_rule in
    select rule_key, rule_type, pattern, severity, is_regex
    from public.moderation_rules
    where is_active = true
      and rule_type in ('profanity', 'ad_pattern', 'spam')
    order by case severity when 'reject' then 1 when 'review' then 2 else 3 end
  loop
    if v_rule.is_regex then
      if v_norm ~* v_rule.pattern or (v_rule.rule_type = 'profanity' and v_squashed ~* v_rule.pattern) then
        if v_rule.severity = 'reject' then
          return jsonb_build_object(
            'decision', 'reject',
            'message', case v_rule.rule_type
              when 'ad_pattern' then 'يبدو أن التعليق يحتوي على إعلان غير مصرح به.'
              when 'profanity' then 'يرجى تجنب الألفاظ المسيئة.'
              else 'تعليقك يحتوي على محتوى غير مسموح به.'
            end,
            'reason', coalesce(v_rule.rule_key, v_rule.rule_type)
          );
        elsif v_rule.severity = 'review' then
          return jsonb_build_object(
            'decision', 'review',
            'message', 'تم إيقاف التعليق مؤقتًا لحين مراجعته من الإدارة.',
            'reason', coalesce(v_rule.rule_key, v_rule.rule_type)
          );
        end if;
      end if;
    else
      if position(lower(v_rule.pattern) in v_norm) > 0 then
        if v_rule.severity = 'reject' then
          return jsonb_build_object(
            'decision', 'reject',
            'message', case v_rule.rule_type
              when 'ad_pattern' then 'يبدو أن التعليق يحتوي على إعلان غير مصرح به.'
              when 'profanity' then 'يرجى تجنب الألفاظ المسيئة.'
              else 'تعليقك يحتوي على محتوى غير مسموح به.'
            end,
            'reason', coalesce(v_rule.rule_key, v_rule.rule_type)
          );
        else
          return jsonb_build_object(
            'decision', 'review',
            'message', 'تم إيقاف التعليق مؤقتًا لحين مراجعته من الإدارة.',
            'reason', coalesce(v_rule.rule_key, v_rule.rule_type)
          );
        end if;
      end if;
    end if;
  end loop;

  -- Single external URL or phone number without explicit allowed brand -> send to review
  if v_url_count = 1 or v_has_phone then
    if not exists (
      select 1 from public.moderation_rules ab
      where ab.is_active = true
        and ab.rule_type = 'allowed_brand'
        and v_norm ~* ab.pattern
    ) then
      return jsonb_build_object(
        'decision', 'review',
        'message', 'تم إيقاف التعليق مؤقتًا لحين مراجعته للتأكد من عدم وجود إعلان غير مصرح به.',
        'reason', case when v_has_phone then 'contains_phone_number' else 'contains_external_url' end
      );
    end if;
  end if;

  return jsonb_build_object('decision', 'publish', 'normalized', v_norm);
end;
$$;

revoke all on function public._evaluate_comment_text(uuid, uuid, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. Secure Comment RPCs (Concurrency-safe 4-comment limit + Edit + Delete + Report)
-- ---------------------------------------------------------------------
create or replace function public.get_comment_quota(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_max integer := public._get_mod_config_int('max_comments_per_post', 4);
  v_used integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('max', v_max, 'used', 0, 'remaining', 0, 'authenticated', false);
  end if;

  select coalesce(c.used_count, 0) into v_used
  from public.comment_user_post_counters c
  where c.post_id = p_post_id and c.user_id = v_uid;

  v_used := coalesce(v_used, 0);
  return jsonb_build_object(
    'max', v_max,
    'used', v_used,
    'remaining', greatest(0, v_max - v_used),
    'authenticated', true
  );
end;
$$;

revoke all on function public.get_comment_quota(uuid) from public;
grant execute on function public.get_comment_quota(uuid) to anon, authenticated;

create or replace function public.submit_post_comment(
  p_post_id uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := left(btrim(coalesce(p_body, '')), 1000);
  v_norm text;
  v_max integer;
  v_cooldown integer;
  v_per_min integer;
  v_used integer := 0;
  v_eval jsonb;
  v_decision text;
  v_status text;
  v_comment_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'أنشئ حساب Spotly لتشارك رأيك مع المجتمع.');
  end if;

  if not exists (
    select 1 from public.posts p
    where p.id = p_post_id and p.is_public = true and p.is_deleted = false
  ) then
    return jsonb_build_object('ok', false, 'code', 'post_not_found', 'message', 'المنشور غير موجود أو لم يعد متاحًا.');
  end if;

  -- Serialize concurrent requests for the same (post, user) pair
  perform pg_advisory_xact_lock(hashtext('spotly_comment:' || p_post_id::text || ':' || v_uid::text));

  v_max := public._get_mod_config_int('max_comments_per_post', 4);
  v_cooldown := public._get_mod_config_int('comment_cooldown_seconds', 8);
  v_per_min := public._get_mod_config_int('comment_max_per_minute', 5);

  -- Rate limiting across the account
  if not public._check_rate_limit('comment_cd:' || v_uid::text, greatest(1, v_cooldown), 1)
     or not public._check_rate_limit('comment_min:' || v_uid::text, 60, greatest(1, v_per_min)) then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'message', 'ترسل التعليقات بسرعة كبيرة. انتظر بضع ثوانٍ ثم حاول مجددًا.'
    );
  end if;

  insert into public.comment_user_post_counters (post_id, user_id, used_count)
  values (p_post_id, v_uid, 0)
  on conflict (post_id, user_id) do nothing;

  select used_count into v_used
  from public.comment_user_post_counters
  where post_id = p_post_id and user_id = v_uid
  for update;

  if v_used >= v_max then
    return jsonb_build_object(
      'ok', false,
      'code', 'limit_reached',
      'max', v_max,
      'used', v_used,
      'remaining', 0,
      'message', 'وصلت للحد الأقصى وهو ' || v_max || ' تعليقات على هذا المنشور.'
    );
  end if;

  v_eval := public._evaluate_comment_text(v_uid, p_post_id, v_clean, null);
  v_decision := v_eval->>'decision';
  v_norm := public._normalize_comment_text(v_clean);

  if v_decision = 'reject' then
    insert into public.comment_moderation_logs (post_id, user_id, actor_id, action, reason)
    values (p_post_id, v_uid, v_uid, 'auto_rejected', v_eval->>'reason');

    return jsonb_build_object(
      'ok', false,
      'code', 'moderation_rejected',
      'max', v_max,
      'used', v_used,
      'remaining', greatest(0, v_max - v_used),
      'message', coalesce(v_eval->>'message', 'تعليقك يحتوي على محتوى غير مسموح به.')
    );
  end if;

  v_status := case when v_decision = 'review' then 'pending_review' else 'published' end;

  insert into public.post_comments (post_id, user_id, body, normalized_body, status, moderation_reason)
  values (p_post_id, v_uid, v_clean, v_norm, v_status, v_eval->>'reason')
  returning id into v_comment_id;

  -- Increment permanent counter (never decreases on delete)
  update public.comment_user_post_counters
  set used_count = used_count + 1,
      last_comment_at = now()
  where post_id = p_post_id and user_id = v_uid
  returning used_count into v_used;

  insert into public.comment_moderation_logs (comment_id, post_id, user_id, actor_id, action, reason)
  values (
    v_comment_id,
    p_post_id,
    v_uid,
    v_uid,
    case when v_status = 'pending_review' then 'auto_pending' else 'auto_published' end,
    v_eval->>'reason'
  );

  return jsonb_build_object(
    'ok', true,
    'comment_id', v_comment_id,
    'status', v_status,
    'max', v_max,
    'used', v_used,
    'remaining', greatest(0, v_max - v_used),
    'message', case
      when v_status = 'pending_review' then coalesce(v_eval->>'message', 'تم إيقاف التعليق مؤقتًا لحين مراجعته.')
      else 'تم نشر تعليقك بنجاح.'
    end
  );
end;
$$;

revoke all on function public.submit_post_comment(uuid, text) from public, anon;
grant execute on function public.submit_post_comment(uuid, text) to authenticated;

create or replace function public.edit_post_comment(
  p_comment_id uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := left(btrim(coalesce(p_body, '')), 1000);
  v_comment public.post_comments%rowtype;
  v_eval jsonb;
  v_decision text;
  v_next_status text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'يجب تسجيل الدخول أولًا.');
  end if;

  select * into v_comment
  from public.post_comments
  where id = p_comment_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'التعليق غير موجود.');
  end if;

  if v_comment.user_id <> v_uid then
    return jsonb_build_object('ok', false, 'message', 'لا يمكنك تعديل تعليق مستخدم آخر.');
  end if;

  if v_comment.status in ('rejected', 'removed') then
    return jsonb_build_object('ok', false, 'message', 'لا يمكن تعديل تعليق مرفوض أو محذوف من الإدارة.');
  end if;

  v_eval := public._evaluate_comment_text(v_uid, v_comment.post_id, v_clean, v_comment.id);
  v_decision := v_eval->>'decision';

  if v_decision = 'reject' then
    return jsonb_build_object('ok', false, 'message', coalesce(v_eval->>'message', 'تعليقك يحتوي على محتوى غير مسموح به.'));
  end if;

  v_next_status := case when v_decision = 'review' then 'pending_review' else 'published' end;

  update public.post_comments
  set body = v_clean,
      normalized_body = public._normalize_comment_text(v_clean),
      status = v_next_status,
      moderation_reason = v_eval->>'reason',
      is_edited = true,
      edited_at = now(),
      updated_at = now()
  where id = v_comment.id;

  return jsonb_build_object(
    'ok', true,
    'status', v_next_status,
    'message', case
      when v_next_status = 'pending_review' then 'تم حفظ التعديل وإرساله للمراجعة.'
      else 'تم تعديل التعليق بنجاح.'
    end
  );
end;
$$;

revoke all on function public.edit_post_comment(uuid, text) from public, anon;
grant execute on function public.edit_post_comment(uuid, text) to authenticated;

create or replace function public.delete_post_comment(p_comment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_comment public.post_comments%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'يجب تسجيل الدخول أولًا.');
  end if;

  select * into v_comment
  from public.post_comments
  where id = p_comment_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'التعليق غير موجود.');
  end if;

  if v_comment.user_id <> v_uid and not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'لا تملك صلاحية حذف هذا التعليق.');
  end if;

  delete from public.post_comments where id = v_comment.id;
  -- Intentionally does NOT decrement comment_user_post_counters.used_count

  insert into public.comment_moderation_logs (post_id, user_id, actor_id, action, reason)
  values (v_comment.post_id, v_comment.user_id, v_uid, 'user_deleted', 'deleted_by_owner');

  return jsonb_build_object('ok', true, 'message', 'تم حذف التعليق.');
end;
$$;

revoke all on function public.delete_post_comment(uuid) from public, anon;
grant execute on function public.delete_post_comment(uuid) to authenticated;

create or replace function public.report_post_comment(
  p_comment_id uuid,
  p_reason text,
  p_details text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_comment public.post_comments%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'يجب تسجيل الدخول للإبلاغ عن تعليق.');
  end if;

  if p_reason not in ('سبام', 'إعلان غير مصرح به', 'شتائم أو إساءة', 'تنمر أو تحرش', 'محتوى غير مناسب', 'سبب آخر') then
    return jsonb_build_object('ok', false, 'message', 'سبب البلاغ غير صالح.');
  end if;

  select * into v_comment
  from public.post_comments
  where id = p_comment_id and status = 'published';

  if not found then
    return jsonb_build_object('ok', false, 'message', 'التعليق غير موجود أو غير متاح.');
  end if;

  if v_comment.user_id = v_uid then
    return jsonb_build_object('ok', false, 'message', 'لا يمكنك الإبلاغ عن تعليقك الخاص.');
  end if;

  if exists (
    select 1 from public.comment_reports r
    where r.comment_id = p_comment_id and r.reporter_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'message', 'تم إرسال بلاغك عن هذا التعليق مسبقًا.');
  end if;

  insert into public.comment_reports (comment_id, reporter_id, reason, details)
  values (p_comment_id, v_uid, p_reason, nullif(left(btrim(coalesce(p_details, '')), 500), ''));

  return jsonb_build_object('ok', true, 'message', 'تم استلام بلاغك وسيتم مراجعته من الإدارة.');
end;
$$;

revoke all on function public.report_post_comment(uuid, text, text) from public, anon;
grant execute on function public.report_post_comment(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Admin Comment Moderation RPC (Protected by public.is_admin())
-- ---------------------------------------------------------------------
create or replace function public.admin_moderate_comment(
  p_comment_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment public.post_comments%rowtype;
  v_next_status text;
  v_action text;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح لك بتنفيذ هذا الإجراء';
  end if;

  if p_decision not in ('publish', 'reject', 'remove', 'dismiss_reports') then
    raise exception 'قرار المراجعة غير صالح';
  end if;

  select * into v_comment
  from public.post_comments
  where id = p_comment_id
  for update;

  if not found then
    raise exception 'التعليق غير موجود';
  end if;

  if p_decision = 'publish' then
    v_next_status := 'published';
    v_action := 'admin_approved';
  elsif p_decision = 'reject' then
    v_next_status := 'rejected';
    v_action := 'admin_rejected';
  elsif p_decision = 'remove' then
    v_next_status := 'removed';
    v_action := 'admin_removed';
  else
    v_next_status := v_comment.status;
    v_action := 'report_dismissed';
  end if;

  if p_decision <> 'dismiss_reports' then
    update public.post_comments
    set status = v_next_status,
        moderation_reason = coalesce(nullif(left(btrim(coalesce(p_note, '')), 300), ''), moderation_reason),
        updated_at = now()
    where id = v_comment.id;
  end if;

  update public.comment_reports
  set status = case when p_decision = 'dismiss_reports' then 'dismissed' else 'reviewed' end,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where comment_id = v_comment.id
    and status = 'pending';

  insert into public.comment_moderation_logs (comment_id, post_id, user_id, actor_id, action, reason)
  values (v_comment.id, v_comment.post_id, v_comment.user_id, auth.uid(), v_action, nullif(btrim(coalesce(p_note, '')), ''));

  return jsonb_build_object('ok', true, 'comment_id', v_comment.id, 'status', v_next_status);
end;
$$;

revoke all on function public.admin_moderate_comment(uuid, text, text) from public, anon;
grant execute on function public.admin_moderate_comment(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 8. Storage Bucket for Community Post Images (community-images)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'community-images',
  'community-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Public can view community images" on storage.objects;
create policy "Public can view community images"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'community-images');

drop policy if exists "Authenticated users can upload own community images" on storage.objects;
create policy "Authenticated users can upload own community images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'community-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists "Users can delete own community images" on storage.objects;
create policy "Users can delete own community images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'community-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- ---------------------------------------------------------------------
-- 9. Grants
-- ---------------------------------------------------------------------
grant select on public.posts to anon, authenticated;
grant insert, update, delete on public.posts to authenticated;
grant select on public.post_images to anon, authenticated;
grant insert, delete on public.post_images to authenticated;
grant select on public.post_comments to anon, authenticated;
grant select on public.comment_user_post_counters to authenticated;
grant select, update on public.comment_reports to authenticated;
grant select on public.comment_moderation_logs to authenticated;
grant select, insert, update, delete on public.moderation_rules to authenticated;
