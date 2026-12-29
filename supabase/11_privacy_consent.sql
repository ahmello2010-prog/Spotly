-- =====================================================================
-- Spotly — Phase 11: Privacy Policy Acceptance Timestamp on Profiles
-- Safe additive migration: run in Supabase SQL Editor.
-- =====================================================================

-- 1. Add privacy_accepted_at column to public.profiles
alter table public.profiles
  add column if not exists privacy_accepted_at timestamptz;

comment on column public.profiles.privacy_accepted_at is
  'Timestamp when the user accepted the Spotly Privacy Policy during sign-up.';

-- 2. Update handle_new_user trigger to store privacy_accepted_at from user_metadata
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display text;
  v_base text;
  v_username text;
  v_raw_privacy text;
  v_privacy_accepted_at timestamptz;
begin
  v_display := left(
    btrim(
      coalesce(
        nullif(new.raw_user_meta_data->>'display_name', ''),
        nullif(new.raw_user_meta_data->>'full_name', ''),
        nullif(new.raw_user_meta_data->>'name', ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'مستكشف Spotly'
      )
    ),
    50
  );

  v_base := regexp_replace(
    lower(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'user')),
    '[^a-z0-9_]',
    '_',
    'g'
  );
  v_base := trim(both '_' from regexp_replace(v_base, '_+', '_', 'g'));
  if char_length(v_base) < 3 then
    v_base := 'spotly';
  end if;
  v_base := left(v_base, 14);
  v_username := v_base || '_' || substr(replace(new.id::text, '-', ''), 1, 6);

  v_raw_privacy := nullif(btrim(coalesce(new.raw_user_meta_data->>'privacy_accepted_at', '')), '');
  v_privacy_accepted_at := null;
  if v_raw_privacy is not null then
    begin
      v_privacy_accepted_at := v_raw_privacy::timestamptz;
    exception when others then
      v_privacy_accepted_at := null;
    end;
  end if;

  insert into public.profiles (user_id, display_name, username, avatar_url, privacy_accepted_at)
  values (
    new.id,
    v_display,
    v_username,
    nullif(btrim(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture', '')), ''),
    v_privacy_accepted_at
  )
  on conflict (user_id) do update
    set privacy_accepted_at = coalesce(public.profiles.privacy_accepted_at, excluded.privacy_accepted_at);

  return new;
end;
$$;
