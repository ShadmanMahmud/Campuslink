begin;
set local lock_timeout='5s';

alter table campuslink_private.moderation_cases add column evidence_reviewed_through timestamptz;
alter table campuslink_private.moderation_reports add column listing_evidence_source text
  check (listing_evidence_source in ('current_listing','conversation_opening','unavailable'));

-- Reports already received since the last recorded outcome stay visible for review.
update campuslink_private.moderation_cases c
set evidence_reviewed_through=(select max(d.recorded_at) from campuslink_private.administrative_decisions d
  where d.entity_type='moderation_case' and d.entity_id=c.id and d.action in ('case_resolved','case_dismissed'));

create function campuslink_private.marketplace_case_protected(p_listing uuid,p_seller uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select from campuslink_private.moderation_cases c
    join campuslink_private.administrative_decisions d on d.id=c.latest_decision and d.protected
    join public.marketplace_listings l on l.id=c.subject_scope
    where c.target_kind in ('listing','conversation','message') and c.status in ('resolved','dismissed')
      and (l.id=p_listing or (p_seller is not null and
        (c.reported_student=p_seller or (l.seller_id=p_seller and l.status in ('Available','Reserved')))))
  )
$$;

create function campuslink_private.check_marketplace_case(p_case uuid,p_listing uuid,p_seller uuid)
returns void language plpgsql set search_path='' as $$
begin
  if p_case is null then return; end if;
  perform from campuslink_private.moderation_cases
  where id=p_case and target_kind in ('listing','conversation','message') and status in ('pending','under_review')
    and (p_listing is null or subject_scope=p_listing)
    and (p_seller is null or (reported_student=p_seller and exists(
      select from public.marketplace_listings l where l.id=subject_scope and l.seller_id=p_seller))) for share;
  if not found then raise exception using errcode='42501',message='An open Marketplace case for this action is required.'; end if;
end;
$$;
revoke all on function campuslink_private.marketplace_case_protected(uuid,uuid),
  campuslink_private.check_marketplace_case(uuid,uuid,uuid) from public,anon,authenticated,service_role;


create or replace function public.submit_moderation_report(p_kind text,p_scope uuid,p_item text,p_reason text,
  p_explanation text default '',p_revision text default null,p_support text[] default '{}')
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); subject uuid; scope_id uuid; key text; label text; target_version text;
  q campuslink_private.academic_questions; r campuslink_private.academic_replies;
  l public.marketplace_listings; t campuslink_private.message_threads; m campuslink_private.messages;
  case_id uuid; report_id uuid; evidence_id uuid; evidence_source text; captured jsonb; confidential jsonb; selected_messages jsonb;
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
        evidence_source:=case when evidence_id is null then 'unavailable' else 'current_listing' end;
        target_version:=l.listing_revision::text;
        label:=l.title;
      else
        select e.id,coalesce(e.details->>'title',thread.snapshot) into evidence_id,label
        from campuslink_private.message_threads thread left join campuslink_private.marketplace_listing_evidence e
          on e.id=thread.marketplace_evidence_id and e.listing_id=l.id and e.seller_id=l.seller_id
        where thread.kind='marketplace' and thread.subject=l.id and thread.initiator=actor and thread.recipient=l.seller_id;
        if not found then raise exception using errcode='42501',message='Content unavailable for reporting.'; end if;
        evidence_source:=case when evidence_id is null then 'unavailable' else 'conversation_opening' end;
      end if;
      subject:=l.seller_id; scope_id:=l.id; key:=l.id::text;
      captured:=jsonb_build_object('listing_status',l.status,'version',target_version);
    end if;
  else
    select * into t from campuslink_private.message_threads where id=p_scope and kind='marketplace';
    if t.id is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
    select * into l from public.marketplace_listings where id=t.subject and seller_id=t.recipient for share;
    perform campuslink_private.marketplace_seller_lock(t.recipient);
    perform from campuslink_private.message_threads where id=t.id for share;
    since:=campuslink_private.message_access(t,'student',null,false,moment);
    if since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
    scope_id:=t.subject; label:=t.snapshot;
    if campuslink_private.marketplace_can_trade(l) then
      select e.id into evidence_id from campuslink_private.marketplace_listing_evidence e where e.listing_id=l.id
        order by e.recorded_at desc,e.id desc limit 1;
      evidence_source:=case when evidence_id is null then 'unavailable' else 'current_listing' end;
    else
      select e.id into evidence_id from campuslink_private.marketplace_listing_evidence e
        where e.id=t.marketplace_evidence_id and e.listing_id=t.subject and e.seller_id=t.recipient;
      evidence_source:=case when evidence_id is null then 'unavailable' else 'conversation_opening' end;
    end if;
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
    select coalesce(jsonb_agg((campuslink_private.marketplace_message_snapshot(e)-'author') ||
      jsonb_build_object('participant_role',case when e.author=actor then 'reporting_participant' else 'reported_participant' end) order by e.id),'[]') into selected_messages
      from campuslink_private.messages e where e.thread_id=t.id and (e.id::text||':'||e.version::text)=any(p_support)
      and e.id is distinct from m.id;
    confidential:=jsonb_build_object('thread',t.id,'message',
      case when m.id is not null then (campuslink_private.marketplace_message_snapshot(m)-'author') ||
        jsonb_build_object('participant_role','reported_participant') end,'support',selected_messages);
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
  perform from campuslink_private.moderation_cases where id=case_id for no key update;
  insert into campuslink_private.moderation_reports(case_id,reporter,reason,explanation,captured,listing_evidence,confidential,listing_evidence_source)
    values(case_id,actor,p_reason,btrim(coalesce(p_explanation,'')),captured,evidence_id,confidential,evidence_source)
    on conflict do nothing returning id into report_id;
  if report_id is null then raise exception using errcode='PT409',message='You already reported this content.'; end if;
  update campuslink_private.moderation_cases set revision=gen_random_uuid(),updated_at=clock_timestamp()
    where id=case_id;
  return report_id;
