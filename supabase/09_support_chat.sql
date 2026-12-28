-- =====================================================================
-- Spotly — Phase 9: Live Support Chat System (Tickets, Messages, Admin Inbox)
-- Safe additive migration: run in Supabase SQL Editor.
-- =====================================================================

-- 1. Support Tickets Table
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (user_id) on delete set null,
  client_token text,
  sender_name text not null default 'مستخدم Spotly',
  issue_category text not null,
  status text not null default 'open' check (status in ('open', 'answered', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null,
  constraint support_tickets_owner_check check (
    user_id is not null or (client_token is not null and length(btrim(client_token)) >= 16)
  )
);

create index if not exists idx_support_tickets_status_last on public.support_tickets (status, last_message_at desc);
create index if not exists idx_support_tickets_user on public.support_tickets (user_id, last_message_at desc);
create index if not exists idx_support_tickets_token on public.support_tickets (client_token, last_message_at desc);

-- 2. Support Messages Table
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  sender_role text not null check (sender_role in ('user', 'support')),
  sender_user_id uuid references auth.users (id) on delete set null,
  sender_name text not null,
  sender_username text,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists idx_support_messages_ticket_created on public.support_messages (ticket_id, created_at asc);

-- 3. Row Level Security
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;

drop policy if exists "Admins and owners can view support tickets" on public.support_tickets;
create policy "Admins and owners can view support tickets"
  on public.support_tickets
  for select
  to authenticated
  using (public.is_admin() or auth.uid() = user_id);

drop policy if exists "Admins can update support tickets" on public.support_tickets;
create policy "Admins can update support tickets"
  on public.support_tickets
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins and ticket owners can view support messages" on public.support_messages;
create policy "Admins and ticket owners can view support messages"
  on public.support_messages
  for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.support_tickets t
      where t.id = support_messages.ticket_id
        and t.user_id = auth.uid()
    )
  );

drop policy if exists "Admins can insert support messages" on public.support_messages;
create policy "Admins can insert support messages"
  on public.support_messages
  for insert
  to authenticated
  with check (public.is_admin() and sender_role = 'support');

revoke all on table public.support_tickets from public, anon, authenticated;
grant select on table public.support_tickets to authenticated;
grant select, update on table public.support_tickets to authenticated;

revoke all on table public.support_messages from public, anon, authenticated;
grant select, insert on table public.support_messages to authenticated;

-- 4. Enable Realtime Publication (safe if already added or restricted)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.support_tickets;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.support_messages;
    exception when duplicate_object then null;
    end;
  end if;
exception when others then null;
end $$;

-- 5. User/Guest RPCs
create or replace function public.support_create_ticket_message(
  p_issue_category text,
  p_body text,
  p_client_token text default null,
  p_ticket_id uuid default null,
  p_sender_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := nullif(btrim(coalesce(p_client_token, '')), '');
  v_issue text := left(coalesce(nullif(btrim(coalesce(p_issue_category, '')), ''), 'استفسار عام'), 120);
  v_body text := btrim(coalesce(p_body, ''));
  v_sender_name text;
  v_sender_username text;
  v_ticket public.support_tickets%rowtype;
  v_msg_id uuid;
begin
  if v_body = '' or char_length(v_body) > 2000 then
    return jsonb_build_object('ok', false, 'message', 'اكتب رسالتك (بحد أقصى 2000 حرف) قبل الإرسال.');
  end if;

  if v_uid is null and (v_token is null or length(v_token) < 16) then
    return jsonb_build_object('ok', false, 'message', 'تعذر التحقق من جلسة المتصفح. أعد تحميل الصفحة وحاول مجددًا.');
  end if;

  if v_uid is not null then
    select p.display_name, p.username
    into v_sender_name, v_sender_username
    from public.profiles p
    where p.user_id = v_uid;
  end if;

  v_sender_name := left(
    coalesce(
      nullif(btrim(coalesce(v_sender_name, '')), ''),
      nullif(btrim(coalesce(p_sender_name, '')), ''),
      case when v_uid is not null then 'مستخدم Spotly' else 'زائر Spotly' end
    ),
    60
  );

  if p_ticket_id is not null then
    select *
    into v_ticket
    from public.support_tickets t
    where t.id = p_ticket_id
      and (
        (v_uid is not null and t.user_id = v_uid)
        or (v_token is not null and t.client_token = v_token)
      )
    limit 1;

    if v_ticket.id is null then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'لم يتم العثور على المحادثة.');
    end if;

    if v_ticket.status = 'closed' then
      return jsonb_build_object('ok', false, 'code', 'ticket_closed', 'message', 'انتهت هذه المحادثة. يمكنك فتح محادثة جديدة من زر اختيار المشكلة.');
    end if;

    update public.support_tickets
    set status = 'open',
        user_id = coalesce(user_id, v_uid),
        last_message_at = now(),
        updated_at = now()
    where id = v_ticket.id;
  else
    insert into public.support_tickets (
      user_id,
      client_token,
      sender_name,
      issue_category,
      status,
      last_message_at,
      updated_at
    )
    values (
      v_uid,
      v_token,
      v_sender_name,
      v_issue,
      'open',
      now(),
      now()
    )
    returning * into v_ticket;
  end if;

  insert into public.support_messages (
    ticket_id,
    sender_role,
    sender_user_id,
    sender_name,
    sender_username,
    body
  )
  values (
    v_ticket.id,
    'user',
    v_uid,
    v_sender_name,
    v_sender_username,
    v_body
  )
  returning id into v_msg_id;

  return jsonb_build_object(
    'ok', true,
    'ticket_id', v_ticket.id,
    'message_id', v_msg_id
  );
