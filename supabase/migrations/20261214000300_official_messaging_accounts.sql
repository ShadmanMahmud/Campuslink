-- Official Messages use independent administrator authority. Existing thread and message IDs are preserved.

begin;
set local lock_timeout = '5s';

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
  if p_kind is null or (case when p_kind='university' then campuslink_private.lock_administrator_authority(actor) is null
    else not coalesce(campuslink_private.student_profile_complete(actor),false) end) then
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
    or (p_kind<>'university' and not coalesce(campuslink_private.student_profile_complete(first_actor),false)) then
    raise exception using errcode='42501',message='Messaging access denied.';
  end if;
  insert into campuslink_private.message_threads(kind,subject,initiator,recipient,snapshot)
  values(p_kind,p_subject,first_actor,other_actor,label)
  on conflict (kind,subject,initiator,recipient) do nothing returning id into result;
  return coalesce(result,(select id from campuslink_private.message_threads
    where kind=p_kind and subject=p_subject and initiator=first_actor and recipient=other_actor));
end;
$$;

create or replace function campuslink_private.message_access(
  t campuslink_private.message_threads, scope text, club_id uuid, writing boolean, at_time timestamptz
) returns timestamptz language plpgsql stable set search_path='' as $$
declare
  actor uuid := auth.uid();
begin
  if scope='administrator' then
    if t.kind <> 'university' or t.initiator <> actor or not campuslink_private.is_platform_administrator() then return null; end if;
  elsif not coalesce(campuslink_private.student_profile_complete(actor),false) then return null;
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
    if not campuslink_private.student_profile_complete(t.recipient) or
      (case when t.kind='university' then campuslink_private.administrator_authority(t.initiator) is null
        else not campuslink_private.student_profile_complete(t.initiator) end) then return null; end if;
    if t.kind='marketplace' and not exists(select from public.marketplace_listings l
          where l.id=t.subject and l.seller_id=t.recipient and l.status in ('Available','Reserved')) then return null; end if;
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
    perform campuslink_private.lock_administrator_authority(t.initiator);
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

create or replace function campuslink_private.message_json(m campuslink_private.messages, since timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',m.id::text,'body',m.body,'own',m.author=auth.uid(),'created',m.created_at,
      'version',m.version,'edited',m.edited_at is not null,'removed',m.removed,
      'author',coalesce(campuslink_private.account_actor_name(m.author),'CampusLink member'),
      'author_role',case when t.kind in ('group','club','membership') then (
        select case when c.leader_id=m.author then 'Club Leader' else (
          select o.title from public.club_officer_appointments o where o.club_id=c.id and o.student_id=m.author
          and o.status='accepted' and campuslink_private.officer_membership_current(c.id,o.student_id,o.membership_term_id,statement_timestamp())
          and campuslink_private.is_verified_student(o.student_id) limit 1) end
        from public.clubs c where c.id=t.subject and c.status='active' and campuslink_private.is_verified_student(m.author)
      ) end,
      'unread',m.author<>auth.uid() and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=m.id),
      'quote',(select jsonb_build_object('body',left(q.body,140),'removed',q.removed,
         'author',coalesce(campuslink_private.account_actor_name(q.author),'CampusLink member'))
        from campuslink_private.messages q
        where q.id=m.parent_id and q.thread_id=m.thread_id and q.created_at>=since),
      'has_quote',m.parent_id is not null)
  from campuslink_private.message_threads t where t.id=m.thread_id
$$;

commit;