end;
$$;

create or replace function public.read_moderation_evidence(p_case uuid,p_report uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare authority text; r campuslink_private.moderation_reports; kind text; e campuslink_private.marketplace_listing_evidence;
begin
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select * into r from campuslink_private.moderation_reports where id=p_report and case_id=p_case;
  if r.id is null then raise exception using errcode='42501',message='Evidence unavailable for this case.'; end if;
  select target_kind into kind from campuslink_private.moderation_cases where id=p_case;
  select * into e from campuslink_private.marketplace_listing_evidence where id=r.listing_evidence;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    investigation_id,after_values)
  values('moderation','confidential_evidence_viewed','moderation_case',p_case,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    authority,p_case,jsonb_build_object('report',r.id));
  return jsonb_build_object('reason',r.reason,'date',r.recorded_at,'explanation',r.explanation,'captured',r.captured,
    'conversation',r.confidential,'listing',e.details,
    'listing_evidence_source',coalesce(r.listing_evidence_source,case
      when r.listing_evidence is not null and kind in ('conversation','message') then 'conversation_opening'
      when r.listing_evidence is not null then 'legacy_capture'
      when kind in ('listing','conversation','message') then 'unavailable' end),
    'listing_recorded_at',e.recorded_at,'image_paths',e.image_paths,'seller',e.seller_id);
end;
$$;

