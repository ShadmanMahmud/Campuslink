begin;
set local lock_timeout='5s';

create table campuslink_private.student_notices (
  student_id uuid not null,
  decision_id uuid not null references campuslink_private.administrative_decisions(id),
  issued_at timestamptz not null,
  available_at timestamptz not null default clock_timestamp(),
  action text not null,
  scope text not null,
  explanation text not null,
  expires_at timestamptz,
  next_step text not null,
  primary key(student_id,decision_id)
);
create index student_notices_inbox on campuslink_private.student_notices(student_id,issued_at desc,decision_id desc);
alter table campuslink_private.student_notices enable row level security;
revoke all on campuslink_private.student_notices from public,anon,authenticated,service_role;
create trigger student_notices_immutable before update or delete on campuslink_private.student_notices
  for each row execute function campuslink_private.club_event_immutable_record();

-- Identity/ownership projections are separate from the right to participate.
create function campuslink_private.student_decision_subject(d campuslink_private.administrative_decisions)
returns uuid language sql stable set search_path='' as $$
  select case d.entity_type
    when 'student_account' then d.entity_id
    when 'marketplace_seller' then d.entity_id
    when 'forum_student' then d.entity_id
    when 'marketplace_listing' then (select seller_id from public.marketplace_listings where id=d.entity_id)
    when 'academic_question' then (select author_id from campuslink_private.academic_questions where id=d.entity_id)
    when 'academic_reply' then (select author_id from campuslink_private.academic_replies where id=d.entity_id)
    when 'moderation_case' then (select reported_student from campuslink_private.moderation_cases where id=d.entity_id)
    when 'student_appeal' then null::uuid
  end
$$;

create function campuslink_private.record_student_notice(decision campuslink_private.administrative_decisions)
returns void language plpgsql security definer set search_path='' as $$
declare student uuid; area text; action_name text:=decision.action; explanation text; next_step text; expires timestamptz;
begin
  if not decision.administrative_event then return; end if;
  case decision.entity_type
    when 'student_account' then
      if action_name not in ('student_suspended','student_reinstated','warning_issued','warning_withdrawn') then return; end if;
      area:=case when action_name in ('warning_issued','warning_withdrawn') then 'warning' else 'account' end;
      explanation:=case action_name
        when 'student_suspended' then 'CampusLink participation is suspended for this account.'
        when 'student_reinstated' then 'CampusLink account participation has been reinstated.'
        when 'warning_issued' then 'An administrator issued an official warning.'
        else 'An official account warning was withdrawn.' end;
    when 'marketplace_seller' then
      case action_name
        when 'selling_restricted' then explanation:='Marketplace selling is restricted. You can still use other CampusLink features where eligible.';
        when 'selling_restored' then explanation:='Marketplace selling eligibility was restored. Held inventory requires a separate restoration.';
        else return;
      end case;
      area:='marketplace_selling';
    when 'forum_student' then
      case action_name
        when 'participation_restricted' then explanation:='Forum posting is restricted. You can still read authorized discussions.';
        when 'participation_restored' then explanation:='Forum participation eligibility was restored.';
        when 'warning_issued' then explanation:='An administrator issued an official Forum warning.';
        when 'warning_withdrawn' then explanation:='An official Forum warning was withdrawn.';
        else return;
      end case;
      area:='forums';
    when 'marketplace_listing' then
      if action_name<>'moderation_changed' then return; end if;
      area:='marketplace_listing';
      action_name:=case decision.after_values->>'moderation_state' when 'blocked' then 'listing_blocked'
        when 'archived' then 'listing_archived' when 'clear' then 'listing_moderation_cleared' end;
      if action_name is null then return; end if;
      explanation:=case action_name when 'listing_blocked' then 'A Marketplace listing was blocked by moderation.'
        when 'listing_archived' then 'A Marketplace listing was archived by moderation.'
        else 'Moderation was cleared for the listing. Any separate selling restriction or archive still applies.' end;
    when 'academic_question' then
      case action_name
        when 'archived' then explanation:='An Academic Forum thread you authored was archived.';
        when 'thread_restored' then explanation:='An Academic Forum thread you authored was restored.';
        when 'thread_locked' then explanation:='Replies were locked on an Academic Forum thread you authored.';
        when 'thread_unlocked' then explanation:='Replies were unlocked on an Academic Forum thread you authored.';
        else return;
      end case;
      area:='forum_thread';
    when 'academic_reply' then
      case action_name
        when 'reply_hidden' then explanation:='An Academic Forum reply you authored was hidden.';
        when 'reply_restored' then explanation:='An Academic Forum reply you authored was restored.';
        else return;
      end case;
      area:='forum_reply';
    when 'moderation_case' then
      if action_name not in ('student_violation_confirmed','student_violation_withdrawn') then return; end if;
      area:='case_finding';
      explanation:=case when action_name='student_violation_confirmed' then 'An administrator recorded a confirmed policy violation.'
        else 'A recorded policy violation was withdrawn.' end;
    else return;
  end case;
  student:=campuslink_private.student_decision_subject(decision);
  if student is null then return; end if;
  expires:=(decision.after_values->>'expires_at')::timestamptz;
  explanation:=coalesce(nullif(btrim(decision.after_values->>'student_reason'),''),explanation);
  next_step:=case when action_name in ('student_suspended','selling_restricted','participation_restricted','warning_issued',
    'listing_archived','listing_blocked','archived','thread_locked','reply_hidden','student_violation_confirmed')
    then 'Review the decision and check whether an appeal is available.' else 'Review the current status of the affected feature.' end;
  insert into campuslink_private.student_notices(student_id,decision_id,issued_at,action,scope,explanation,expires_at,next_step)
  values(student,decision.id,decision.recorded_at,action_name,area,explanation,expires,next_step)
  on conflict(student_id,decision_id) do nothing;
  return;
