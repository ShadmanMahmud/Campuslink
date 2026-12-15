begin;
set local lock_timeout='5s';

create table campuslink_private.marketplace_message_versions (
  message_id bigint not null references campuslink_private.messages(id),
  version integer not null,
  snapshot jsonb not null,
  actor uuid,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(message_id,version)
);
alter table campuslink_private.marketplace_message_versions enable row level security;
revoke all on campuslink_private.marketplace_message_versions from public,anon,authenticated,service_role;
create trigger marketplace_message_versions_immutable before update or delete on campuslink_private.marketplace_message_versions
  for each row execute function campuslink_private.club_event_immutable_record();

create function campuslink_private.marketplace_message_snapshot(m campuslink_private.messages)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('id',m.id::text,'author',m.author,'body',m.body,'version',m.version,
    'created_at',m.created_at,'edited_at',m.edited_at,'removed',m.removed)
$$;
create function campuslink_private.capture_marketplace_message_version()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from campuslink_private.message_threads where id=new.thread_id and kind='marketplace') then return new; end if;
  if tg_op='UPDATE' then
    insert into campuslink_private.marketplace_message_versions(message_id,version,snapshot)
    values(old.id,old.version,campuslink_private.marketplace_message_snapshot(old)) on conflict do nothing;
  end if;
  insert into campuslink_private.marketplace_message_versions(message_id,version,snapshot,actor)
  values(new.id,new.version,campuslink_private.marketplace_message_snapshot(new),auth.uid());
  return new;
end;
$$;
create trigger capture_marketplace_message_version after insert or update on campuslink_private.messages
  for each row execute function campuslink_private.capture_marketplace_message_version();
revoke all on function campuslink_private.marketplace_message_snapshot(campuslink_private.messages),
  campuslink_private.capture_marketplace_message_version() from public,anon,authenticated,service_role;

-- Import only recorded facts. Legacy reports did not capture the body or
-- listing revision at submission, so both evidence fields stay null.
insert into campuslink_private.moderation_cases(target_kind,target_key,reported_student,subject_scope,title,created_at,updated_at)
select 'message',m.id::text,m.author,t.subject,coalesce(t.snapshot,'Marketplace message'),min(r.created_at),max(r.created_at)
from campuslink_private.message_reports r join campuslink_private.messages m on m.id=r.message_id
join campuslink_private.message_threads t on t.id=m.thread_id and t.kind='marketplace'
group by m.id,m.author,t.subject,t.snapshot;
insert into campuslink_private.moderation_reports(id,case_id,reporter,reason,explanation,recorded_at)
select r.id,c.id,r.reporter,r.reason,r.explanation,r.created_at
from campuslink_private.message_reports r join campuslink_private.moderation_cases c
  on c.target_kind='message' and c.target_key=r.message_id::text;

create function public.submit_moderation_report(p_kind text,p_scope uuid,p_item text,p_reason text,
  p_explanation text default '',p_revision text default null,p_support text[] default '{}')
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); subject uuid; scope_id uuid; key text; label text; target_version text;
  q campuslink_private.academic_questions; r campuslink_private.academic_replies;
  l public.marketplace_listings; t campuslink_private.message_threads; m campuslink_private.messages;
  case_id uuid; report_id uuid; evidence_id uuid; captured jsonb; confidential jsonb; selected_messages jsonb;
  since timestamptz; last_hour integer; last_day integer; moment timestamptz;
