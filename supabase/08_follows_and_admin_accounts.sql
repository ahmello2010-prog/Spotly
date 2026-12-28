-- =====================================================================
-- Spotly — Phase 8: User Follows System, Reserved spotlyadmin Usernames & Support Team
-- Safe additive migration: run in Supabase SQL Editor.
-- =====================================================================

-- 1. User Follows Table
create table if not exists public.user_follows (
  follower_id uuid not null references public.profiles (user_id) on delete cascade,
  following_id uuid not null references public.profiles (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  constraint user_follows_no_self check (follower_id <> following_id)
);

create index if not exists idx_user_follows_follower on public.user_follows (follower_id, created_at desc);
create index if not exists idx_user_follows_following on public.user_follows (following_id, created_at desc);

alter table public.user_follows enable row level security;

drop policy if exists "Public can view follows" on public.user_follows;
create policy "Public can view follows"
  on public.user_follows
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Authenticated users can follow others" on public.user_follows;
create policy "Authenticated users can follow others"
  on public.user_follows
  for insert
  to authenticated
  with check (
    auth.uid() = follower_id
    and follower_id <> following_id
  );

drop policy if exists "Authenticated users can unfollow" on public.user_follows;
create policy "Authenticated users can unfollow"
  on public.user_follows
  for delete
  to authenticated
  using (auth.uid() = follower_id);

revoke all on table public.user_follows from public, anon, authenticated;
grant select on table public.user_follows to anon, authenticated;
grant insert, delete on table public.user_follows to authenticated;

-- 2. Official Admin/Support Columns on admin_users (spotlyadmin1, spotlyadmin2, ...)
alter table public.admin_users
  add column if not exists admin_number integer,
  add column if not exists admin_username text,
  add column if not exists role text not null default 'support',
  add column if not exists added_by uuid references auth.users (id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'admin_users_role_check'
  ) then
    alter table public.admin_users
      add constraint admin_users_role_check check (role in ('owner', 'support'));
  end if;
end $$;

create unique index if not exists idx_admin_users_number on public.admin_users (admin_number) where admin_number is not null;
create unique index if not exists idx_admin_users_username on public.admin_users (admin_username) where admin_username is not null;

-- Backfill existing admin_users sequentially (ahmadello775@gmail.com / earliest admin gets spotlyadmin1)
do $$
declare
  rec record;
  v_next integer := 1;
begin
  -- Clear temporary collisions if partially populated
  select coalesce(max(admin_number), 0) into v_next from public.admin_users where admin_number is not null;

  for rec in
    select user_id, email
    from public.admin_users
    where admin_number is null
    order by
      case when lower(email) = 'ahmadello775@gmail.com' then 0 else 1 end,
      created_at asc,
      user_id asc
  loop
    v_next := v_next + 1;
    update public.admin_users
    set
      admin_number = v_next,
      admin_username = 'spotlyadmin' || v_next,
      role = case when v_next = 1 then 'owner' else 'support' end
    where user_id = rec.user_id;
  end loop;
end $$;

-- Ensure primary owner role is owner if admin_number = 1
update public.admin_users
set role = 'owner',
    admin_username = 'spotlyadmin1'
where admin_number = 1;

-- 3. Reserved spotlyadmin Username Check & Fixed Official Avatar Enforcement
create or replace function public.is_reserved_spotlyadmin_username(p_username text)
returns boolean
language sql
immutable
as $$
  select translate(
    regexp_replace(lower(coalesce(p_username, '')), '[^a-z0-9]', '', 'g'),
    '013457',
    'oieast'
  ) like '%spotlyadmin%';
$$;

create or replace function public.assign_admin_defaults()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next integer;
begin
  if new.admin_number is null then
    perform pg_advisory_xact_lock(9823412);
    select coalesce(max(admin_number), 0) + 1 into v_next from public.admin_users;
    new.admin_number := v_next;
  end if;
  new.admin_username := 'spotlyadmin' || new.admin_number;
  if new.admin_number = 1 then
    new.role := 'owner';
  elsif new.role is null or new.role not in ('owner', 'support') then
    new.role := 'support';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_admin_users_defaults on public.admin_users;
create trigger trg_admin_users_defaults
  before insert or update on public.admin_users
  for each row
  execute function public.assign_admin_defaults();

create or replace function public.enforce_spotly_profile_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_username text;
  v_official_avatar constant text := '/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg';
  v_official_bio constant text := 'الصفحة الرسمية للمنصة';
begin
  select a.admin_username
  into v_admin_username
  from public.admin_users a
  where a.user_id = new.user_id;

  if v_admin_username is not null then
    new.username := v_admin_username;
    new.avatar_url := v_official_avatar;
    new.bio := v_official_bio;
  else
    if public.is_reserved_spotlyadmin_username(new.username) then
      if tg_op = 'INSERT' then
        new.username := 'spotly_' || substr(replace(new.user_id::text, '-', ''), 1, 8);
      else
        raise exception 'اسم المستخدم spotlyadmin ومشتقاته محجوز لإدارة وفريق دعم Spotly فقط.'
          using errcode = '42501';
      end if;
    end if;

    -- Enforce 160-character bio cap on non-admin bios
    if tg_op = 'INSERT' or new.bio is distinct from old.bio then
      new.bio := left(nullif(btrim(coalesce(new.bio, '')), ''), 160);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_spotly_rules on public.profiles;
create trigger trg_profiles_spotly_rules
  before insert or update on public.profiles
  for each row
  execute function public.enforce_spotly_profile_rules();

create or replace function public.sync_admin_to_profile()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_display text;
  v_official_avatar constant text := '/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg';
  v_official_bio constant text := 'الصفحة الرسمية للمنصة';
begin
  select left(
    btrim(
      coalesce(
        nullif(u.raw_user_meta_data->>'display_name', ''),
        nullif(u.raw_user_meta_data->>'full_name', ''),
        nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
        case when new.admin_number = 1 then 'إدارة Spotly' else 'دعم Spotly' end
      )
    ),
    50
  )
  into v_display
  from auth.users u
  where u.id = new.user_id;

  v_display := coalesce(nullif(v_display, ''), 'فريق Spotly');

  insert into public.profiles (user_id, display_name, username, avatar_url, bio)
  values (new.user_id, v_display, new.admin_username, v_official_avatar, v_official_bio)
  on conflict (user_id) do update set
    username = excluded.username,
    avatar_url = excluded.avatar_url,
    bio = excluded.bio,
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_admin_users_sync_profile on public.admin_users;
create trigger trg_admin_users_sync_profile
  after insert or update on public.admin_users
  for each row
  execute function public.sync_admin_to_profile();

-- Sync existing admin_users into profiles immediately
do $$
declare
  rec record;
  v_official_avatar constant text := '/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg';
  v_official_bio constant text := 'الصفحة الرسمية للمنصة';
begin
  for rec in select user_id, admin_username, email, admin_number from public.admin_users loop
    insert into public.profiles (user_id, display_name, username, avatar_url, bio)
    values (
      rec.user_id,
      left(coalesce(nullif(split_part(rec.email, '@', 1), ''), case when rec.admin_number = 1 then 'إدارة Spotly' else 'دعم Spotly' end), 50),
      rec.admin_username,
      v_official_avatar,
      v_official_bio
    )
    on conflict (user_id) do update set
      username = excluded.username,
      avatar_url = excluded.avatar_url,
      bio = excluded.bio,
      updated_at = now();
  end loop;
end $$;

-- 4. Dashboard RPCs for Managing Admin & Support Team
create or replace function public.is_owner_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users a
    where a.user_id = auth.uid()
      and (
        a.role = 'owner'
        or a.admin_number = 1
        or lower(coalesce(a.email, '')) = 'ahmadello775@gmail.com'
      )
  );
