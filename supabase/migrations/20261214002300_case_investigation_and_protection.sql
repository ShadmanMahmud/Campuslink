begin;
set local lock_timeout='5s';

create function public.list_moderation_cases(p_module text default null,p_reason text default null,p_status text default null,
  p_from date default null,p_to date default null,p_target text default null,p_student text default null,
  p_reviewer uuid default null,p_search text default '',p_offset integer default 0)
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
      (select count(*) from campuslink_private.moderation_reports r where r.case_id=c.id) as report_count
    from campuslink_private.moderation_cases c left join public.profiles p on p.id=c.reported_student
    where (p_module is null or p_module=case when c.target_kind in ('question','reply') then 'forums' else 'marketplace' end)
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

create function public.decide_moderation_case(p_case uuid,p_revision uuid,p_action text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare c campuslink_private.moderation_cases; authority text; prior campuslink_private.administrative_decisions;
  result uuid; next_state text; seller uuid;
begin
  if p_action is null or p_action not in ('review','resolve','dismiss','reopen') or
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
    reviewer=auth.uid(),reviewer_name=campuslink_private.account_actor_name(auth.uid()),updated_at=clock_timestamp() where id=c.id;
  return result;
end;
$$;

create function public.read_moderation_case(p_case uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c campuslink_private.moderation_cases; authority text:=campuslink_private.administrator_authority(auth.uid());
  q campuslink_private.academic_questions; r campuslink_private.academic_replies; l public.marketplace_listings;
  current_state jsonb; reports jsonb; related jsonb; decisions jsonb; participation jsonb; protected_outcome boolean;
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
  select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at,x.id),'[]') into reports from (
    select id,reason,recorded_at,confidential is not null or listing_evidence is not null or captured is not null as has_snapshot
    from campuslink_private.moderation_reports where case_id=c.id
    order by recorded_at,id limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0))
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
    'target',c.target_key,'scope',c.subject_scope,'reports',reports,'related',related,
    'decisions',decisions,'current',current_state,'forum_participation',participation);
end;
$$;

create function public.read_moderation_evidence(p_case uuid,p_report uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare authority text; r campuslink_private.moderation_reports; e campuslink_private.marketplace_listing_evidence;
begin
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select * into r from campuslink_private.moderation_reports where id=p_report and case_id=p_case;
  if r.id is null then raise exception using errcode='42501',message='Evidence unavailable for this case.'; end if;
  select * into e from campuslink_private.marketplace_listing_evidence where id=r.listing_evidence;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    investigation_id,after_values)
  values('moderation','confidential_evidence_viewed','moderation_case',p_case,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    authority,p_case,jsonb_build_object('report',r.id));
  return jsonb_build_object('reason',r.reason,'date',r.recorded_at,'explanation',r.explanation,'captured',r.captured,
    'conversation',r.confidential,'listing',e.details,'image_paths',e.image_paths,'seller',e.seller_id);
end;
$$;
revoke all on function public.list_moderation_cases(text,text,text,date,date,text,text,uuid,text,integer),
  public.decide_moderation_case(uuid,uuid,text,text),public.read_moderation_case(uuid,integer),public.read_moderation_evidence(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.list_moderation_cases(text,text,text,date,date,text,text,uuid,text,integer),
  public.decide_moderation_case(uuid,uuid,text,text),public.read_moderation_case(uuid,integer),public.read_moderation_evidence(uuid,uuid)
  to authenticated;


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
  perform campuslink_private.require_case_target_authority('listing',l.id::text,authority);
  perform campuslink_private.check_moderation_case(p_case,'listing',l.id::text,null);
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

create or replace function public.moderate_marketplace_listing(p_id uuid,p_revision uuid,p_decision text,p_reason text)
returns uuid language sql security definer set search_path='' as $$
  select public.moderate_marketplace_listing(p_id,p_revision,p_decision,p_reason,null)
$$;
revoke all on function public.moderate_marketplace_listing(uuid,uuid,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.moderate_marketplace_listing(uuid,uuid,text,text,uuid) to authenticated;


create or replace function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,p_reason text,p_expected uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; prior campuslink_private.marketplace_selling_state; original campuslink_private.administrative_decisions; decision uuid; moment timestamptz;
begin
  if p_seller is null or p_restrict is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='A seller, decision and reason are required.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.is_verified_student(p_seller) then raise exception using errcode='42501',message='Seller decision unavailable.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_seller::text,519218));
  if authority<>'super_administrator' and exists(select from campuslink_private.moderation_cases c
      join campuslink_private.administrative_decisions d on d.id=c.latest_decision and d.protected
      join public.marketplace_listings l on l.id=c.subject_scope and l.seller_id=p_seller
      where c.target_kind='listing' and c.status in ('resolved','dismissed') and l.status in ('Available','Reserved')) then
    raise exception using errcode='42501',message='A protected listing outcome requires Super Administrator review.';
  end if;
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
    actor_authority,reason,protected,reverses_id,before_values,after_values)
  values('marketplace',case when p_restrict then 'selling_restricted' else 'selling_restored' end,'marketplace_seller',p_seller,
    auth.uid(),campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),authority='super_administrator',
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

