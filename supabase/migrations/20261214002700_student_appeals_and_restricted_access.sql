begin;
set local lock_timeout='5s';

create table campuslink_private.student_appeals (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  original_decision uuid not null references campuslink_private.administrative_decisions(id),
  explanation text not null check (char_length(explanation) between 1 and 2000),
  evidence_note text not null check (char_length(evidence_note)<=2000),
  evidence_report uuid references campuslink_private.moderation_reports(id),
  status text not null default 'submitted' check(status in ('submitted','under_review','accepted','denied','superseded')),
  revision uuid not null default gen_random_uuid(),
  submitted_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  reviewer uuid,
  student_outcome text,
  latest_decision uuid references campuslink_private.administrative_decisions(id),
  unique(student_id,original_decision)
);
create index student_appeals_queue on campuslink_private.student_appeals(status,updated_at desc,id);
create index student_appeals_inbox on campuslink_private.student_appeals(student_id,submitted_at desc,id);
alter table campuslink_private.student_appeals enable row level security;
revoke all on campuslink_private.student_appeals from public,anon,authenticated,service_role;
create trigger retain_student_appeals before delete on campuslink_private.student_appeals
  for each row execute function campuslink_private.club_event_immutable_record();

create function campuslink_private.student_decision_appealable(d campuslink_private.administrative_decisions,p_student uuid)
returns boolean language plpgsql stable set search_path='' as $$
declare outcome text;
begin
  if d.id is null or not exists(select from campuslink_private.student_notices n
      where n.student_id=p_student and n.decision_id=d.id)
    or exists(select from campuslink_private.administrative_decisions inverse where inverse.reverses_id=d.id) then
    return false;
  end if;
  if d.action='student_suspended' and d.entity_type='student_account' then
    return campuslink_private.student_suspended(p_student) and exists(select from campuslink_private.student_account_discipline
      where student_id=p_student and latest_decision=d.id);
  elsif d.action='selling_restricted' and d.entity_type='marketplace_seller' then
    return campuslink_private.marketplace_restricted(p_student) and exists(select from campuslink_private.marketplace_selling_state
      where seller_id=p_student and last_decision=d.id);
  elsif d.action='participation_restricted' and d.entity_type='forum_student' then
    return campuslink_private.forum_restricted(p_student) and exists(select from campuslink_private.forum_participation
      where student_id=p_student and decision=d.id);
  elsif d.action='warning_issued' and d.entity_type in ('student_account','forum_student') then
    return true;
  elsif d.entity_type='marketplace_listing' and d.action='moderation_changed'
    and d.after_values->>'moderation_state' in ('archived','blocked') then
    outcome:=d.before_values->>'moderation_state';
    return outcome in ('clear','archived','blocked') and exists(select from public.marketplace_listings l
      where l.id=d.entity_id and l.seller_id=p_student and l.moderation_state=d.after_values->>'moderation_state'
        and (outcome<>'clear' or l.status<>'Sold'))
      and (campuslink_private.latest_decision('marketplace_listing',d.entity_id,array['moderation_changed'])).id=d.id;
  elsif d.entity_type='academic_question' and d.action='archived' then
    return exists(select from campuslink_private.academic_questions where id=d.entity_id and author_id=p_student
      and removed_at is null and archived_at is not null)
      and (campuslink_private.latest_decision('academic_question',d.entity_id,array['archived','thread_restored'])).id=d.id;
  elsif d.entity_type='academic_question' and d.action='thread_locked' then
    return exists(select from campuslink_private.academic_questions where id=d.entity_id and author_id=p_student
      and removed_at is null and locked_at is not null)
      and (campuslink_private.latest_decision('academic_question',d.entity_id,array['thread_locked','thread_unlocked'])).id=d.id;
  elsif d.entity_type='academic_reply' and d.action='reply_hidden' then
    return exists(select from campuslink_private.academic_replies r
      join campuslink_private.academic_questions q on q.id=r.question_id
      where r.id=d.entity_id and r.author_id=p_student and r.removed_at is null and r.hidden_at is not null and q.removed_at is null)
      and (campuslink_private.latest_decision('academic_reply',d.entity_id,array['reply_hidden','reply_restored'])).id=d.id;
  elsif d.entity_type='moderation_case' and d.action='student_violation_confirmed' then
    return exists(select from campuslink_private.moderation_cases c where c.id=d.entity_id and c.reported_student=p_student
      and c.status='resolved' and c.latest_decision::text=d.after_values->>'case_outcome');
  end if;
  return false;