drop function public.list_moderation_cases(text,text,text,date,date,text,text,uuid,text,integer);
create or replace function public.list_moderation_cases(p_module text default null,p_reason text default null,p_status text default null,
  p_from date default null,p_to date default null,p_target text default null,p_student text default null,
  p_reviewer uuid default null,p_search text default '',p_offset integer default 0,p_awaiting boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare queue jsonb; term text:=lower(left(btrim(coalesce(p_search,'')),160));
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator access required.'; end if;
  if p_offset is null or p_offset not between 0 and 1000000 or (p_from is not null and not isfinite(p_from))
    or (p_to is not null and not isfinite(p_to)) or p_to<p_from then
    raise exception using errcode='22023',message='Check case filters.';
  end if;
  with page as (
    select c.id,c.target_kind,c.title,c.status,c.revision,c.created_at,c.updated_at,c.reviewer_name,
      coalesce(p.full_name,'Student') as student,
      (select count(*) from campuslink_private.moderation_reports r where r.case_id=c.id) as report_count,pending.total as awaiting_evidence
    from campuslink_private.moderation_cases c left join public.profiles p on p.id=c.reported_student
    cross join lateral (select count(*) as total from campuslink_private.moderation_reports r
      where r.case_id=c.id and r.recorded_at>coalesce(c.evidence_reviewed_through,'-infinity')) pending
    where (not coalesce(p_awaiting,false) or pending.total>0) and (p_module is null or p_module=case when c.target_kind in ('question','reply') then 'forums' else 'marketplace' end)
      and (p_reason is null or exists(select from campuslink_private.moderation_reports r where r.case_id=c.id and r.reason=p_reason))
      and (p_status is null or c.status=p_status) and (p_target is null or c.target_kind=p_target)
      and (p_reviewer is null or c.reviewer=p_reviewer)
      and (p_from is null or c.created_at>=p_from::timestamp at time zone 'Asia/Kuala_Lumpur')
      and (p_to is null or c.created_at<(p_to+1)::timestamp at time zone 'Asia/Kuala_Lumpur')
      and (p_student is null or strpos(lower(coalesce(p.full_name,'')),lower(left(btrim(p_student),160)))>0)
      and (term='' or strpos(lower(concat_ws(' ',c.title,c.id::text,c.target_key,p.full_name)),term)>0)
    order by c.updated_at desc,c.id desc limit 31 offset p_offset
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by updated_at desc,id desc),'[]') into queue from page;
  return jsonb_build_object('cases',queue,'counts',
    (select coalesce(jsonb_object_agg(status,total),'{}') from
      (select status,count(*) as total from campuslink_private.moderation_cases group by status) x),
    'reviewers',(select coalesce(jsonb_agg(to_jsonb(x) order by name,id),'[]') from
      (select distinct on (reviewer) reviewer as id,reviewer_name as name
        from campuslink_private.moderation_cases where reviewer is not null order by reviewer,updated_at desc) x));
end;
$$;

create or replace function public.decide_moderation_case(p_case uuid,p_revision uuid,p_action text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare c campuslink_private.moderation_cases; authority text; prior campuslink_private.administrative_decisions;
  result uuid; next_state text; seller uuid;
begin
  if p_action is null or p_action not in ('review','resolve','dismiss','reopen','acknowledge_evidence') or
    length(btrim(coalesce(p_reason,''))) not between 1 and 2000 then
    raise exception using errcode='22023',message='Select a case decision and provide a reason.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select * into c from campuslink_private.moderation_cases where id=p_case;
  if c.id is null then raise exception using errcode='42501',message='Case unavailable.'; end if;
  if c.target_kind in ('question','reply') then
    perform pg_advisory_xact_lock(hashtextextended(c.reported_student::text,519296));
    perform from campuslink_private.academic_questions where id=c.subject_scope for update;
  else
    select seller_id into seller from public.marketplace_listings where id=c.subject_scope for no key update;
    perform campuslink_private.marketplace_seller_lock(seller);
  end if;
  select * into c from campuslink_private.moderation_cases where id=p_case for no key update;
  if c.revision is distinct from p_revision then raise exception using errcode='PT409',message='The case changed. Refresh before continuing.'; end if;
  if p_action in ('acknowledge_evidence','resolve','dismiss') and exists (
      select from campuslink_private.moderation_reports r
      where r.case_id=c.id and r.recorded_at>coalesce(c.evidence_reviewed_through,'-infinity')
        and not exists(select from campuslink_private.administrative_decisions d
          where d.entity_type='moderation_case' and d.entity_id=c.id and d.action='confidential_evidence_viewed'
            and d.after_values->>'report'=r.id::text)) then
    raise exception using errcode='PT422',message='Open each new report before marking its evidence reviewed.';
  end if;
  if p_action='acknowledge_evidence' then
    if not exists(select from campuslink_private.moderation_reports r where r.case_id=c.id
        and r.recorded_at>coalesce(c.evidence_reviewed_through,'-infinity')) then
      raise exception using errcode='PT409',message='There is no new evidence to review.';
    end if;
    insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
      reason,investigation_id,after_values)
    values('moderation','case_evidence_reviewed','moderation_case',c.id,auth.uid(),
      campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),c.id,jsonb_build_object('status',c.status))
    returning id into result;
    update campuslink_private.moderation_cases set evidence_reviewed_through=clock_timestamp(),
      revision=gen_random_uuid(),updated_at=clock_timestamp() where id=c.id;
    return result;
  end if;

  select * into prior from campuslink_private.administrative_decisions where id=c.latest_decision;
  if prior.protected and authority<>'super_administrator' then
    raise exception using errcode='42501',message='This case outcome is protected.';
  end if;
  next_state:=case
    when p_action='review' and c.status='pending' then 'under_review'
    when p_action='resolve' and c.status in ('pending','under_review') then 'resolved'
    when p_action='dismiss' and c.status in ('pending','under_review') then 'dismissed'
    when p_action='reopen' and c.status in ('resolved','dismissed') then 'under_review' end;
  if next_state is null then raise exception using errcode='PT409',message='Case action unavailable in this state.'; end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    reason,protected,investigation_id,reverses_id,before_values,after_values)
  values('moderation',case p_action when 'review' then 'case_review_started' when 'resolve' then 'case_resolved'
      when 'dismiss' then 'case_dismissed' else 'case_reopened' end,'moderation_case',c.id,auth.uid(),
    campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),
    authority='super_administrator' and next_state in ('resolved','dismissed'),c.id,
    case when p_action='reopen' then prior.id end,jsonb_build_object('status',c.status),jsonb_build_object('status',next_state))
  returning id into result;
  update campuslink_private.moderation_cases set status=next_state,revision=gen_random_uuid(),latest_decision=result,
    evidence_reviewed_through=case when next_state in ('resolved','dismissed') then clock_timestamp() else evidence_reviewed_through end,
    reviewer=auth.uid(),reviewer_name=campuslink_private.account_actor_name(auth.uid()),updated_at=clock_timestamp() where id=c.id;
  return result;