end;
$$;

revoke all on function public.support_create_ticket_message(text, text, text, uuid, text) from public;
grant execute on function public.support_create_ticket_message(text, text, text, uuid, text) to anon, authenticated;

create or replace function public.support_list_my_tickets(p_client_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := nullif(btrim(coalesce(p_client_token, '')), '');
  v_items jsonb;
begin
  if v_uid is null and (v_token is null or length(v_token) < 16) then
    return '[]'::jsonb;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'user_id', t.user_id,
        'sender_name', t.sender_name,
        'issue_category', t.issue_category,
        'status', t.status,
        'created_at', t.created_at,
        'updated_at', t.updated_at,
        'last_message_at', t.last_message_at,
        'closed_at', t.closed_at,
        'messages', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', m.id,
                'sender_role', m.sender_role,
                'sender_name', m.sender_name,
                'sender_username', m.sender_username,
                'body', m.body,
                'created_at', m.created_at
              )
              order by m.created_at asc
            )
            from public.support_messages m
            where m.ticket_id = t.id
          ),
          '[]'::jsonb
        )
      )
      order by
        case when t.status = 'closed' then 1 else 0 end asc,
        coalesce(t.closed_at, t.last_message_at) desc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.support_tickets t
  where
    (v_uid is not null and t.user_id = v_uid)
    or (v_token is not null and length(v_token) >= 16 and t.client_token = v_token);

  return v_items;
end;
$$;

revoke all on function public.support_list_my_tickets(text) from public;
grant execute on function public.support_list_my_tickets(text) to anon, authenticated;

-- 6. Admin & Support Staff RPCs (accessible to all admin_users via public.is_admin())
create or replace function public.admin_list_support_tickets(p_status text default 'all')
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_filter text := lower(btrim(coalesce(p_status, 'all')));
  v_items jsonb;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'user_id', t.user_id,
        'sender_name', coalesce(p.display_name, t.sender_name),
        'sender_username', p.username,
        'sender_email', u.email,
        'issue_category', t.issue_category,
        'status', t.status,
        'created_at', t.created_at,
        'updated_at', t.updated_at,
        'last_message_at', t.last_message_at,
        'closed_at', t.closed_at,
        'messages', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', m.id,
                'sender_role', m.sender_role,
                'sender_user_id', m.sender_user_id,
                'sender_name', m.sender_name,
                'sender_username', m.sender_username,
                'body', m.body,
                'created_at', m.created_at
              )
              order by m.created_at asc
            )
            from public.support_messages m
            where m.ticket_id = t.id
          ),
          '[]'::jsonb
        )
      )
      order by
        case when t.status = 'open' then 0 when t.status = 'answered' then 1 else 2 end asc,
        t.last_message_at desc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.support_tickets t
  left join public.profiles p on p.user_id = t.user_id
  left join auth.users u on u.id = t.user_id
  where
    v_filter = 'all'
    or (v_filter = 'active' and t.status in ('open', 'answered'))
    or t.status = v_filter;

  return v_items;
end;
$$;

revoke all on function public.admin_list_support_tickets(text) from public;
grant execute on function public.admin_list_support_tickets(text) to authenticated;