end;
$$;
revoke all on function campuslink_private.student_decision_appealable(campuslink_private.administrative_decisions,uuid)
  from public,anon,authenticated,service_role;

create function public.read_my_student_governance(p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if not campuslink_private.student_identity_verified(actor) then
    raise exception using errcode='42501',message='Student governance records unavailable.';
  end if;
  return jsonb_build_object('suspended',campuslink_private.student_suspended(actor),
    'suspension',(select jsonb_build_object('active',campuslink_private.student_suspended(actor),
      'started',s.suspended_at,'expires',s.expires_at,'decision',s.latest_decision,
      'explanation',n.explanation,'next_step',n.next_step)
      from campuslink_private.student_account_discipline s
      left join campuslink_private.student_notices n on n.student_id=actor and n.decision_id=s.latest_decision
      where s.student_id=actor),
    'selling',(select jsonb_build_object('active',campuslink_private.marketplace_restricted(actor),'expires',expires_at,
      'decision',last_decision) from campuslink_private.marketplace_selling_state where seller_id=actor),
    'forum',(select jsonb_build_object('active',campuslink_private.forum_restricted(actor),'expires',expires_at,
      'decision',decision) from campuslink_private.forum_participation where student_id=actor),
    'notifications',(select coalesce(jsonb_agg(to_jsonb(x) order by x.issued_at desc,x.decision_id desc),'[]')
      from (select n.decision_id,n.action,n.scope,n.explanation,n.issued_at,n.available_at,n.expires_at,n.next_step,
        coalesce(campuslink_private.student_decision_appealable(d,actor),false) and a.id is null as can_appeal,
        a.id as appeal_id
        from campuslink_private.student_notices n
        join campuslink_private.administrative_decisions d on d.id=n.decision_id
        left join campuslink_private.student_appeals a on a.student_id=actor and a.original_decision=n.decision_id
        where n.student_id=actor order by n.issued_at desc,n.decision_id desc
        limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0))) x));
end;
$$;

create function public.list_my_student_appeals(p_offset integer default 0)
returns table(id uuid,decision uuid,action text,explanation text,evidence_note text,status text,
  submitted_at timestamptz,updated_at timestamptz,outcome text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.student_identity_verified(auth.uid()) then
    raise exception using errcode='42501',message='Appeals unavailable.';
  end if;
  return query select a.id,a.original_decision,n.action,a.explanation,a.evidence_note,a.status,
    a.submitted_at,a.updated_at,a.student_outcome
  from campuslink_private.student_appeals a join campuslink_private.student_notices n
    on n.student_id=a.student_id and n.decision_id=a.original_decision
  where a.student_id=auth.uid() order by a.submitted_at desc,a.id
  limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0));
end;
$$;

create function public.submit_student_appeal(p_decision uuid,p_explanation text,p_evidence_note text default '',
  p_evidence_report uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); d campuslink_private.administrative_decisions; result uuid;
