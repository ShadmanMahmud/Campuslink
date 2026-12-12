begin;
set local lock_timeout = '5s';

create table campuslink_private.message_threads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('marketplace','group','club','membership','university')),
  subject uuid not null,
  initiator uuid not null,
  recipient uuid not null,
  snapshot text,
  created_at timestamptz not null default clock_timestamp(),
  unique (kind, subject, initiator, recipient),
  check (initiator <> recipient or kind = 'group'),
  check (kind <> 'group' or (subject = id and initiator = id and recipient = id))
);
create index message_threads_recipient on campuslink_private.message_threads(recipient, kind);
create index message_threads_initiator on campuslink_private.message_threads(initiator, kind);
create table campuslink_private.messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references campuslink_private.message_threads(id),
  author uuid not null,
  request_id uuid not null,
  parent_id bigint,
  body text,
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  version integer not null default 1,
  removed text check (removed in ('deleted','moderated')),
  unique (thread_id, id),
  unique (thread_id, author, request_id),
  foreign key (thread_id, parent_id) references campuslink_private.messages(thread_id, id),
  check ((removed is not null and body is null) or
         (removed is null and body is not null and char_length(body) between 1 and 4000))
);
create table campuslink_private.message_reads (
  viewer uuid not null,
  message_id bigint not null references campuslink_private.messages(id),
  primary key (viewer, message_id)
);
create table campuslink_private.message_removals (
  message_id bigint primary key references campuslink_private.messages(id),
  actor uuid not null,
  reason text not null,
  removed_at timestamptz not null default clock_timestamp()
);
create table campuslink_private.message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id bigint not null references campuslink_private.messages(id),
  reporter uuid not null,
  reason text not null check (char_length(reason) between 1 and 120),
  explanation text not null check (char_length(explanation) <= 2000),
  created_at timestamptz not null default clock_timestamp(),
  unique (reporter, message_id)
);
alter table campuslink_private.message_threads enable row level security;
alter table campuslink_private.messages enable row level security;
alter table campuslink_private.message_reads enable row level security;
alter table campuslink_private.message_removals enable row level security;
alter table campuslink_private.message_reports enable row level security;
revoke all on campuslink_private.message_threads, campuslink_private.messages,
  campuslink_private.message_reads, campuslink_private.message_removals, campuslink_private.message_reports
  from public, anon, authenticated, service_role;

create function campuslink_private.create_club_message_group() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into campuslink_private.message_threads(id,kind,subject,initiator,recipient,created_at)
  values(new.id,'group',new.id,new.id,new.id,new.created_at) on conflict (id) do nothing;
  return new;
end;
$$;
create trigger create_club_message_group after insert on public.clubs
for each row execute function campuslink_private.create_club_message_group();
insert into campuslink_private.message_threads(id,kind,subject,initiator,recipient,created_at)
select id,'group',id,id,id,created_at from public.clubs;

create function campuslink_private.club_message_start(club_id uuid, actor uuid, at_time timestamptz)
returns timestamptz language sql stable set search_path='' as $$
  with recursive current_term(started) as (
    (select t.started_at from public.club_membership_terms t
     where t.club_id=$1 and t.student_id=actor and t.started_at<=at_time
       and coalesce(t.ended_at,'infinity')>at_time and coalesce(t.expires_at,'infinity')>at_time
     order by t.started_at desc limit 1)
    union
    select t.started_at from public.club_membership_terms t join current_term ct on t.ended_at=ct.started
    where t.club_id=$1 and t.student_id=actor and t.end_reason='renewed' and t.started_at<ct.started
  )
  select coalesce((select min(started) from current_term),
      case when c.leader_id=actor then coalesce(
        (select max(h.changed_at) from public.club_leadership_history h
         where h.club_id=c.id and h.new_leader_id=actor), c.created_at) end)
  from public.clubs c where c.id=$1 and c.status='active'
    and campuslink_private.is_verified_student(actor)
    and not exists(select from public.club_rejoin_restrictions r where r.club_id=c.id and r.student_id=actor)