$$;

revoke all on function public.is_owner_admin() from public;
grant execute on function public.is_owner_admin() to authenticated;

create or replace function public.admin_list_support_team()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if not public.is_owner_admin() then
    raise exception 'ليس لك صلاحية الوصول' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'user_id', a.user_id,
        'email', a.email,
        'admin_number', a.admin_number,
        'admin_username', a.admin_username,
        'role', a.role,
        'display_name', coalesce(p.display_name, a.admin_username),
        'avatar_url', p.avatar_url,
        'created_at', a.created_at
      )
      order by a.admin_number asc nulls last, a.created_at asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.admin_users a
  left join public.profiles p on p.user_id = a.user_id;

  return v_items;
end;
$$;

revoke all on function public.admin_list_support_team() from public;
grant execute on function public.admin_list_support_team() to authenticated;

create or replace function public.admin_add_support_member(
  p_email text,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_clean_email text := lower(btrim(coalesce(p_email, '')));
  v_clean_name text := left(nullif(btrim(coalesce(p_display_name, '')), ''), 50);
  v_user_id uuid;
  v_next_num integer;
  v_username text;
  v_official_avatar constant text := '/assets/aistudio/WhatsApp_Image_2026-12-28_at_2.50.11_PM_7ccceb57.jpeg';
begin
  if not public.is_owner_admin() then
    return jsonb_build_object('ok', false, 'message', 'ليس لك صلاحية الوصول.');
  end if;

  if v_clean_email = '' or v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'message', 'أدخل بريدًا إلكترونيًا صحيحًا.');
  end if;

  select u.id
  into v_user_id
  from auth.users u
  where lower(u.email) = v_clean_email
  limit 1;

  if v_user_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'user_not_found',
      'message', 'لم يُعثر على حساب بهذا البريد. أدخل كلمة مرور لإنشاء الحساب من هنا أو اطلب من الموظف التسجيل أولًا.'
    );
  end if;

  if exists (select 1 from public.admin_users a where a.user_id = v_user_id) then
    return jsonb_build_object('ok', false, 'message', 'هذا الحساب مضاف بالفعل في فريق الإدارة والدعم الفني.');
  end if;

  perform pg_advisory_xact_lock(9823412);
  select greatest(coalesce(max(admin_number), 1) + 1, 2)
  into v_next_num
  from public.admin_users;

  v_username := 'spotlyadmin' || v_next_num;

  insert into public.admin_users (user_id, email, admin_number, admin_username, role, added_by)
  values (v_user_id, v_clean_email, v_next_num, v_username, 'support', auth.uid());

  if v_clean_name is not null then
    update public.profiles
    set display_name = v_clean_name,
        username = v_username,
        avatar_url = v_official_avatar,
        updated_at = now()
    where user_id = v_user_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'user_id', v_user_id,
    'email', v_clean_email,
    'admin_number', v_next_num,
    'admin_username', v_username,
    'message', 'تمت إضافة الموظف بنجاح باسم مستخدم ' || v_username
  );