create or replace function public.admin_reply_support_ticket(
  p_ticket_id uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_ticket public.support_tickets%rowtype;
  v_admin_name text;
  v_admin_username text;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'غير مصرح لك بالرد على رسائل الدعم.');
  end if;

  if v_body = '' or char_length(v_body) > 2000 then
    return jsonb_build_object('ok', false, 'message', 'اكتب نص الرد (بحد أقصى 2000 حرف).');
  end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id;
  if v_ticket.id is null then
    return jsonb_build_object('ok', false, 'message', 'المحادثة غير موجودة.');
  end if;

  if v_ticket.status = 'closed' then
    return jsonb_build_object('ok', false, 'message', 'تم إنهاء هذه المحادثة بالفعل.');
  end if;

  select
    coalesce(nullif(p.display_name, ''), a.admin_username, 'دعم Spotly'),
    coalesce(a.admin_username, p.username, 'spotlyadmin')
  into v_admin_name, v_admin_username
  from public.admin_users a
  left join public.profiles p on p.user_id = a.user_id
  where a.user_id = v_uid;

  insert into public.support_messages (
    ticket_id,
    sender_role,
    sender_user_id,
    sender_name,
    sender_username,
    body
  )
  values (
    v_ticket.id,
    'support',
    v_uid,
    coalesce(v_admin_name, 'دعم Spotly'),
    coalesce(v_admin_username, 'spotlyadmin'),
    v_body
  );

  update public.support_tickets
  set status = 'answered',
      last_message_at = now(),
      updated_at = now()
  where id = v_ticket.id;

  return jsonb_build_object('ok', true, 'message', 'تم إرسال الرد للمستخدم بنجاح.');
end;
$$;

revoke all on function public.admin_reply_support_ticket(uuid, text) from public;
grant execute on function public.admin_reply_support_ticket(uuid, text) to authenticated;

create or replace function public.admin_close_support_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ticket public.support_tickets%rowtype;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'غير مصرح لك بإنهاء المحادثة.');
  end if;

  select * into v_ticket from public.support_tickets where id = p_ticket_id;
  if v_ticket.id is null then
    return jsonb_build_object('ok', false, 'message', 'المحادثة غير موجودة.');
  end if;

  if v_ticket.status = 'closed' then
    return jsonb_build_object('ok', true, 'already_closed', true, 'message', 'المحادثة منتهية بالفعل.');
  end if;

  update public.support_tickets
  set status = 'closed',
      closed_at = now(),
      closed_by = v_uid,
      updated_at = now()
  where id = v_ticket.id;

  return jsonb_build_object('ok', true, 'message', 'تم إنهاء المحادثة وتحديث الدعم الفني لدى المستخدم.');
end;
$$;

revoke all on function public.admin_close_support_ticket(uuid) from public;
grant execute on function public.admin_close_support_ticket(uuid) to authenticated;

create or replace function public.support_delete_my_ticket(
  p_ticket_id uuid,
  p_client_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := nullif(btrim(coalesce(p_client_token, '')), '');
  v_deleted_id uuid;
begin
  if v_uid is null and (v_token is null or length(v_token) < 16) then
    return jsonb_build_object('ok', false, 'message', 'تعذر التحقق من صلاحية حذف المحادثة.');
  end if;

  delete from public.support_tickets t
  where t.id = p_ticket_id
    and (
      (v_uid is not null and t.user_id = v_uid)
      or (v_token is not null and length(v_token) >= 16 and t.client_token = v_token)
    )
  returning t.id into v_deleted_id;

  if v_deleted_id is null then
    return jsonb_build_object('ok', false, 'message', 'المحادثة غير موجودة أو تم حذفها بالفعل.');
  end if;

  return jsonb_build_object('ok', true, 'ticket_id', v_deleted_id, 'message', 'تم حذف المحادثة.');
end;
$$;

revoke all on function public.support_delete_my_ticket(uuid, text) from public;
grant execute on function public.support_delete_my_ticket(uuid, text) to anon, authenticated;

create or replace function public.admin_delete_support_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted_id uuid;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'غير مصرح لك بحذف محادثات الدعم.');
  end if;

  delete from public.support_tickets
  where id = p_ticket_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    return jsonb_build_object('ok', false, 'message', 'المحادثة غير موجودة.');
  end if;

  return jsonb_build_object('ok', true, 'ticket_id', v_deleted_id, 'message', 'تم حذف المحادثة من السجل.');
end;
$$;

revoke all on function public.admin_delete_support_ticket(uuid) from public;
grant execute on function public.admin_delete_support_ticket(uuid) to authenticated;

notify pgrst, 'reload schema';