end;
$$;

create or replace function public.read_moderation_case(p_case uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c campuslink_private.moderation_cases; authority text:=campuslink_private.administrator_authority(auth.uid());
  q campuslink_private.academic_questions; r campuslink_private.academic_replies; l public.marketplace_listings;
  market jsonb; current_state jsonb; reports jsonb; related jsonb; decisions jsonb; participation jsonb; protected_outcome boolean;
begin
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select * into c from campuslink_private.moderation_cases where id=p_case;
  if c.id is null then return null; end if;
  if c.target_kind in ('question','reply') then
    select * into q from campuslink_private.academic_questions where id=c.subject_scope;
    if c.target_kind='question' and q.id is not null then
      current_state:=campuslink_private.forum_snapshot(q) || jsonb_build_object('question',q.id);
    elsif c.target_kind='reply' then
      select * into r from campuslink_private.academic_replies where id=c.target_key::uuid and question_id=q.id;
      if r.id is not null then current_state:=campuslink_private.forum_snapshot(r) || jsonb_build_object('question',q.id); end if;
    end if;
  else
    select * into l from public.marketplace_listings where id=c.subject_scope;
    if l.id is not null then
      market:=jsonb_build_object('listing_id',l.id,'listing_revision',l.listing_revision,
        'status',l.status,'moderation',l.moderation_state,'restricted',campuslink_private.marketplace_restricted(l.seller_id),
        'meetup_ready',campuslink_private.marketplace_meetup_ready(l),
        'listing_protected',campuslink_private.marketplace_case_protected(l.id,null) or
          coalesce((campuslink_private.latest_decision('marketplace_listing',l.id,array['moderation_changed'])).protected,false));
      if c.reported_student=l.seller_id then
        market:=market || (select jsonb_build_object('seller',l.seller_id,'selling_decision',s.last_decision,
          'restricted_at',s.restricted_at,'expires_at',s.expires_at,'selling_protected',
           campuslink_private.marketplace_case_protected(null,l.seller_id) or coalesce(d.protected,false))
          from (select 1) x left join campuslink_private.marketplace_selling_state s on s.seller_id=l.seller_id
          left join campuslink_private.administrative_decisions d on d.id=s.last_decision);
      end if;
    end if;

    if c.target_kind='listing' and l.id is not null then
      current_state:=jsonb_build_object('title',l.title,'body',l.description,'version',l.listing_revision,
        'status',l.status,'moderation_state',l.moderation_state,'archived_at',l.owner_archived_at,
        'available',campuslink_private.marketplace_can_trade(l),'meetup_location_name',l.meetup_location_name,
        'restricted',campuslink_private.marketplace_restricted(l.seller_id),'meetup_ready',campuslink_private.marketplace_meetup_ready(l));
    elsif c.target_kind='message' then
      select jsonb_build_object('version',m.version,'removed',m.removed) into current_state from campuslink_private.messages m
        join campuslink_private.message_threads t on t.id=m.thread_id where m.id=c.target_key::bigint
          and t.kind='marketplace' and t.subject=c.subject_scope;
    elsif c.target_kind='conversation' and l.id is not null then
      current_state:=jsonb_build_object('listing_status',l.status,'available',campuslink_private.marketplace_can_trade(l));
    end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.awaiting_review desc,x.recorded_at desc,x.id),'[]') into reports from (
    select id,reason,recorded_at,recorded_at>coalesce(c.evidence_reviewed_through,'-infinity') as awaiting_review,
      confidential is not null or listing_evidence is not null or captured is not null as has_snapshot
    from campuslink_private.moderation_reports where case_id=c.id
    order by awaiting_review desc,recorded_at desc,id limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0))
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc,x.id),'[]') into related from (
    select id,title,status,target_kind,updated_at,reported_student=c.reported_student as same_student
    from campuslink_private.moderation_cases where id<>c.id and
      (reported_student=c.reported_student or (subject_scope=c.subject_scope and
        (target_kind in ('question','reply'))=(c.target_kind in ('question','reply'))))
    order by updated_at desc,id limit 20
  ) x;
  select coalesce(d.protected,false) into protected_outcome
    from campuslink_private.administrative_decisions d where d.id=c.latest_decision;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at desc,x.id),'[]') into decisions from (
    select d.id,d.action,d.entity_type,d.recorded_at,d.actor_name,d.actor_authority,d.reason,d.protected,
      d.reverses_id,d.investigation_id,d.before_values,d.after_values
    from campuslink_private.administrative_decisions d
    where (d.investigation_id=c.id or
      (d.entity_type='forum_student' and d.entity_id=c.reported_student) or
      (d.entity_type='marketplace_seller' and d.entity_id=c.reported_student) or
      (d.entity_type='academic_question' and q.id is not null and d.entity_id=q.id) or
      (d.entity_type='academic_reply' and r.id is not null and d.entity_id=r.id) or
      (d.entity_type='marketplace_listing' and l.id is not null and d.entity_id=l.id))
      and d.action<>'confidential_evidence_viewed'
    order by d.recorded_at desc,d.id desc limit 50
  ) x;
  select jsonb_build_object('revision',f.decision,'restricted_at',f.restricted_at,'expires_at',f.expires_at,
    'protected',coalesce(d.protected,false),'restricted',campuslink_private.forum_restricted(c.reported_student)) into participation
    from campuslink_private.forum_participation f left join campuslink_private.administrative_decisions d on d.id=f.decision
    where f.student_id=c.reported_student;
  return jsonb_build_object('id',c.id,'kind',c.target_kind,'title',c.title,'status',c.status,'revision',c.revision,
    'student',(select full_name from public.profiles where id=c.reported_student),'student_id',c.reported_student,
    'protected',coalesce(protected_outcome,false),'can_override',authority='super_administrator',
    'awaiting_evidence',(select count(*) from campuslink_private.moderation_reports entry
      where entry.case_id=c.id and entry.recorded_at>coalesce(c.evidence_reviewed_through,'-infinity')),
    'marketplace',market,'target',c.target_key,'scope',c.subject_scope,'reports',reports,'related',related,
    'decisions',decisions,'current',current_state,'forum_participation',participation);
