begin;
set local lock_timeout='5s';

-- Serialize account sanctions with protected case outcomes and findings.
-- Writers acquire the case row before this lock. Suspension takes any
-- explicitly linked case row first and acquires no case rows after the lock.
create function campuslink_private.lock_student_case_protection()
returns trigger language plpgsql security definer set search_path='' as $$
declare student uuid;
begin
  if tg_table_name='moderation_cases' then
    student:=new.reported_student;
  else
    select reported_student into student from campuslink_private.moderation_cases
      where id=new.entity_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(student::text,519302));
  return new;
end;
$$;

create trigger lock_student_case_outcome before update of status,latest_decision
  on campuslink_private.moderation_cases for each row
  when (old.status is distinct from new.status or old.latest_decision is distinct from new.latest_decision)
  execute function campuslink_private.lock_student_case_protection();
create trigger lock_student_case_finding before insert on campuslink_private.administrative_decisions
  for each row when (new.entity_type='moderation_case' and
    new.action in ('student_violation_confirmed','student_violation_withdrawn'))
  execute function campuslink_private.lock_student_case_protection();

create function campuslink_private.student_case_is_protected(c campuslink_private.moderation_cases)
returns boolean language sql stable set search_path='' as $$
  select c.status in ('resolved','dismissed') and (
    exists (select from campuslink_private.administrative_decisions d
      where d.id=c.latest_decision and d.protected)
    or exists (select from campuslink_private.administrative_decisions f
      where f.investigation_id=c.id and f.entity_type='moderation_case' and f.entity_id=c.id
        and f.action='student_violation_confirmed' and f.protected
        and f.after_values->>'case_outcome'=c.latest_decision::text
        and not exists (select from campuslink_private.administrative_decisions r
          where r.reverses_id=f.id and r.action='student_violation_withdrawn'))
  )
$$;

create function campuslink_private.student_appeal_is_protected(d campuslink_private.administrative_decisions)
returns boolean language sql stable set search_path='' as $$
  select d.protected or exists (select from campuslink_private.moderation_cases c
    where c.id=d.investigation_id and campuslink_private.student_case_is_protected(c))
$$;