$$;

create function campuslink_private.message_access(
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
    if t.kind='membership' and (not exists(select from public.club_membership_settings s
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

-- Names come from the authorized projection. No user-supplied sender identity is accepted.
create function campuslink_private.message_json(m campuslink_private.messages, since timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',m.id::text,'body',m.body,'own',m.author=auth.uid(),'created',m.created_at,
      'version',m.version,'edited',m.edited_at is not null,'removed',m.removed,
      'author',coalesce(nullif(btrim(p.full_name),''),'CampusLink member'),
      'author_role',case when t.kind in ('group','club','membership') then (
        select case when c.leader_id=m.author then 'Club Leader' else (
          select o.title from public.club_officer_appointments o where o.club_id=c.id and o.student_id=m.author
          and o.status='accepted' and campuslink_private.officer_membership_current(c.id,o.student_id,o.membership_term_id,statement_timestamp())
          and campuslink_private.is_verified_student(o.student_id) limit 1) end
        from public.clubs c where c.id=t.subject and c.status='active' and campuslink_private.is_verified_student(m.author)
      ) end,
      'unread',m.author<>auth.uid() and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=m.id),
      'quote',(select jsonb_build_object('body',left(q.body,140),'removed',q.removed,
         'author',coalesce(nullif(btrim(qp.full_name),''),'CampusLink member'))
        from campuslink_private.messages q left join public.profiles qp on qp.id=q.author
        where q.id=m.parent_id and q.thread_id=m.thread_id and q.created_at>=since),
      'has_quote',m.parent_id is not null)
  from campuslink_private.message_threads t left join public.profiles p on p.id=m.author where t.id=m.thread_id
$$;

create function public.open_campuslink_message(p_kind text,p_subject uuid,p_contact uuid default null)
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
    elsif p_kind='membership'
      and exists(select from public.club_membership_settings s where s.club_id=p_subject and s.mode='restricted')
      and campuslink_private.has_club_management_permission(p_subject,p_contact,'manage_invitations',moment)
      and campuslink_private.club_message_start(p_subject,actor,moment) is null
      and not exists(select from public.club_rejoin_restrictions r where r.club_id=p_subject and r.student_id=actor) then
      other_actor := p_contact;
    elsif p_kind='club'
      and campuslink_private.club_message_start(p_subject,actor,moment) is not null
      and campuslink_private.club_message_start(p_subject,p_contact,moment) is not null
      and (campuslink_private.has_club_management_permission(p_subject,p_contact,'post_club',moment)
        or campuslink_private.has_club_management_permission(p_subject,actor,'post_club',moment)) then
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

create function campuslink_private.thread_header(t campuslink_private.message_threads, scope text, since timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',t.id,'kind',t.kind,'subject',t.subject,
    'name',case when t.kind='group' then c.name when t.kind='university' and scope='student' then 'University Administration'
      else coalesce(nullif(btrim(p.full_name),''),'CampusLink member') end,
    'context',coalesce(l.title,t.snapshot,c.name),
    'listing_status',case when t.kind='marketplace' then coalesce(l.status::text,'Deleted') end,
    'price',l.price,'cover_path',l.image_paths[1],'seller',l.seller_id,
    'activity',coalesce(m.created_at,greatest(t.created_at,since)),
    'latest',case when m.removed is not null then 'Message unavailable' else left(m.body,110) end,
    'unread',exists(select from campuslink_private.messages u where u.thread_id=t.id and u.created_at>=since and u.author<>auth.uid()
       and u.removed is null and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=u.id)))
  from (select 1) base left join public.clubs c on t.kind in ('club','group','membership') and c.id=t.subject
  left join public.marketplace_listings l on t.kind='marketplace' and l.id=t.subject and l.seller_id=t.recipient
  left join public.profiles p on p.id=case when t.initiator=auth.uid() then t.recipient else t.initiator end and t.kind<>'group'
  left join lateral (select u.body,u.created_at,u.removed from campuslink_private.messages u
    where u.thread_id=t.id and u.created_at>=since order by u.id desc limit 1) m on true
$$;

create function public.campuslink_message_inbox(p_scope text,p_club uuid default null,p_search text default '',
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
  select jsonb_build_object('threads',coalesce((select jsonb_agg(h) from page),'[]'::jsonb),
    'unread',exists(select from headers where (h->>'unread')::boolean))
$$;

create function public.campuslink_message_history(p_scope text,p_club uuid,p_thread uuid,p_before bigint default null,
  p_after bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  t campuslink_private.message_threads;
  since timestamptz;
  first_unread bigint;
  entries jsonb;
begin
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

create function public.campuslink_message_mutation(p_scope text,p_club uuid,p_thread uuid,p_action text,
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
    if found then return target.id::text; end if;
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
    insert into campuslink_private.messages(thread_id,author,request_id,parent_id,body,created_at)
    values(t.id,actor,p_request,p_parent,content,moment) returning id into target.id;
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

create function public.lookup_official_message_students(p_search text,p_offset integer default 0)
returns table(id uuid, name text, student_id text, course text)
language sql stable security definer set search_path='' as $$
  select p.id,p.full_name,p.student_id,p.course from public.profiles p
  where campuslink_private.is_platform_administrator() and p.id<>auth.uid()
    and char_length(btrim(p_search)) between 2 and 120
    and (lower(p.student_id)=lower(btrim(p_search)) or strpos(lower(p.full_name),lower(btrim(p_search)))>0)
    and campuslink_private.student_profile_complete(p.id)
  order by lower(p.full_name),p.id limit 16 offset greatest(0,coalesce(p_offset,0))
$$;

create function public.campuslink_message_reports(p_search text default '',p_offset integer default 0)
returns table(id uuid, created_at timestamptz, reason text, explanation text, body text, kind text)
language sql stable security definer set search_path='' as $$
  select r.id,r.created_at,r.reason,r.explanation,m.body,t.kind
  from campuslink_private.message_reports r join campuslink_private.messages m on m.id=r.message_id
  join campuslink_private.message_threads t on t.id=m.thread_id
  where campuslink_private.is_platform_administrator()
    and strpos(lower(r.reason),lower(left(btrim(coalesce(p_search,'')),120)))>0
  order by r.created_at desc,r.id limit 31 offset greatest(0,coalesce(p_offset,0))
$$;

revoke all on function campuslink_private.create_club_message_group(),
  campuslink_private.club_message_start(uuid,uuid,timestamptz),
  campuslink_private.message_access(campuslink_private.message_threads,text,uuid,boolean,timestamptz),
  campuslink_private.message_json(campuslink_private.messages,timestamptz),
  campuslink_private.thread_header(campuslink_private.message_threads,text,timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.open_campuslink_message(text,uuid,uuid),
  public.campuslink_message_inbox(text,uuid,text,text,integer),
  public.campuslink_message_history(text,uuid,uuid,bigint,bigint),
  public.campuslink_message_mutation(text,uuid,uuid,text,bigint,integer,text,uuid,bigint,bigint[],text),
  public.lookup_official_message_students(text,integer),public.campuslink_message_reports(text,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.open_campuslink_message(text,uuid,uuid),
  public.campuslink_message_inbox(text,uuid,text,text,integer),
  public.campuslink_message_history(text,uuid,uuid,bigint,bigint),
  public.campuslink_message_mutation(text,uuid,uuid,text,bigint,integer,text,uuid,bigint,bigint[],text),
  public.lookup_official_message_students(text,integer),public.campuslink_message_reports(text,integer)
  to authenticated;
commit;