end;
$$;

revoke all on function public.admin_add_support_member(text, text) from public;
grant execute on function public.admin_add_support_member(text, text) to authenticated;

drop function if exists public.admin_remove_support_member(uuid);
drop function if exists public.admin_remove_support_member(uuid, boolean);

create or replace function public.admin_remove_support_member(
  p_user_id uuid,
  p_delete_account boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_target record;
  v_fallback_username text;
  v_deleted_auth boolean := false;
begin
  if not public.is_owner_admin() then
    return jsonb_build_object('ok', false, 'message', 'ليس لك صلاحية الوصول.');
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    return jsonb_build_object('ok', false, 'message', 'لا يمكن حذف حساب الأدمن الرئيسي.');
  end if;

  select user_id, email, admin_number, role
  into v_target
  from public.admin_users
  where user_id = p_user_id;

  if v_target.user_id is null then
    return jsonb_build_object('ok', false, 'message', 'الحساب غير موجود في قائمة الإدارة.');
  end if;

  if v_target.role = 'owner'
     or v_target.admin_number = 1
     or lower(coalesce(v_target.email, '')) = 'ahmadello775@gmail.com' then
    return jsonb_build_object('ok', false, 'message', 'لا يمكن حذف حساب الأدمن الرئيسي.');
  end if;

  delete from public.admin_users where user_id = p_user_id;

  v_fallback_username := 'spotly_' || substr(replace(p_user_id::text, '-', ''), 1, 8);
  update public.profiles
  set username = v_fallback_username,
      avatar_url = null,
      bio = case when bio = 'الصفحة الرسمية للمنصة' then null else bio end,
      updated_at = now()
  where user_id = p_user_id;

  if coalesce(p_delete_account, false) then
    begin
      delete from auth.users where id = p_user_id;
      v_deleted_auth := true;
    exception when others then
      v_deleted_auth := false;
    end;
  end if;

  return jsonb_build_object(
    'ok', true,
    'deleted_account', v_deleted_auth,
    'message',
      case
        when v_deleted_auth then 'تم حذف حساب الموظف نهائيًا من النظام وسحب صلاحية الأدمن.'
        else 'تمت إزالة صلاحية الأدمن والدعم وسحب اسم spotlyadmin من الحساب.'
      end
  );
end;
$$;

revoke all on function public.admin_remove_support_member(uuid, boolean) from public;
grant execute on function public.admin_remove_support_member(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