create or replace function public.campuslink_admin_audit(p_search text default '',p_category text default null,
  p_from timestamptz default null,p_to timestamptz default null,p_offset integer default 0,p_announcement uuid default null)
returns table(key text,category text,action text,entity text,actor text,recorded_at timestamptz,outcome text,destination text)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator'
     and (p_announcement is null or not campuslink_private.is_platform_administrator()) then
    raise exception using errcode='42501',message='Audit log access denied.';
  end if;
  if char_length(term)>120 or p_from>=p_to then
    raise exception using errcode='22023',message='Invalid audit filters.';
  end if;
  return query with records as (
    select 'application:'||a.id as key,'Clubs'::text as category,'Club application reviewed'::text as action,
      a.name as entity,a.reviewed_by as actor_id,null::text as snapshot,a.reviewed_at as at_time,
      initcap(a.status) as outcome,'/clubs/admin/clubs?tab=application-history'::text as destination
    from public.club_applications a where a.reviewed_at is not null and p_announcement is null
    union all
    select 'status:'||r.id,'Clubs','Club status changed',c.name,r.administrator_id,null,r.changed_at,initcap(r.new_status),'/clubs/admin/clubs?tab=manage-clubs&club='||c.id
    from public.club_status_history r join public.clubs c on c.id=r.club_id where p_announcement is null
    union all
    select 'leadership:'||r.id,'Leadership','Club leadership changed',c.name,r.administrator_id,null,r.changed_at,'Leader replaced','/clubs/admin/clubs?tab=manage-clubs&club='||c.id
    from public.club_leadership_history r join public.clubs c on c.id=r.club_id where p_announcement is null
    union all
    select 'nomination:'||r.id,'Leadership','Leadership nomination',i.club_name,r.actor_id,r.actor_name,r.recorded_at,
      case r.event_type when 'vacancy_opened' then 'Vacancy opened' else initcap(r.event_type) end,'/clubs/admin/clubs?tab=manage-clubs&club='||i.club_id
    from public.club_leadership_invitation_audit r join public.club_leadership_invitations i on i.id=r.invitation_id where p_announcement is null
    union all
    select 'event:'||r.id,'Events',case r.action
      when 'reviewed' then 'Event reviewed' when 'published' then 'Event published' when 'revision_activated' then 'Event revision published'
      when 'frozen' then 'Event frozen' when 'resumed' then 'Event resumed' when 'cancelled' then 'Event cancelled'
      when 'completed' then 'Event completed' end,
      p.title,r.actor_id,r.actor_name_snapshot,r.recorded_at,
      case when r.action='reviewed' then
        case r.after_data->>'decision' when 'approved' then 'Approved' when 'rejected' then 'Rejected'
          when 'changes_requested' then 'Changes requested' else 'Decision recorded' end
      when r.action='revision_activated' then 'Revision activated' else initcap(r.action) end,
      '/clubs/admin/events/plans/'||p.id
    from public.club_event_audit r join public.club_event_plans p on p.id=r.plan_id
    where r.action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed') and p_announcement is null
    union all
    select 'event-start:'||r.id,'Events','Event started',p.title,r.actor_id,null,r.recorded_at,'Started',
      '/clubs/admin/events/plans/'||p.id
    from campuslink_private.event_execution_audit r join public.club_events e on e.id=r.event_id
    join public.club_event_plans p on p.id=e.plan_id where r.action='started' and p_announcement is null
    union all
    select 'venue:'||r.id,'Venues','Venue settings changed',v.name,r.actor_id,r.actor_name_snapshot,r.recorded_at,'Updated','/clubs/admin/event-venues/'||v.id
    from public.club_event_venue_audit r join public.club_event_venues v on v.id=r.venue_id where p_announcement is null
    union all
    select 'buffer:'||r.id,'Venues','Venue buffers changed',v.name,r.administrator_id,r.administrator_name,r.recorded_at,'Updated','/clubs/admin/event-venues'
    from public.club_event_venue_buffer_audit r join public.club_event_venues v on v.id=r.venue_id where p_announcement is null
    union all
    select 'post:'||r.id,'Moderation','Club announcement moderated',p.title,r.administrator_id,r.administrator_name_snapshot,r.recorded_at,initcap(r.action),
      '/clubs/admin/announcements/'||p.id
    from public.club_post_moderation_history r join public.club_posts p on p.id=r.post_id where p_announcement is null
    union all
    select 'forum:'||r.id,'Forums','Academic question archived',q.title,r.moderator_id,r.moderator_name,r.archived_at,'Archived',
      '/clubs/admin/academic-forums/question/'||q.id
    from campuslink_private.academic_archives r join campuslink_private.academic_questions q on q.id=r.question_id where p_announcement is null
    union all
    select 'announcement:'||r.announcement_id||':'||r.version,'Announcements','University announcement updated',a.title,r.actor,null,r.recorded_at,
      case r.action when 'draft' then 'Draft saved' when 'publish' then 'Published' when 'edit' then 'Edited' when 'archive' then 'Archived' end,
      '/clubs/admin/university-announcements/'||a.id
    from campuslink_private.university_announcement_audit r join campuslink_private.university_announcements a on a.id=r.announcement_id
    where p_announcement is null or a.id=p_announcement
  )
  select r.key,r.category,r.action,r.entity,
    coalesce(nullif(btrim(r.snapshot),''),campuslink_private.account_actor_name(r.actor_id),case when r.actor_id is null then 'System' else 'Account unavailable' end),
    r.at_time,r.outcome,r.destination
  from records r
  where (p_category is null or r.category=p_category) and (p_from is null or r.at_time>=p_from) and (p_to is null or r.at_time<p_to)
    and strpos(lower(concat_ws(' ',r.entity,r.action,r.outcome,r.snapshot,campuslink_private.account_actor_name(r.actor_id))),term)>0
  order by r.at_time desc,r.key limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;