end;
$$;

create function campuslink_private.issue_student_notice()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform campuslink_private.record_student_notice(new);
  return new;
end;
$$;
revoke all on function campuslink_private.student_decision_subject(campuslink_private.administrative_decisions),
  campuslink_private.record_student_notice(campuslink_private.administrative_decisions),
  campuslink_private.issue_student_notice() from public,anon,authenticated,service_role;
create trigger issue_student_notice after insert on campuslink_private.administrative_decisions
  for each row execute function campuslink_private.issue_student_notice();

-- Make recorded decisions available at cutover. issued_at identifies the
-- original decision time; available_at records actual notice materialization.
do $history$
declare d campuslink_private.administrative_decisions;
begin
  for d in select * from campuslink_private.administrative_decisions where administrative_event
    and entity_type in ('marketplace_seller','marketplace_listing','forum_student','academic_question','academic_reply')
  loop
    perform campuslink_private.record_student_notice(d);
  end loop;
end
$history$;


-- Resolution alone does not establish a violation. A finding is separate,
-- explicit and tied to the current case outcome.
create function public.confirm_student_case_violation(p_case uuid,p_revision uuid,p_reason text,p_student_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; c campuslink_private.moderation_cases; decision uuid;
begin
  if length(btrim(coalesce(p_reason,''))) not between 1 and 2000
    or length(btrim(coalesce(p_student_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='Provide an internal reason and a separate explanation for the student.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select * into c from campuslink_private.moderation_cases where id=p_case for no key update;
  if c.id is null or c.status<>'resolved' or c.revision is distinct from p_revision then
    raise exception using errcode='PT409',message='An unchanged resolved case is required.';
  end if;
  if exists(select from campuslink_private.moderation_reports r where r.case_id=c.id
      and r.recorded_at>coalesce(c.evidence_reviewed_through,'-infinity')) then
    raise exception using errcode='PT422',message='Review the outstanding evidence before recording a finding.';
  end if;
  if exists(select from campuslink_private.administrative_decisions where id=c.latest_decision and protected)
    and authority<>'super_administrator' then raise exception using errcode='42501',message='This case outcome is protected.'; end if;
  if exists(select from campuslink_private.administrative_decisions finding
      where finding.entity_type='moderation_case' and finding.entity_id=c.id and finding.action='student_violation_confirmed'
      and finding.after_values->>'case_outcome'=c.latest_decision::text) then
    raise exception using errcode='PT409',message='A finding has already been recorded for this outcome.';
  end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,investigation_id,after_values)
  values('student_governance','student_violation_confirmed','moderation_case',c.id,auth.uid(),
    campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),authority='super_administrator',c.id,
    jsonb_build_object('case_outcome',c.latest_decision,'student_reason',btrim(p_student_reason))) returning id into decision;
  update campuslink_private.moderation_cases set revision=gen_random_uuid(),updated_at=clock_timestamp() where id=c.id;
  return decision;
end;
$$;

create function public.campuslink_admin_student_governance(p_student uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare account jsonb; offset_rows integer:=least(1000000,greatest(coalesce(p_offset,0),0));
  scope_state jsonb;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select to_jsonb(p) into account from public.campuslink_admin_students(p_id=>p_student) p where p.id=p_student;
  if account is null then return null; end if;
  scope_state:=jsonb_build_object(
    'account',(select jsonb_build_object('active',campuslink_private.student_suspended(p_student),
      'started',s.suspended_at,'expires',s.expires_at,'decision',s.latest_decision,'protected',d.protected)
      from campuslink_private.student_account_discipline s join campuslink_private.administrative_decisions d on d.id=s.latest_decision
      where s.student_id=p_student),
    'marketplace',(select jsonb_build_object('active',campuslink_private.marketplace_restricted(p_student),
      'started',s.restricted_at,'expires',s.expires_at,'decision',s.last_decision,'protected',d.protected)
      from campuslink_private.marketplace_selling_state s join campuslink_private.administrative_decisions d on d.id=s.last_decision
      where s.seller_id=p_student),
    'forum',(select jsonb_build_object('active',campuslink_private.forum_restricted(p_student),
      'started',f.restricted_at,'expires',f.expires_at,'decision',f.decision,'protected',d.protected)
      from campuslink_private.forum_participation f join campuslink_private.administrative_decisions d on d.id=f.decision
      where f.student_id=p_student));
  return jsonb_build_object('account',account,'restrictions',scope_state,
    'permissions',jsonb_build_object('campuslink',campuslink_private.is_verified_student(p_student),
      'marketplace_selling',coalesce(campuslink_private.student_profile_complete(p_student),false)
        and not campuslink_private.marketplace_restricted(p_student),
      'forum_participation',coalesce(campuslink_private.student_profile_complete(p_student),false)
        and not campuslink_private.forum_restricted(p_student)),
    'cases',(select coalesce(jsonb_agg(to_jsonb(c) order by c.updated_at desc,c.id),'[]') from (
      select c.id,c.title,c.target_kind,c.status,c.updated_at,
        (select count(*) from campuslink_private.moderation_reports r where r.case_id=c.id) report_count,
        case when c.status='dismissed' then 'dismissed'
          when c.status='resolved' and exists(select from campuslink_private.administrative_decisions f
            where f.entity_type='moderation_case' and f.entity_id=c.id and f.action='student_violation_confirmed'
              and f.after_values->>'case_outcome'=c.latest_decision::text
              and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=f.id))
          then 'confirmed_violation' else 'allegation' end finding
      from campuslink_private.moderation_cases c where c.reported_student=p_student
      order by c.updated_at desc,c.id limit 31 offset offset_rows
    ) c),
    'decisions',(select coalesce(jsonb_agg(to_jsonb(d) order by d.recorded_at desc,d.id),'[]') from (
      select d.id,d.module,d.action,d.entity_type,d.entity_id,d.actor_name,d.actor_authority,d.reason,d.protected,
        d.recorded_at,d.investigation_id,d.reverses_id,
        (select reversal.id from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id) reversed_by
      from campuslink_private.administrative_decisions d where d.action<>'confidential_evidence_viewed' and
        ((d.entity_type in ('student_account','marketplace_seller','forum_student') and d.entity_id=p_student)
          or (d.entity_type='marketplace_listing' and exists(select from public.marketplace_listings l where l.id=d.entity_id and l.seller_id=p_student))
          or (d.entity_type='academic_question' and exists(select from campuslink_private.academic_questions q where q.id=d.entity_id and q.author_id=p_student))
          or (d.entity_type='academic_reply' and exists(select from campuslink_private.academic_replies r where r.id=d.entity_id and r.author_id=p_student))
          or (d.entity_type='moderation_case' and exists(select from campuslink_private.moderation_cases c where c.id=d.entity_id and c.reported_student=p_student))
          or (d.entity_type='student_appeal' and exists(select from campuslink_private.student_notices n where n.student_id=p_student and n.decision_id=d.id)))
      order by d.recorded_at desc,d.id limit 31 offset offset_rows
    ) d));
end;
$$;

create function public.list_my_governance_reports(p_offset integer default 0)
returns table(id uuid,content_type text,reason text,submitted_at timestamptz,status text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(campuslink_private.student_profile_complete(auth.uid()),false) then
    raise exception using errcode='42501',message='Report history unavailable.';
  end if;
  return query select r.id,c.target_kind,r.reason,r.recorded_at,c.status
  from campuslink_private.moderation_reports r join campuslink_private.moderation_cases c on c.id=r.case_id
  where r.reporter=auth.uid() order by r.recorded_at desc,r.id
  limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0));
end;
$$;
revoke all on function public.list_my_governance_reports(integer),public.confirm_student_case_violation(uuid,uuid,text,text),
  public.campuslink_admin_student_governance(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.list_my_governance_reports(integer),public.confirm_student_case_violation(uuid,uuid,text,text),
  public.campuslink_admin_student_governance(uuid,integer) to authenticated;

create or replace function public.decide_forum_participation(p_student uuid,p_action text,p_reason text,p_revision uuid,
  p_expires timestamptz,p_case uuid,p_student_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; state campuslink_private.forum_participation; prior campuslink_private.administrative_decisions;
  result uuid; moment timestamptz;
begin
  if p_action is null or p_action not in ('restrict','lift','warn') or length(btrim(coalesce(p_reason,''))) not between 1 and 2000 then
    raise exception using errcode='22023',message='Choose a Forum decision and provide a reason.';
  end if;
  if p_student_reason is not null and length(btrim(p_student_reason)) not between 1 and 1000 then
    raise exception using errcode='22023',message='Check the student-facing explanation.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.student_identity_verified(p_student) then
    raise exception using errcode='42501',message='Forum decision unavailable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_student::text,519296));
  perform campuslink_private.check_moderation_case(p_case,null,null,p_student);
  if p_case is not null and not exists(select from campuslink_private.moderation_cases where id=p_case and target_kind in ('question','reply')) then
    raise exception using errcode='42501',message='A Forum case is required.';
  end if;
  if authority<>'super_administrator' then
    -- A different case or standalone action cannot overwrite a protected
    -- outcome about this student's Forum participation.
    perform from campuslink_private.moderation_cases c join campuslink_private.administrative_decisions d on d.id=c.latest_decision
      where c.reported_student=p_student and c.target_kind in ('question','reply') and d.protected
        and c.status in ('resolved','dismissed') order by c.id for share of c;
    if found then raise exception using errcode='42501',message='A protected Forum outcome requires Super Administrator review.'; end if;
  end if;
  select * into state from campuslink_private.forum_participation where student_id=p_student;
  if p_revision is distinct from state.decision or (p_action='lift' and state.restricted_at is null) then
    raise exception using errcode='PT409',message='Forum participation changed. Refresh before continuing.';
  end if;
  select * into prior from campuslink_private.administrative_decisions where id=state.decision;
  if prior.protected and authority<>'super_administrator' and p_action<>'warn' then
    raise exception using errcode='42501',message='This Forum restriction decision is protected.';
  end if;
  moment:=clock_timestamp();
  if p_expires is not null and (p_action<>'restrict' or not isfinite(p_expires) or p_expires<=moment) then
    raise exception using errcode='22023',message='Choose a future expiration for a restriction.';
  end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    reason,protected,investigation_id,reverses_id,before_values,after_values)
  values('forums',case p_action when 'restrict' then 'participation_restricted' when 'lift' then 'participation_restored' else 'warning_issued' end,
    'forum_student',p_student,auth.uid(),campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),
    authority='super_administrator',p_case,case when p_action='lift' then prior.id end,
    jsonb_build_object('restricted_at',state.restricted_at,'expires_at',state.expires_at),
    jsonb_build_object('restricted_at',case when p_action='restrict' then moment end,'expires_at',p_expires,
      'student_reason',nullif(btrim(p_student_reason),''))) returning id into result;
  if p_action<>'warn' then
    insert into campuslink_private.forum_participation(student_id,restricted_at,expires_at,decision)
    values(p_student,case when p_action='restrict' then moment end,p_expires,result)
    on conflict(student_id) do update set restricted_at=excluded.restricted_at,expires_at=excluded.expires_at,decision=excluded.decision;
  end if;
  return result;
end;
$$;

create or replace function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,p_reason text,p_expected uuid,p_case uuid,p_student_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; prior campuslink_private.marketplace_selling_state; original campuslink_private.administrative_decisions; decision uuid; moment timestamptz;
begin
  if p_seller is null or p_restrict is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='A seller, decision and reason are required.';
  end if;
  if p_student_reason is not null and length(btrim(p_student_reason)) not between 1 and 1000 then
    raise exception using errcode='22023',message='Check the student-facing explanation.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.student_identity_verified(p_seller) then raise exception using errcode='42501',message='Seller decision unavailable.'; end if;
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
    jsonb_build_object('restricted_at',case when p_restrict then moment end,'expires_at',p_expires,'student_reason',nullif(btrim(p_student_reason),''))) returning id into decision;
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

