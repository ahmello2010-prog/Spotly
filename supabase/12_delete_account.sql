-- =====================================================================
-- Spotly — Permanent Account & Data Self-Deletion RPC
-- Safe additive migration: run in Supabase SQL Editor.
-- =====================================================================

create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'يجب تسجيل الدخول أولاً لحذف الحساب.' using errcode = '42501';
  end if;

  if exists (select 1 from public.admin_users where user_id = v_uid) then
    raise exception 'لا يمكن حذف حسابات الإدارة الرسمية من هنا.' using errcode = '42501';
  end if;

  -- Clean up user-uploaded media in Storage buckets if present
  begin
    delete from storage.objects
    where bucket_id in ('avatars', 'community-images', 'memories-images')
      and (
        owner = v_uid
        or (storage.foldername(name))[1] = v_uid::text
      );
  exception when others then
    null;
  end;

  -- Delete public profile (cascades to posts, post_images, post_comments,
  -- post_likes, memories, passport_visits, xp_transactions, user_badges,
  -- live_reports, challenge_claims, and user_follows in both directions)
  delete from public.profiles where user_id = v_uid;

  -- Permanently delete the auth.users account
  delete from auth.users where id = v_uid;

  return jsonb_build_object('deleted', true, 'user_id', v_uid);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