end;
$$;

create or replace function public.moderate_marketplace_listing(p_id uuid,p_revision uuid,p_decision text,p_reason text,p_case uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; authority text; original campuslink_private.administrative_decisions; decision uuid;
begin
  if p_decision is null or p_decision not in ('clear','archived','blocked') or p_reason is null
    or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='Select a moderation decision and provide a reason.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Listing moderation unavailable.'; end if;
  select * into l from public.marketplace_listings where id=p_id for no key update;
  if l.id is null or authority is null then raise exception using errcode='42501',message='Listing moderation unavailable.'; end if;
  perform campuslink_private.marketplace_seller_lock(l.seller_id);
  if l.listing_revision is distinct from p_revision or l.moderation_state=p_decision then
    raise exception using errcode='PT409',message='Listing moderation changed. Refresh before continuing.';
  end if;
  if authority<>'super_administrator' and campuslink_private.marketplace_case_protected(l.id,null) then
    raise exception using errcode='42501',message='A protected Marketplace outcome requires Super Administrator review.';
  end if;
  perform campuslink_private.check_marketplace_case(p_case,l.id,null);
  original:=campuslink_private.latest_decision('marketplace_listing',l.id,array['moderation_changed']);
  if original.protected and authority<>'super_administrator' then
    raise exception using errcode='42501',message='This Marketplace moderation decision is protected.';
  end if;
  if p_decision='clear' and (l.status='Sold' or campuslink_private.marketplace_restricted(l.seller_id)) then
    raise exception using errcode='PT422',message='This listing is ineligible for moderation restoration.';
  end if;
  update public.marketplace_listings set moderation_state=p_decision where id=l.id;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,investigation_id,reverses_id,before_values,after_values)
  values('marketplace','moderation_changed','marketplace_listing',l.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    authority,btrim(p_reason),authority='super_administrator',p_case,
    case when original.before_values->>'moderation_state'=p_decision then original.id end,
    jsonb_build_object('moderation_state',l.moderation_state),jsonb_build_object('moderation_state',p_decision)) returning id into decision;
  return decision;