create or replace function public.campuslink_admin_students(p_search text default '',p_course text default null,
  p_sort text default 'name',p_offset integer default 0,p_id uuid default null)
returns table(id uuid,name text,student_id text,course text,university text,email text,account_state text,can_message boolean)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Student directory access denied.';
  end if;
  if char_length(term)>120 or p_sort is null or p_sort not in ('name','name_desc') then
    raise exception using errcode='22023',message='Invalid student directory filters.';
  end if;
  return query select u.id,nullif(btrim(p.full_name),''),p.student_id,p.course,p.university,
    case when p_id is not null then u.email::text end,
    case when campuslink_private.student_suspended(u.id) then 'suspended'
      when not campuslink_private.is_verified_student(u.id) then 'unverified'
      when not campuslink_private.student_profile_complete(u.id) then 'incomplete' else 'verified' end,
    u.id<>auth.uid()
      and campuslink_private.student_profile_complete(u.id)
  from auth.users u left join public.profiles p on p.id=u.id
  where campuslink_private.matches_student_domain(u.email)
    and not exists (select from campuslink_private.account_identities i where i.user_id=u.id and i.category='administrative')
    and (p_id is null or u.id=p_id)
    and (p_course is null or lower(btrim(p.course))=lower(btrim(p_course)))
    and (term='' or strpos(lower(p.full_name),term)>0 or lower(btrim(p.student_id))=term)
  order by case when p_sort='name' then lower(p.full_name) end asc nulls last,
    case when p_sort='name_desc' then lower(p.full_name) end desc nulls last,u.id
  limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;

