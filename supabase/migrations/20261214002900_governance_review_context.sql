begin;
set local lock_timeout='5s';

create or replace function public.list_my_governance_reports(p_offset integer default 0)
returns table(id uuid,content_type text,reason text,submitted_at timestamptz,status text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(campuslink_private.student_profile_complete(auth.uid()),false) then
    raise exception using errcode='42501',message='Report history unavailable.';
  end if;
  return query select r.id,c.target_kind,r.reason,r.recorded_at,
    case when c.status in ('resolved','dismissed')
      and r.recorded_at>coalesce(c.evidence_reviewed_through,'-infinity') then 'awaiting_review' else c.status end
  from campuslink_private.moderation_reports r join campuslink_private.moderation_cases c on c.id=r.case_id
  where r.reporter=auth.uid() order by r.recorded_at desc,r.id
  limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0));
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
    'case',d.investigation_id,'decision_actor',d.actor_name,
    'original',jsonb_build_object('recorded_at',d.recorded_at,'authority',d.actor_authority,
      'student_explanation',n.explanation,'expires_at',n.expires_at,
      'listing',case when d.entity_type='marketplace_listing' then d.entity_id end,
      'question',case when d.entity_type='academic_question' then d.entity_id when d.entity_type='academic_reply' then
        (select r.question_id from campuslink_private.academic_replies r where r.id=d.entity_id and r.author_id=a.student_id) end))
  from campuslink_private.student_appeals a
  join campuslink_private.administrative_decisions d on d.id=a.original_decision
  join campuslink_private.student_notices n on n.student_id=a.student_id and n.decision_id=a.original_decision
  left join public.profiles p on p.id=a.student_id
  where (p_student is null or a.student_id=p_student) and (p_status is null or a.status=p_status)
  order by a.updated_at desc,a.id limit 31 offset least(1000000,greatest(coalesce(p_offset,0),0));
end;
$$;

commit;