begin
  if not campuslink_private.student_identity_verified(actor) then
    raise exception using errcode='42501',message='Appeals unavailable.';
  end if;
  if length(btrim(coalesce(p_explanation,''))) not between 1 and 2000
    or length(coalesce(p_evidence_note,''))>2000 then
    raise exception using errcode='22023',message='Provide an explanation and check the evidence length.';
  end if;
  select decision.* into d from campuslink_private.student_notices n
    join campuslink_private.administrative_decisions decision on decision.id=n.decision_id
    where n.student_id=actor and n.decision_id=p_decision;
  if d.id is null then raise exception using errcode='42501',message='Decision unavailable.'; end if;
  if p_evidence_report is not null and not exists(select from campuslink_private.moderation_reports
    where id=p_evidence_report and reporter=actor and case_id=d.investigation_id) then
    raise exception using errcode='42501',message='Supporting report unavailable.';
  end if;
  if not coalesce(campuslink_private.student_decision_appealable(d,actor),false) then
    raise exception using errcode='PT409',message='This decision is no longer eligible for appeal.';
  end if;
  insert into campuslink_private.student_appeals(student_id,original_decision,explanation,evidence_note,evidence_report)
  values(actor,d.id,btrim(p_explanation),btrim(coalesce(p_evidence_note,'')),p_evidence_report)
  on conflict(student_id,original_decision) do nothing returning id into result;
  if result is null then raise exception using errcode='PT409',message='An appeal already exists for this decision.'; end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,administrative_event,investigation_id,after_values)
  values('student_governance','appeal_submitted','student_appeal',result,actor,campuslink_private.account_actor_name(actor),
    'non_administrative',false,d.investigation_id,jsonb_build_object('original_decision',d.id,'status','submitted'));
  return result;
end;
$$;

-- Lock the same resource as the existing write path before checking that the
-- decision still controls its current effect. Admission and accept both use
-- the original decision id. No appeal can overwrite a superseding decision.
create function campuslink_private.reverse_student_appeal(d campuslink_private.administrative_decisions,p_student uuid,
  p_authority text,p_reason text,p_public_reason text)
returns uuid language plpgsql set search_path='' as $$
declare question uuid; ver integer; l public.marketplace_listings; reversal uuid;
begin
  if d.entity_type='student_account' and d.action='student_suspended' then
    perform pg_advisory_xact_lock(hashtextextended(p_student::text,519301));
  elsif d.entity_type='marketplace_seller' then
    perform pg_advisory_xact_lock(hashtextextended(p_student::text,519218));
  elsif d.entity_type='forum_student' and d.action='participation_restricted' then
    perform pg_advisory_xact_lock(hashtextextended(p_student::text,519296));
  elsif d.entity_type='marketplace_listing' then
    select * into l from public.marketplace_listings where id=d.entity_id for no key update;
    perform campuslink_private.marketplace_seller_lock(l.seller_id);
  elsif d.entity_type in ('academic_question','academic_reply') then
    question:=case when d.entity_type='academic_question' then d.entity_id
      else (select question_id from campuslink_private.academic_replies where id=d.entity_id) end;
    select version into ver from campuslink_private.academic_questions where id=question for update;
    if d.entity_type='academic_reply' then
      select version into ver from campuslink_private.academic_replies where id=d.entity_id and question_id=question;
    end if;
  elsif d.entity_type='moderation_case' then
    perform from campuslink_private.moderation_cases where id=d.entity_id for no key update;
  end if;
  if d.investigation_id is not null then
    perform from campuslink_private.moderation_cases where id=d.investigation_id for share;
  end if;
  if p_authority<>'super_administrator' and (d.protected or exists(
    select from campuslink_private.moderation_cases c join campuslink_private.administrative_decisions decision on decision.id=c.latest_decision
      where c.id=d.investigation_id and decision.protected and c.status in ('resolved','dismissed'))) then
    raise exception using errcode='42501',message='Only the Super Administrator can reverse this decision.';
  end if;
  if not coalesce(campuslink_private.student_decision_appealable(d,p_student),false) then
    raise exception using errcode='PT409',message='The original decision is no longer the current eligible decision.';
  end if;
  case
    when d.action='student_suspended' then
      perform public.decide_student_account(p_student,'reinstate',d.id,p_reason,p_public_reason,null,null);
    when d.action='selling_restricted' then
      perform public.marketplace_selling_decision(p_student,false,null,p_reason,d.id,null,p_public_reason);
    when d.action='participation_restricted' then
      perform public.decide_forum_participation(p_student,'lift',p_reason,d.id,null,null,p_public_reason);
    when d.entity_type='marketplace_listing' then
      perform public.moderate_marketplace_listing(l.id,l.listing_revision,d.before_values->>'moderation_state',p_reason,null);
    when d.entity_type='academic_question' then
      perform public.moderate_forum_content(question,case when d.action='archived' then 'restore_thread' else 'unlock' end,ver,p_reason,null,null);
    when d.entity_type='academic_reply' then
      perform public.moderate_forum_content(question,'restore_reply',ver,p_reason,d.entity_id,null);
    when d.action in ('warning_issued','student_violation_confirmed') then
      insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
        reason,protected,investigation_id,reverses_id,after_values)
      values(d.module,case when d.action='warning_issued' then 'warning_withdrawn' else 'student_violation_withdrawn' end,
        d.entity_type,d.entity_id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),p_authority,p_reason,
        p_authority='super_administrator',d.investigation_id,d.id,jsonb_build_object('student_reason',p_public_reason));
      if d.entity_type='moderation_case' then
        update campuslink_private.moderation_cases set revision=gen_random_uuid(),updated_at=clock_timestamp() where id=d.entity_id;
      end if;
    else raise exception using errcode='PT409',message='This decision cannot be reversed by appeal.';
  end case;
  select id into reversal from campuslink_private.administrative_decisions where reverses_id=d.id;
  if reversal is null then raise exception using errcode='PT409',message='The reversal could not be recorded.'; end if;
  return reversal;