-- Only references to the recipient's own records are projected. Labels use
-- current titles or an excerpt of the recipient's reply, never report evidence.
create function campuslink_private.student_notice_content(d campuslink_private.administrative_decisions,p_student uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare kind text; target text; label text;
begin
  case d.entity_type
    when 'marketplace_listing' then kind:='listing'; target:=d.entity_id::text;
    when 'academic_question' then kind:='question'; target:=d.entity_id::text;
    when 'academic_reply' then kind:='reply'; target:=d.entity_id::text;
    else
      select target_kind,target_key into kind,target from campuslink_private.moderation_cases
        where id=d.investigation_id and reported_student=p_student;
  end case;
  if kind not in ('listing','question','reply') or target is null
    or target !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  case kind
    when 'listing' then
      select title into label from public.marketplace_listings where id=target::uuid and seller_id=p_student;
    when 'question' then
      select title into label from campuslink_private.academic_questions where id=target::uuid and author_id=p_student;
    when 'reply' then
      select 'Reply: '||left(regexp_replace(body,'[[:space:]]+',' ','g'),100) into label
        from campuslink_private.academic_replies where id=target::uuid and author_id=p_student;
  end case;
  if label is null then return null; end if;
  return jsonb_build_object('kind',case when kind='question' then 'thread' else kind end,
    'id',target::uuid,'label',label);
end;
$$;

revoke all on function campuslink_private.lock_student_case_protection(),
  campuslink_private.student_case_is_protected(campuslink_private.moderation_cases),
  campuslink_private.student_appeal_is_protected(campuslink_private.administrative_decisions),
  campuslink_private.student_notice_content(campuslink_private.administrative_decisions,uuid)
  from public,anon,authenticated,service_role;

create or replace function public.decide_student_account(p_student uuid,p_action text,p_expected uuid,p_reason text,
  p_student_reason text,p_expires timestamptz default null,p_case uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; prior campuslink_private.student_account_discipline; original campuslink_private.administrative_decisions;
  decision uuid; moment timestamptz;
begin
  if p_student is null or p_action is null or p_action not in ('warn','suspend','reinstate')
    or length(btrim(coalesce(p_reason,''))) not between 1 and 2000
    or length(btrim(coalesce(p_student_reason,''))) not between 1 and 1000 then
    raise exception using errcode='22023',message='Provide an internal reason and a separate explanation for the student.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or p_student=auth.uid() or not campuslink_private.student_identity_verified(p_student)
    or exists(select from campuslink_private.platform_administrators a where a.user_id=p_student) then
    raise exception using errcode='42501',message='Student account decision unavailable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_student::text,519301));
  -- Serialize with classification or verification changes. Application
  -- requests already hold the same advisory lock before any Auth row lock.
  perform from auth.users where id=p_student for share;
  if not campuslink_private.student_identity_verified(p_student)
    or exists(select from campuslink_private.platform_administrators a where a.user_id=p_student) then
    raise exception using errcode='42501',message='Student account decision unavailable.';
  end if;
  if p_case is not null then
    perform from campuslink_private.moderation_cases c where c.id=p_case and c.reported_student=p_student for share;
    if not found then raise exception using errcode='42501',message='Case unavailable for this student.'; end if;
  end if;
  if authority<>'super_administrator' and (p_action='suspend' or p_case is not null) then
    perform pg_advisory_xact_lock(hashtextextended(p_student::text,519302));
    if exists(select from campuslink_private.moderation_cases c
      where c.reported_student=p_student and (p_action='suspend' or c.id=p_case)
        and (campuslink_private.student_case_is_protected(c) or (c.id=p_case and exists (
          select from campuslink_private.administrative_decisions d where d.id=c.latest_decision and d.protected)))) then
      raise exception using errcode='42501',message='A protected case requires Super Administrator review.';
    end if;
  end if;
  moment:=clock_timestamp();
  if p_expires is not null and (p_action<>'suspend' or not isfinite(p_expires) or p_expires<=moment) then
    raise exception using errcode='22023',message='Choose a future expiration for a suspension.';
  end if;
  select * into prior from campuslink_private.student_account_discipline where student_id=p_student;
  if prior.latest_decision is distinct from p_expected or (p_action='reinstate'
    and not campuslink_private.student_suspended(p_student)) then
    raise exception using errcode='PT409',message='Student account status changed. Refresh before continuing.';
  end if;
  select * into original from campuslink_private.administrative_decisions where id=prior.latest_decision;
  if original.protected and authority<>'super_administrator' and p_action<>'warn' then
    raise exception using errcode='42501',message='This account decision is protected.';
  end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,investigation_id,reverses_id,before_values,after_values)
  values('student_governance',case p_action when 'warn' then 'warning_issued' when 'suspend' then 'student_suspended'
    else 'student_reinstated' end,'student_account',p_student,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    authority,btrim(p_reason),authority='super_administrator',p_case,case when p_action='reinstate' then original.id end,
    jsonb_build_object('suspended_at',prior.suspended_at,'expires_at',prior.expires_at),
    jsonb_build_object('suspended_at',case when p_action='suspend' then moment end,'expires_at',p_expires,
      'student_reason',btrim(p_student_reason))) returning id into decision;
  if p_action<>'warn' then
    insert into campuslink_private.student_account_discipline(student_id,suspended_at,expires_at,latest_decision)
    values(p_student,case when p_action='suspend' then moment end,p_expires,decision)
    on conflict(student_id) do update set suspended_at=excluded.suspended_at,expires_at=excluded.expires_at,
      latest_decision=excluded.latest_decision;
  end if;
  return decision;
end;
$$;

create or replace function campuslink_private.reverse_student_appeal(d campuslink_private.administrative_decisions,p_student uuid,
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
  if p_authority<>'super_administrator' and campuslink_private.student_appeal_is_protected(d) then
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

create or replace function public.decide_student_appeal(p_appeal uuid,p_revision uuid,p_action text,p_reason text,p_student_outcome text default null)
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
  -- Acceptance checks protection after acquiring the affected resource and
  -- linked case locks in the existing reversal path.
  if p_action in ('deny','supersede') and authority<>'super_administrator' then
    perform from campuslink_private.moderation_cases where id=d.investigation_id for share;
    if campuslink_private.student_appeal_is_protected(d) then
      raise exception using errcode='42501',message='Only the Super Administrator can decide this appeal.';
    end if;
  end if;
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

create or replace function public.campuslink_admin_student_appeals(p_student uuid default null,p_status text default null,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator access required.'; end if;
  return query select jsonb_build_object('id',a.id,'student',a.student_id,'student_name',p.full_name,
    'decision',a.original_decision,'action',n.action,'status',a.status,'revision',a.revision,'submitted_at',a.submitted_at,
    'updated_at',a.updated_at,'explanation',a.explanation,'evidence_note',a.evidence_note,'evidence_report',a.evidence_report,
    'reviewer',a.reviewer,'student_outcome',a.student_outcome,'protected',campuslink_private.student_appeal_is_protected(d),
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

create or replace function public.read_my_student_governance(p_offset integer default 0)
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
        a.id as appeal_id,
        campuslink_private.student_notice_content(
          case when d.entity_type='student_appeal' then original else d end,actor) as affected_content
        from campuslink_private.student_notices n
        join campuslink_private.administrative_decisions d on d.id=n.decision_id
        left join campuslink_private.administrative_decisions original
          on d.entity_type='student_appeal' and original.id=(d.after_values->>'original_decision')::uuid
        left join campuslink_private.student_appeals a on a.student_id=actor and a.original_decision=n.decision_id
        where n.student_id=actor order by n.issued_at desc,n.decision_id desc
        limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0))) x));
end;
$$;

create or replace function public.campuslink_account_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'category', case when i.category='administrative' then 'administrative'
      when campuslink_private.student_identity_verified(u.id) then 'student' else 'unavailable' end,
    'state',case when i.category='administrative' then
      case when i.state='suspended' then 'suspended'
        when campuslink_private.administrator_authority(u.id) is not null then 'active'
        when campuslink_private.effective_administrator(u.id) is not null then 'mfa_required' else 'pending' end
      when campuslink_private.student_identity_verified(u.id) and campuslink_private.student_suspended(u.id) then 'suspended'
      when campuslink_private.is_verified_student(u.id) then 'active' else 'unavailable' end,
    'authority',campuslink_private.administrator_authority(u.id),
    'name',case when i.category='administrative' then campuslink_private.account_actor_name(u.id) end
  )
  from auth.users u left join campuslink_private.account_identities i on i.user_id=u.id where u.id=auth.uid();
$$;

commit;