create or replace function public.marketplace_admin_seller_state(p_seller uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare authority text:=campuslink_private.administrator_authority(auth.uid());
begin
  if authority is null then
    raise exception using errcode='42501',message='Marketplace governance requires administrator access.';
  end if;
  if not campuslink_private.student_identity_verified(p_seller) then return null; end if;
  return (
    select jsonb_build_object('decision',s.last_decision,'protected',coalesce(d.protected,false),
      'can_override',authority='super_administrator','restricted_since',s.restricted_at,'expires_at',s.expires_at,
      'restricted',campuslink_private.marketplace_restricted(p_seller),'history',
      (select coalesce(jsonb_agg(to_jsonb(h) order by h.recorded_at desc,h.id desc),'[]')
       from (select id,action,recorded_at,actor_name,actor_authority,reason,protected,reverses_id,
                    after_values->>'expires_at' as expires_at
             from campuslink_private.administrative_decisions
             where entity_type='marketplace_seller' and entity_id=p_seller
             order by recorded_at desc,id desc limit 31 offset greatest(coalesce(p_offset,0),0)) h))
    from (select 1) base
    left join campuslink_private.marketplace_selling_state s on s.seller_id=p_seller
    left join campuslink_private.administrative_decisions d on d.id=s.last_decision);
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
  if authority<>'super_administrator' and (prior.protected or (p_action='reopen' and exists(
    select from campuslink_private.administrative_decisions f where f.entity_type='moderation_case' and f.entity_id=c.id
      and f.action='student_violation_confirmed' and f.protected and f.after_values->>'case_outcome'=c.latest_decision::text
      and not exists(select from campuslink_private.administrative_decisions inverse where inverse.reverses_id=f.id)))) then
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

create or replace function public.decide_forum_participation(p_student uuid,p_action text,p_reason text,p_revision uuid default null,
  p_expires timestamptz default null,p_case uuid default null)
returns uuid language sql security definer set search_path='' as $$
  select public.decide_forum_participation(p_student,p_action,p_reason,p_revision,p_expires,p_case,null)
$$;

create or replace function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,
  p_reason text,p_expected uuid,p_case uuid)
returns uuid language sql security definer set search_path='' as $$
  select public.marketplace_selling_decision(p_seller,p_restrict,p_expires,p_reason,p_expected,p_case,null)
$$;
revoke all on function public.decide_forum_participation(uuid,text,text,uuid,timestamptz,uuid,text),
  public.marketplace_selling_decision(uuid,boolean,timestamptz,text,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.decide_forum_participation(uuid,text,text,uuid,timestamptz,uuid,text),
  public.marketplace_selling_decision(uuid,boolean,timestamptz,text,uuid,uuid,text) to authenticated;


commit;