end;
$$;
revoke all on function campuslink_private.reverse_student_appeal(campuslink_private.administrative_decisions,uuid,text,text,text)
  from public,anon,authenticated,service_role;

create function public.decide_student_appeal(p_appeal uuid,p_revision uuid,p_action text,p_reason text,p_student_outcome text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a campuslink_private.student_appeals; d campuslink_private.administrative_decisions;
  authority text; next_state text; reversal uuid; decision uuid; moment timestamptz:=clock_timestamp();
begin
  if p_action is null or p_action not in ('review','accept','deny','supersede')
    or length(btrim(coalesce(p_reason,''))) not between 1 and 2000
    or (p_action<>'review' and length(btrim(coalesce(p_student_outcome,''))) not between 1 and 1000)
    or (p_action='review' and p_student_outcome is not null) then
    raise exception using errcode='22023',message='Provide an internal reason and a separate student-facing outcome.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  select * into a from campuslink_private.student_appeals where id=p_appeal for no key update;
  if a.id is null or a.revision is distinct from p_revision or a.status not in ('submitted','under_review')
    or (p_action='review' and a.status<>'submitted') then
    raise exception using errcode='PT409',message='The appeal changed. Refresh before continuing.';
  end if;
  select * into d from campuslink_private.administrative_decisions where id=a.original_decision;
  if d.actor_id=auth.uid() and d.actor_authority in ('administrator','legacy_administrator') and exists(
    select from (
      select i.user_id from campuslink_private.account_identities i where i.authority='administrator'
      union select user_id from campuslink_private.platform_administrators
    ) operators where operators.user_id<>auth.uid()
      and campuslink_private.effective_administrator(operators.user_id) in ('administrator','legacy_administrator')
  ) then raise exception using errcode='42501',message='An independent administrator is available to review this appeal.'; end if;
  next_state:=case p_action when 'review' then 'under_review' when 'accept' then 'accepted' when 'deny' then 'denied' else 'superseded' end;
  if p_action='accept' then
    reversal:=campuslink_private.reverse_student_appeal(d,a.student_id,authority,btrim(p_reason),btrim(p_student_outcome));
  elsif p_action='supersede' and campuslink_private.student_decision_appealable(d,a.student_id) then
    raise exception using errcode='PT409',message='The original decision remains eligible.';
  end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    reason,protected,investigation_id,before_values,after_values)
  values('student_governance','appeal_'||next_state,'student_appeal',a.id,auth.uid(),
    campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),
    authority='super_administrator' and p_action<>'review',d.investigation_id,jsonb_build_object('status',a.status),
    jsonb_build_object('status',next_state,'original_decision',d.id,'reversal',reversal)) returning id into decision;
  update campuslink_private.student_appeals set status=next_state,revision=gen_random_uuid(),updated_at=moment,
    reviewer=auth.uid(),latest_decision=decision,student_outcome=nullif(btrim(p_student_outcome),'') where id=a.id;
  if p_action<>'review' then
    insert into campuslink_private.student_notices(student_id,decision_id,issued_at,action,scope,explanation,next_step)
    values(a.student_id,decision,moment,'appeal_'||next_state,'appeal',btrim(p_student_outcome),'Review your appeal and current restrictions.');
  end if;
  return decision;