create or replace view campuslink_private.audit_history_projection as
select d.*,
  case when d.entity_type='event_cancellation_request' then 'event_plan'
       when d.entity_type in ('club_application','club_leadership') and c.id is not null then 'club'
       when d.entity_type='administrator_invitation' and coalesce(i.user_id,i.retired_user_id) is not null then 'administrator_account'
       else d.entity_type end history_type,
  coalesce(e.plan_id,c.id,i.user_id,i.retired_user_id,d.entity_id) history_id,
  coalesce(p.title,c.name,a.name,u.title,q.title,m.title,v.name,ap.full_name,i.recipient_name,moderation.title,student.full_name) entity_name
from campuslink_private.administrative_decisions d
left join public.club_event_cancellation_requests cr on d.entity_type='event_cancellation_request' and cr.id=d.entity_id
left join public.club_events e on e.id=cr.event_id
left join public.club_event_plans p on p.id=coalesce(e.plan_id,case when d.entity_type='event_plan' then d.entity_id end)
left join public.club_applications a on d.entity_type='club_application' and a.id=d.entity_id
left join public.clubs c on (d.entity_type in ('club','club_leadership') and c.id=d.entity_id) or c.application_id=a.id
left join campuslink_private.administrator_invitations i on d.entity_type='administrator_invitation' and i.id=d.entity_id
left join campuslink_private.administrator_profiles ap on ap.user_id=coalesce(i.user_id,case when d.entity_type='administrator_account' then d.entity_id end)
left join campuslink_private.university_announcements u on d.entity_type='university_announcement' and u.id=d.entity_id
left join campuslink_private.academic_questions q on d.entity_type='academic_question' and q.id=d.entity_id
left join public.marketplace_listings m on d.entity_type='marketplace_listing' and m.id=d.entity_id
left join public.club_event_venues v on d.entity_type='venue' and v.id=d.entity_id
left join campuslink_private.moderation_cases moderation on moderation.id=d.investigation_id
left join public.profiles student on d.entity_type='forum_student' and student.id=d.entity_id;

commit;