begin
  if p_kind is null or p_kind not in ('listing','conversation','message','question','reply') or p_scope is null
    or p_reason is null or length(coalesce(p_explanation,''))>2000 or coalesce(cardinality(p_support),0)>5
    or (p_kind not in ('message','conversation') and coalesce(cardinality(p_support),0)>0)
    or (p_kind not in ('reply','message') and p_item is not null)
    or (p_kind='message' and (p_item is null or p_item !~ '^[1-9][0-9]{0,17}$'))
    or (p_kind='reply' and (p_item is null or p_item !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
    or exists(select from unnest(p_support) s where s is null or s !~ '^[1-9][0-9]{0,17}:[1-9][0-9]{0,8}$') then
    raise exception using errcode='22023',message='Check the report target and evidence.';
  end if;
  if not (p_reason=any(case when p_kind in ('question','reply') then array[
    'Harassment or bullying','Suspected academic misconduct','Inappropriate content',
    'Unauthorized disclosure of personal information','Spam','Deliberately misleading content','Other'] else array[
    'Suspected counterfeit products','Scam or fraud','Misleading information','Prohibited items','Harassment','Spam',
    'Unsafe Meetup Arrangement','Suspicious Payment Request','Other'] end))
    or (p_reason='Other' and length(btrim(coalesce(p_explanation,'')))=0) then
    raise exception using errcode='22023',message='Choose a report reason and explain Other.';
  end if;
  perform from auth.users where id=actor for share;
  if not found or not coalesce(campuslink_private.student_profile_complete(actor),false) then
    raise exception using errcode='42501',message='Reporting requires an eligible student account.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,519235));
  moment:=clock_timestamp();
  select count(*) filter(where recorded_at>moment-interval '1 hour'),count(*)
    into last_hour,last_day from campuslink_private.moderation_reports
    where reporter=actor and recorded_at>moment-interval '1 day';
  if last_hour>=5 or last_day>=15 then
    raise exception using errcode='PT429',message='Report limit reached. Try again later.';
  end if;

  if p_kind in ('question','reply') then
    select * into q from campuslink_private.academic_questions where id=p_scope and removed_at is null for share;
    if q.id is null then raise exception using errcode='42501',message='Content unavailable for reporting.'; end if;
    label:=q.title; scope_id:=q.id;
    if p_kind='question' then
      subject:=q.author_id; key:=q.id::text; target_version:=q.version::text;
      captured:=campuslink_private.forum_snapshot(q);
    else
      select * into r from campuslink_private.academic_replies where id=p_item::uuid and question_id=q.id
        and hidden_at is null and removed_at is null;
      subject:=r.author_id; key:=r.id::text; target_version:=r.version::text;
      captured:=campuslink_private.forum_snapshot(r);
    end if;
  elsif p_kind='listing' then
    select * into l from public.marketplace_listings where id=p_scope for share;
    if l.id is not null then
      perform campuslink_private.marketplace_seller_lock(l.seller_id);
      if campuslink_private.marketplace_can_trade(l) then
        select e.id into evidence_id from campuslink_private.marketplace_listing_evidence e where e.listing_id=l.id
          order by e.recorded_at desc,e.id desc limit 1;
        target_version:=l.listing_revision::text;
        label:=l.title;
      else
        select e.id,coalesce(e.details->>'title',thread.snapshot) into evidence_id,label
        from campuslink_private.message_threads thread left join campuslink_private.marketplace_listing_evidence e
          on e.id=thread.marketplace_evidence_id and e.listing_id=l.id and e.seller_id=l.seller_id
        where thread.kind='marketplace' and thread.subject=l.id and thread.initiator=actor and thread.recipient=l.seller_id;
        if not found then raise exception using errcode='42501',message='Content unavailable for reporting.'; end if;
      end if;
      subject:=l.seller_id; scope_id:=l.id; key:=l.id::text;
      captured:=jsonb_build_object('listing_status',l.status,'version',target_version);
    end if;
  else
    select * into t from campuslink_private.message_threads where id=p_scope and kind='marketplace';
    if t.id is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
    perform from public.marketplace_listings where id=t.subject for share;
    perform campuslink_private.marketplace_seller_lock(t.recipient);
    perform from campuslink_private.message_threads where id=t.id for share;
    since:=campuslink_private.message_access(t,'student',null,false,moment);
    if since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
    scope_id:=t.subject; label:=t.snapshot;
    if p_kind='message' then
      select * into m from campuslink_private.messages where id=p_item::bigint and thread_id=t.id and created_at>=since;
      subject:=m.author; key:=m.id::text; target_version:=m.version::text;
    else
      subject:=case when actor=t.initiator then t.recipient else t.initiator end;
      key:=t.id::text;
    end if;
    if exists(select from unnest(p_support) s where not exists (
      select from campuslink_private.messages where id=split_part(s,':',1)::bigint and thread_id=t.id and created_at>=since
        and removed is null and version=split_part(s,':',2)::integer)) then
      raise exception using errcode='42501',message='Supporting message unavailable.';
    end if;
    select coalesce(jsonb_agg(campuslink_private.marketplace_message_snapshot(e)-'author' order by e.id),'[]') into selected_messages
      from campuslink_private.messages e where e.thread_id=t.id and (e.id::text||':'||e.version::text)=any(p_support)
      and e.id is distinct from m.id;
    confidential:=jsonb_build_object('thread',t.id,'message',
      case when m.id is not null then campuslink_private.marketplace_message_snapshot(m)-'author' end,'support',selected_messages);
    evidence_id:=t.marketplace_evidence_id;
  end if;
  if subject is null or subject=actor then raise exception using errcode='42501',message='Content unavailable for reporting.'; end if;
  if p_revision is not null and p_revision is distinct from target_version then
    raise exception using errcode='PT409',message='The content changed. Refresh before reporting.';
  end if;

  insert into campuslink_private.moderation_cases(target_kind,target_key,reported_student,subject_scope,title)
    values(p_kind,key,subject,scope_id,coalesce(label,'Marketplace evidence unavailable'))
    on conflict(target_kind,target_key,reported_student) do nothing returning id into case_id;
  if case_id is null then
    select c.id into case_id from campuslink_private.moderation_cases c
      where c.target_kind=p_kind and c.target_key=key and c.reported_student=subject;
  end if;
  insert into campuslink_private.moderation_reports(case_id,reporter,reason,explanation,captured,listing_evidence,confidential)
    values(case_id,actor,p_reason,btrim(coalesce(p_explanation,'')),captured,evidence_id,confidential)
    on conflict do nothing returning id into report_id;
  if report_id is null then raise exception using errcode='PT409',message='You already reported this content.'; end if;
  update campuslink_private.moderation_cases set revision=gen_random_uuid(),updated_at=clock_timestamp()
    where id=case_id and status in ('pending','under_review');
  return report_id;
end;
$$;
revoke all on function public.submit_moderation_report(text,uuid,text,text,text,text,text[]) from public,anon,authenticated,service_role;
grant execute on function public.submit_moderation_report(text,uuid,text,text,text,text,text[]) to authenticated;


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
  if p_action='report' and p_scope='student' and p_club is null and exists (
    select from campuslink_private.message_threads where id=p_thread and kind='marketplace') then
    perform public.submit_moderation_report('message',p_thread,p_id::text,content,p_explanation,p_version::text);
    return p_id::text;
  end if;
  -- Serialize with actor verification changes before taking Club or listing locks.
  perform from auth.users where id=actor for share;
  if not found then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  -- Take the same club row lock used by membership and officer mutations, before locking the thread.
  select * into t from campuslink_private.message_threads where id=p_thread;
  if t.kind in ('group','club','membership') then
    perform from public.clubs c where c.id=t.subject for update;
  elsif t.kind='marketplace' then
    perform from public.marketplace_listings l where l.id=t.subject for share;
    perform campuslink_private.marketplace_seller_lock(t.recipient);
  elsif t.kind='university' then
    if campuslink_private.lock_administrator_authority(t.initiator) is null and p_scope='administrator' then
      raise exception using errcode='42501',message='Current administrator authorization is required.';
    end if;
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
  if p_action='report' and p_scope='student' and t.kind not in ('group','marketplace') and target.author<>actor and target.removed is null then
    if content in ('Unsafe Meetup Arrangement','Suspicious Payment Request') and t.kind<>'marketplace' then
      raise exception using errcode='22023',message='Choose a report reason for this conversation.';
    end if;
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

create or replace function public.campuslink_message_reports(p_search text default '',p_offset integer default 0)
returns table(id uuid, created_at timestamptz, reason text, explanation text, body text, kind text)
language sql stable security definer set search_path='' as $$
  select r.id,r.created_at,r.reason,r.explanation,m.body,t.kind
  from campuslink_private.message_reports r join campuslink_private.messages m on m.id=r.message_id
  join campuslink_private.message_threads t on t.id=m.thread_id
  where campuslink_private.is_platform_administrator() and t.kind<>'marketplace'
    and strpos(lower(r.reason),lower(left(btrim(coalesce(p_search,'')),120)))>0
  order by r.created_at desc,r.id limit 31 offset greatest(0,coalesce(p_offset,0))
$$;

commit;