end;
$$;

create function public.campuslink_admin_student_appeals(p_student uuid default null,p_status text default null,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator access required.'; end if;
  return query select jsonb_build_object('id',a.id,'student',a.student_id,'student_name',p.full_name,
    'decision',a.original_decision,'action',n.action,'status',a.status,'revision',a.revision,'submitted_at',a.submitted_at,
    'updated_at',a.updated_at,'explanation',a.explanation,'evidence_note',a.evidence_note,'evidence_report',a.evidence_report,
    'reviewer',a.reviewer,'student_outcome',a.student_outcome,'protected',d.protected,
    'eligible',campuslink_private.student_decision_appealable(d,a.student_id),
    'case',d.investigation_id,'decision_actor',d.actor_name)
  from campuslink_private.student_appeals a
  join campuslink_private.administrative_decisions d on d.id=a.original_decision
  join campuslink_private.student_notices n on n.student_id=a.student_id and n.decision_id=a.original_decision
  left join public.profiles p on p.id=a.student_id
  where (p_student is null or a.student_id=p_student) and (p_status is null or a.status=p_status)
  order by a.updated_at desc,a.id limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0));
end;
$$;

revoke all on function public.read_my_student_governance(integer),public.list_my_student_appeals(integer),
  public.submit_student_appeal(uuid,text,text,uuid),public.decide_student_appeal(uuid,uuid,text,text,text),
  public.campuslink_admin_student_appeals(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.read_my_student_governance(integer),public.list_my_student_appeals(integer),
  public.submit_student_appeal(uuid,text,text,uuid),public.decide_student_appeal(uuid,uuid,text,text,text),
  public.campuslink_admin_student_appeals(uuid,text,integer) to authenticated;

-- Install the request hook only after its narrow self-service routes exist.
-- Reject a conflicting hosted hook configuration instead of replacing it.
do $install$
declare database_oid oid:=(select oid from pg_database where datname=current_database());
  api_role oid:=(select oid from pg_roles where rolname='authenticator');
begin
  if api_role is null then raise exception 'PostgREST authenticator role is required.'; end if;
  if exists(select from pg_db_role_setting s cross join lateral unnest(s.setconfig) cfg
    where s.setrole in (0,api_role) and s.setdatabase in (0,database_oid)
      and split_part(cfg,'=',1)='pgrst.db_pre_request'
      and split_part(cfg,'=',2)<>'public.campuslink_student_request_guard') then
    raise exception 'Review the existing PostgREST pre-request hook before installation.';
  end if;
  execute format('alter role authenticator in database %I set pgrst.db_pre_request = %L',
    current_database(),'public.campuslink_student_request_guard');
end
$install$;
notify pgrst,'reload config';
notify pgrst,'reload schema';

commit;