end;
$$;

create or replace function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,p_reason text,p_expected uuid,p_case uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; prior campuslink_private.marketplace_selling_state; original campuslink_private.administrative_decisions; decision uuid; moment timestamptz;
begin
  if p_seller is null or p_restrict is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='A seller, decision and reason are required.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.is_verified_student(p_seller) then raise exception using errcode='42501',message='Seller decision unavailable.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_seller::text,519218));
  if authority<>'super_administrator' and campuslink_private.marketplace_case_protected(null,p_seller) then
    raise exception using errcode='42501',message='A protected Marketplace outcome requires Super Administrator review.';
  end if;
  perform campuslink_private.check_marketplace_case(p_case,null,p_seller);
  moment:=clock_timestamp();
  if p_expires is not null and (not p_restrict or not isfinite(p_expires) or p_expires<=moment) then
    raise exception using errcode='22023',message='Select an expiration in the future.';
  end if;
  select * into prior from campuslink_private.marketplace_selling_state where seller_id=p_seller;
  if prior.last_decision is distinct from p_expected or (not p_restrict and prior.restricted_at is null) then
    raise exception using errcode='PT409',message='Seller restriction changed. Refresh before continuing.';
  end if;
  select * into original from campuslink_private.administrative_decisions where id=prior.last_decision;
  if original.protected and authority<>'super_administrator' then raise exception using errcode='42501',message='This selling decision is protected.'; end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,investigation_id,reverses_id,before_values,after_values)
  values('marketplace',case when p_restrict then 'selling_restricted' else 'selling_restored' end,'marketplace_seller',p_seller,
    auth.uid(),campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),authority='super_administrator',p_case,
    case when p_restrict=(prior.restricted_at is null) then original.id end,
    jsonb_build_object('restricted_at',prior.restricted_at,'expires_at',prior.expires_at),
    jsonb_build_object('restricted_at',case when p_restrict then moment end,'expires_at',p_expires)) returning id into decision;
  if p_restrict then
    insert into campuslink_private.marketplace_inventory_holds(decision_id,listing_id)
    select decision,l.id from public.marketplace_listings l where l.seller_id=p_seller and l.status in ('Available','Reserved');
  end if;
  insert into campuslink_private.marketplace_selling_state(seller_id,epoch,restricted_at,expires_at,reason,last_decision)
  values(p_seller,case when p_restrict then gen_random_uuid() else prior.epoch end,case when p_restrict then moment end,p_expires,btrim(p_reason),decision)
  on conflict(seller_id) do update set epoch=excluded.epoch,restricted_at=excluded.restricted_at,
    expires_at=excluded.expires_at,reason=excluded.reason,last_decision=excluded.last_decision;
  return decision;
end;
$$;
create or replace function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,
  p_reason text,p_expected uuid default null)
returns uuid language sql security definer set search_path='' as $$
  select public.marketplace_selling_decision(p_seller,p_restrict,p_expires,p_reason,p_expected,null)
$$;
revoke all on function public.list_moderation_cases(text,text,text,date,date,text,text,uuid,text,integer,boolean),
  public.marketplace_selling_decision(uuid,boolean,timestamptz,text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_moderation_cases(text,text,text,date,date,text,text,uuid,text,integer,boolean),
  public.marketplace_selling_decision(uuid,boolean,timestamptz,text,uuid,uuid) to authenticated;


commit;
