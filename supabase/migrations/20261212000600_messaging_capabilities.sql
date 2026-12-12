begin;

set local lock_timeout='5s';

alter table campuslink_private.messages add column request_digest bytea;


create function campuslink_private.can_contact_club(p_kind text,p_club uuid,p_actor uuid,p_contact uuid,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
  select coalesce(p_actor<>p_contact
    and campuslink_private.student_profile_complete(p_actor)
    and campuslink_private.student_profile_complete(p_contact)
    and case p_kind
      when 'membership' then exists(select from public.club_membership_settings s where s.club_id=p_club and s.mode='restricted')
        and campuslink_private.has_club_management_permission(p_club,p_contact,'manage_invitations',p_at)
        and campuslink_private.club_message_start(p_club,p_actor,p_at) is null
        and not exists(select from public.club_rejoin_restrictions r where r.club_id=p_club and r.student_id=p_actor)
      when 'club' then campuslink_private.club_message_start(p_club,p_actor,p_at) is not null
        and campuslink_private.club_message_start(p_club,p_contact,p_at) is not null
        and (campuslink_private.has_club_management_permission(p_club,p_actor,'post_club',p_at)
          or campuslink_private.has_club_management_permission(p_club,p_contact,'post_club',p_at))
      else false end,false)
$$;
revoke all on function campuslink_private.can_contact_club(text,uuid,uuid,uuid,timestamptz)
  from public,anon,authenticated,service_role;

create function public.campuslink_club_message_targets(p_club uuid,p_members uuid[],p_management boolean default false)
returns setof uuid language sql stable security definer set search_path='' as $$
  select distinct member.id from unnest(p_members) member(id)
  where cardinality(p_members) between 1 and 50 and p_management is not null
    and (not p_management or campuslink_private.has_club_management_permission(p_club,auth.uid(),'post_club',statement_timestamp()))
    and campuslink_private.can_contact_club('club',p_club,auth.uid(),member.id,statement_timestamp())
$$;
revoke all on function public.campuslink_club_message_targets(uuid,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.campuslink_club_message_targets(uuid,uuid[],boolean) to authenticated;


create or replace function public.open_campuslink_message(p_kind text,p_subject uuid,p_contact uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  other_actor uuid;
  first_actor uuid := actor;
  label text;
  result uuid;
  moment timestamptz;
begin
  if not coalesce(campuslink_private.student_profile_complete(actor),false) then
    raise exception using errcode='42501',message='Messaging access denied.';
  end if;
  if p_kind='marketplace' and p_contact is null then
    select l.seller_id,l.title into other_actor,label from public.marketplace_listings l
    where l.id=p_subject and l.status='Available' for share;
  elsif p_kind='university' and campuslink_private.is_platform_administrator() and p_subject=p_contact then
    other_actor := p_contact;
  elsif p_kind in ('club','membership','group') then
    perform from public.clubs c where c.id=p_subject and c.status='active' for update;
    if not found then raise exception using errcode='42501',message='Messaging access denied.'; end if;
    moment := clock_timestamp();
    if p_kind='group' and campuslink_private.club_message_start(p_subject,actor,moment) is not null then
      return p_subject;
    elsif p_kind='membership' and campuslink_private.can_contact_club(p_kind,p_subject,actor,p_contact,moment) then
      other_actor := p_contact;
    elsif p_kind='club' and campuslink_private.can_contact_club(p_kind,p_subject,actor,p_contact,moment) then
      first_actor := least(actor,p_contact);
      other_actor := greatest(actor,p_contact);
    end if;
  end if;
  if other_actor is null or actor=p_contact or first_actor=other_actor
    or not coalesce(campuslink_private.student_profile_complete(other_actor),false)
    or not coalesce(campuslink_private.student_profile_complete(first_actor),false) then
    raise exception using errcode='42501',message='Messaging access denied.';
  end if;
  insert into campuslink_private.message_threads(kind,subject,initiator,recipient,snapshot)
  values(p_kind,p_subject,first_actor,other_actor,label)
  on conflict (kind,subject,initiator,recipient) do nothing returning id into result;
  return coalesce(result,(select id from campuslink_private.message_threads
    where kind=p_kind and subject=p_subject and initiator=first_actor and recipient=other_actor));
end;
$$;

create or replace function public.campuslink_club_contacts(p_club uuid,p_for_invitation boolean)
returns table(id uuid,name text,role text,can_message boolean)
language sql stable security definer set search_path='' as $$
  with club as (
    select c.id,c.leader_id
    from public.clubs c where p_for_invitation is not null and c.id=p_club and c.status='active'
      and campuslink_private.is_verified_student(auth.uid())
      and (not p_for_invitation or exists(select from public.club_membership_settings s where s.club_id=c.id and s.mode='restricted'))
  ), officers as (
    select c.id club_id,o.student_id,o.title from club c
    join public.club_officer_appointments o on o.club_id=c.id and o.status='accepted'
      and campuslink_private.officer_membership_current(c.id,o.student_id,o.membership_term_id,statement_timestamp())
    where o.student_id is distinct from c.leader_id
      and case when p_for_invitation then campuslink_private.has_club_management_permission(c.id,o.student_id,'manage_invitations',statement_timestamp())
               else lower(btrim(o.title))='secretary' end
  ), contacts as (
    select c.id club_id,c.leader_id student,'Club Leader' role from club c
    union all select club_id,student_id,title from officers
  )
  select p.id,p.full_name,v.role,
    campuslink_private.can_contact_club(case when p_for_invitation then 'membership' else 'club' end,
      v.club_id,auth.uid(),p.id,statement_timestamp())
  from contacts v join public.profiles p on p.id=v.student
  where campuslink_private.is_verified_student(p.id)
    and (not p_for_invitation or campuslink_private.has_club_management_permission(v.club_id,p.id,'manage_invitations',statement_timestamp()))
  order by (v.role='Club Leader') desc,p.full_name,p.id limit 30
$$;

create or replace function public.campuslink_message_inbox(p_scope text,p_club uuid default null,p_search text default '',
  p_filter text default 'all',p_offset integer default 0) returns jsonb
language sql stable security definer set search_path='' as $$
  with eligible as materialized (
    select t,s.since from campuslink_private.message_threads t
    cross join lateral (select campuslink_private.message_access(t,p_scope,p_club,false,statement_timestamp()) as since) s
    where (t.kind='group' or auth.uid() in (t.initiator,t.recipient)) and s.since is not null
  ), headers as materialized (
    select campuslink_private.thread_header(t,p_scope,since) as h from eligible
  ), page as (
    select h from headers where (p_filter='all' or (p_filter='unread' and (h->>'unread')::boolean)
      or (p_filter='clubs' and h->>'kind' in ('group','club','membership'))
      or (p_filter='enquiries' and h->>'kind' in ('club','membership')) or h->>'kind'=p_filter)
      and strpos(lower(concat_ws(' ',h->>'name',h->>'context')),lower(left(btrim(coalesce(p_search,'')),120)))>0
    order by (h->>'activity')::timestamptz desc,h->>'id'
    limit 31 offset greatest(0,coalesce(p_offset,0))
  )
  select jsonb_build_object('threads',coalesce((select jsonb_agg(h order by (h->>'activity')::timestamptz desc,h->>'id') from page),'[]'::jsonb),
    'unread',exists(select from headers where (h->>'unread')::boolean))
$$;

create or replace function public.campuslink_message_history(p_scope text,p_club uuid,p_thread uuid,p_before bigint default null,
  p_after bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  t campuslink_private.message_threads;
  since timestamptz;
  first_unread bigint;
  entries jsonb;
begin
  if (p_before is not null and p_after is not null)
    or coalesce(p_before,1)<1 or coalesce(p_after,0)<0 or p_after=9223372036854775807 then
    raise exception using errcode='22023',message='Invalid conversation page.';
  end if;
  select * into t from campuslink_private.message_threads where id=p_thread;
  since := campuslink_private.message_access(t,p_scope,p_club,false,statement_timestamp());
  if t.id is null or since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  if p_before is null and p_after is null then
    select min(m.id) into first_unread from campuslink_private.messages m
    where m.thread_id=t.id and m.created_at>=since and m.author<>auth.uid() and m.removed is null
      and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=m.id);
  end if;
  with page as (
    select m from campuslink_private.messages m
    where m.thread_id=t.id and m.created_at>=since and (p_before is null or m.id<p_before)
      and (coalesce(p_after,first_unread) is null or m.id>=coalesce(p_after+1,first_unread))
    order by case when coalesce(p_after,first_unread) is not null then m.id end asc,m.id desc limit 41
  ) select coalesce(jsonb_agg(campuslink_private.message_json(m,since) order by (m).id),'[]') into entries from page;
  return jsonb_build_object('thread',campuslink_private.thread_header(t,p_scope,since),'messages',entries,
    'first_unread',first_unread::text,
    'invitee',case when p_scope='club' and t.kind='membership' and t.recipient=auth.uid()
      and campuslink_private.club_message_start(t.subject,t.initiator,statement_timestamp()) is null
      then t.initiator end,
    'earlier',exists(select from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since and m.id<(entries->0->>'id')::bigint),
    'later',exists(select from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since and m.id>(entries->-1->>'id')::bigint),
    'can_write',campuslink_private.message_access(t,p_scope,p_club,true,statement_timestamp()) is not null,
    'can_moderate',t.kind='group' and exists(select from public.clubs c where c.id=t.subject and c.leader_id=auth.uid()));
end;
$$;

create or replace function campuslink_private.message_access(
  t campuslink_private.message_threads, scope text, club_id uuid, writing boolean, at_time timestamptz
) returns timestamptz language plpgsql stable set search_path='' as $$
declare
  actor uuid := auth.uid();
begin
  if not coalesce(campuslink_private.student_profile_complete(actor),false) then return null; end if;
  if scope='administrator' then
    if t.kind <> 'university' or t.initiator <> actor or not campuslink_private.is_platform_administrator() then return null; end if;
  elsif scope='club' then
    if t.kind not in ('group','club','membership') or t.subject is distinct from club_id
       or not campuslink_private.has_club_management_permission(t.subject,actor,
          case when t.kind='membership' then 'manage_invitations' else 'post_club' end,at_time) then return null; end if;
  elsif scope is distinct from 'student' then return null;
  elsif t.kind='university' and t.recipient<>actor then return null;
  end if;

  if t.kind='group' then return campuslink_private.club_message_start(t.subject,actor,at_time); end if;
  if actor not in (t.initiator,t.recipient) then return null; end if;
  if writing then
    if not campuslink_private.student_profile_complete(t.initiator) or not campuslink_private.student_profile_complete(t.recipient) then return null; end if;
    if t.kind='marketplace' and not exists(select from public.marketplace_listings l
          where l.id=t.subject and l.seller_id=t.recipient and l.status in ('Available','Reserved')) then return null; end if;
    if t.kind='university' and not exists(select from campuslink_private.platform_administrators a
          where a.user_id=t.initiator and campuslink_private.is_verified_student(a.user_id)) then return null; end if;
    if t.kind='membership' and (exists(select from public.club_rejoin_restrictions r where r.club_id=t.subject and r.student_id=t.initiator) or not exists(select from public.club_membership_settings s
          where s.club_id=t.subject and s.mode='restricted') or not campuslink_private.has_club_management_permission(
          t.subject,t.recipient,'manage_invitations',at_time)) then return null; end if;
    if t.kind='club' and (campuslink_private.club_message_start(t.subject,t.initiator,at_time) is null
       or campuslink_private.club_message_start(t.subject,t.recipient,at_time) is null
       or not (campuslink_private.has_club_management_permission(t.subject,t.initiator,'post_club',at_time)
            or campuslink_private.has_club_management_permission(t.subject,t.recipient,'post_club',at_time))) then return null; end if;
  end if;
  return '-infinity'::timestamptz;
end;
$$;

create or replace function public.campuslink_message_mutation(p_scope text,p_club uuid,p_thread uuid,p_action text,
  p_id bigint default null,p_version integer default null,p_body text default null,p_request uuid default null,
  p_parent bigint default null,p_seen bigint[] default null,p_explanation text default null) returns text
language plpgsql security definer set search_path='' as $$
declare
  t campuslink_private.message_threads;
  target campuslink_private.messages;
  since timestamptz;
  moment timestamptz;
  actor uuid := auth.uid();
  content text := btrim(p_body);
  payload_digest bytea := case when p_action='send' and char_length(content) between 1 and 4000
    then pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(content,p_parent)::text,'UTF8')) end;
begin
  -- Serialize with actor verification changes before taking Club or listing locks.
  perform from auth.users where id=actor for share;
  if not found then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  -- Take the same club row lock used by membership and officer mutations, before locking the thread.
  select * into t from campuslink_private.message_threads where id=p_thread;
  if t.kind in ('group','club','membership') then
    perform from public.clubs c where c.id=t.subject for update;
  elsif t.kind='marketplace' then
    perform from public.marketplace_listings l where l.id=t.subject for share;
  elsif t.kind='university' then
    perform from campuslink_private.platform_administrators a where a.user_id=t.initiator for share;
  end if;
  select * into t from campuslink_private.message_threads where id=p_thread for update;
  moment := clock_timestamp();
  since := campuslink_private.message_access(t,p_scope,p_club,false,moment);
  if t.id is null or since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  if p_action='read' then
    if coalesce(cardinality(p_seen),0)>50 then raise exception using errcode='22023',message='Too many messages.'; end if;
    insert into campuslink_private.message_reads(viewer,message_id)
    select actor,m.id from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since
      and m.id=any(p_seen) and m.author<>actor on conflict do nothing;
    return null;
  end if;
  if p_action='send' then
    select * into target from campuslink_private.messages m where m.thread_id=t.id and m.author=actor
      and m.request_id=p_request and m.created_at>=since;
    if found then
      if payload_digest is null
        or (target.request_digest is not null and target.request_digest<>payload_digest) then
        raise exception using errcode='PT409',message='This send request already identifies another message.';
      end if;
      return target.id::text;
    end if;
  else
    select * into target from campuslink_private.messages m where m.thread_id=t.id and m.id=p_id and m.created_at>=since;
    if not found then raise exception using errcode='42501',message='Message unavailable.'; end if;
  end if;
  if p_action='report' and p_scope='student' and t.kind<>'group' and target.author<>actor and target.removed is null then
    insert into campuslink_private.message_reports(message_id,reporter,reason,explanation)
    values(target.id,actor,content,coalesce(p_explanation,'')) on conflict (reporter,message_id) do nothing;
    return target.id::text;
  end if;
  if campuslink_private.message_access(t,p_scope,p_club,true,moment) is null then
    raise exception using errcode='42501',message='This conversation is read-only.';
  end if;
  if p_action='send' and p_request is not null and char_length(content) between 1 and 4000 and (
    p_parent is null or exists(select from campuslink_private.messages m
      where m.thread_id=t.id and m.id=p_parent and m.created_at>=since and m.removed is null)) then
    insert into campuslink_private.messages(thread_id,author,request_id,parent_id,body,created_at,request_digest)
    values(t.id,actor,p_request,p_parent,content,moment,payload_digest) returning id into target.id;
  elsif p_action='edit' and target.author=actor and target.removed is null and target.version=p_version
     and char_length(content) between 1 and 4000 then
    update campuslink_private.messages set body=content,edited_at=moment,version=version+1 where id=target.id;
  elsif p_action='delete' and target.author=actor and target.removed is null and target.version=p_version then
    update campuslink_private.messages set body=null,removed='deleted',version=version+1 where id=target.id;
  elsif p_action='moderate' and t.kind='group' and target.author<>actor and target.removed is null
     and target.version=p_version and char_length(content) between 1 and 500
     and exists(select from public.clubs c where c.id=t.subject and c.leader_id=actor) then
    update campuslink_private.messages set body=null,removed='moderated',version=version+1 where id=target.id;
    insert into campuslink_private.message_removals(message_id,actor,reason) values(target.id,actor,content);
  else
    raise exception using errcode='42501',message='Message action unavailable. Refresh the conversation and try again.';
  end if;
  return target.id::text;
end;
$$;

commit;
