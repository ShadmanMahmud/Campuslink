begin;
set local lock_timeout='5s';

create table campuslink_private.moderation_cases (
  id uuid primary key default gen_random_uuid(),
  target_kind text not null check (target_kind in ('listing','conversation','message','question','reply')),
  target_key text not null,
  subject_scope uuid not null,
  reported_student uuid not null,
  title text not null,
  status text not null default 'pending' check(status in ('pending','under_review','resolved','dismissed')),
  revision uuid not null default gen_random_uuid(),
  latest_decision uuid references campuslink_private.administrative_decisions(id),
  reviewer uuid,
  reviewer_name text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(target_kind,target_key,reported_student)
);
create index moderation_cases_queue on campuslink_private.moderation_cases(status,updated_at desc,id);
create index moderation_cases_student on campuslink_private.moderation_cases(reported_student,updated_at desc,id);
create index moderation_cases_scope on campuslink_private.moderation_cases(subject_scope,target_kind);
create table campuslink_private.moderation_reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references campuslink_private.moderation_cases(id),
  reporter uuid not null,
  reason text not null,
  explanation text not null check(char_length(explanation)<=2000),
  captured jsonb,
  listing_evidence uuid references campuslink_private.marketplace_listing_evidence(id),
  confidential jsonb,
  recorded_at timestamptz not null default clock_timestamp(),
  unique(case_id,reporter)
);
create index moderation_reports_actor on campuslink_private.moderation_reports(reporter,recorded_at desc);
create index moderation_reports_queue on campuslink_private.moderation_reports(case_id,recorded_at desc,id);
create trigger moderation_reports_immutable before update or delete on campuslink_private.moderation_reports
  for each row execute function campuslink_private.club_event_immutable_record();
alter table campuslink_private.moderation_cases enable row level security;
alter table campuslink_private.moderation_reports enable row level security;
revoke all on campuslink_private.moderation_cases,campuslink_private.moderation_reports
  from public,anon,authenticated,service_role;

-- A protected outcome binds the canonical target even when using another
-- administrative entry point. The case lock serializes with case decisions.
create function campuslink_private.require_case_target_authority(p_kind text,p_key text,p_authority text)
returns void language plpgsql set search_path='' as $$
declare protected_outcome boolean;
begin
  if p_authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  for protected_outcome in
    select coalesce(d.protected,false) and c.status in ('resolved','dismissed')
    from campuslink_private.moderation_cases c left join campuslink_private.administrative_decisions d on d.id=c.latest_decision
    where c.target_kind=p_kind and c.target_key=p_key order by c.id for share of c
  loop
    if protected_outcome and p_authority<>'super_administrator' then
      raise exception using errcode='42501',message='The outcome for this reported content is protected.';
    end if;
  end loop;
end;
$$;

create function campuslink_private.check_moderation_case(p_case uuid,p_kind text,p_key text,p_student uuid)
returns void language plpgsql set search_path='' as $$
begin
  if p_case is null then return; end if;
  perform from campuslink_private.moderation_cases
  where id=p_case and (p_student is null or reported_student=p_student)
    and (p_kind is null or (target_kind=p_kind and target_key=p_key))
    and status in ('pending','under_review') for share;
  if not found then raise exception using errcode='42501',message='An open case for this action is required.'; end if;
end;
$$;
revoke all on function campuslink_private.require_case_target_authority(text,text,text),
  campuslink_private.check_moderation_case(uuid,text,text,uuid) from public,anon,authenticated,service_role;

-- Forum state is independent from content. Existing archive records become
-- an append-only ledger so a restored thread can be archived again.
alter table campuslink_private.academic_questions add column locked_at timestamptz, add column removed_at timestamptz;
alter table campuslink_private.academic_replies add column hidden_at timestamptz, add column removed_at timestamptz;
alter table campuslink_private.academic_archives drop constraint academic_archives_pkey,
  add column id uuid primary key default gen_random_uuid(),
  add column investigation_id uuid references campuslink_private.moderation_cases(id);
create index academic_archives_question_history on campuslink_private.academic_archives(question_id,archived_at desc,id);
create trigger academic_archives_immutable before update or delete on campuslink_private.academic_archives
  for each row execute function campuslink_private.club_event_immutable_record();

create table campuslink_private.forum_versions (
  kind text not null check (kind in ('question','reply')),
  content_id uuid not null,
  version integer not null,
  snapshot jsonb not null,
  actor uuid,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(kind,content_id,version)
);
alter table campuslink_private.forum_versions enable row level security;
revoke all on campuslink_private.forum_versions from public,anon,authenticated,service_role;
create trigger forum_versions_immutable before update or delete on campuslink_private.forum_versions
  for each row execute function campuslink_private.club_event_immutable_record();

create function campuslink_private.forum_snapshot(q campuslink_private.academic_questions)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('title',q.title,'body',q.body,'course',q.module_name,'module',q.module_code,
    'author',q.author_name,'version',q.version,'archived_at',q.archived_at,'locked_at',q.locked_at,'removed_at',q.removed_at)
$$;
create function campuslink_private.forum_snapshot(r campuslink_private.academic_replies)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('body',r.body,'author',r.author_name,'version',r.version,'hidden_at',r.hidden_at,'removed_at',r.removed_at)
$$;
create function campuslink_private.capture_forum_version()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='academic_questions' then
    if tg_op='UPDATE' then
      insert into campuslink_private.forum_versions(kind,content_id,version,snapshot)
        values('question',old.id,old.version,campuslink_private.forum_snapshot(old)) on conflict do nothing;
    end if;
    insert into campuslink_private.forum_versions(kind,content_id,version,snapshot,actor)
      values('question',new.id,new.version,campuslink_private.forum_snapshot(new),auth.uid());
  else
    if tg_op='UPDATE' then
      insert into campuslink_private.forum_versions(kind,content_id,version,snapshot)
        values('reply',old.id,old.version,campuslink_private.forum_snapshot(old)) on conflict do nothing;
    end if;
    insert into campuslink_private.forum_versions(kind,content_id,version,snapshot,actor)
      values('reply',new.id,new.version,campuslink_private.forum_snapshot(new),auth.uid());
  end if;
  return new;
end;
$$;
create trigger capture_academic_question_version after insert or update on campuslink_private.academic_questions
  for each row execute function campuslink_private.capture_forum_version();
create trigger capture_academic_reply_version after insert or update on campuslink_private.academic_replies
  for each row execute function campuslink_private.capture_forum_version();
create trigger retain_academic_question before delete on campuslink_private.academic_questions
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger retain_academic_reply before delete on campuslink_private.academic_replies
  for each row execute function campuslink_private.club_event_immutable_record();

create table campuslink_private.forum_participation (
  student_id uuid primary key,
  restricted_at timestamptz,
  expires_at timestamptz,
  decision uuid not null references campuslink_private.administrative_decisions(id)
);
alter table campuslink_private.forum_participation enable row level security;
revoke all on campuslink_private.forum_participation from public,anon,authenticated,service_role;

create function campuslink_private.forum_restricted(p_student uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select from campuslink_private.forum_participation f where f.student_id=p_student
    and f.restricted_at is not null and (f.expires_at is null or f.expires_at>statement_timestamp()))
$$;
create function campuslink_private.require_forum_posting(p_student uuid)
returns void language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended(p_student::text,519296));
  perform campuslink_private.require_academic_forum_access(false);
  if campuslink_private.forum_restricted(p_student) then
    raise exception using errcode='42501',message='Forum participation is restricted.';
  end if;
end;
$$;

create function public.forum_safety_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_academic_forum_access(false);
  return jsonb_build_object('restricted',campuslink_private.forum_restricted(auth.uid()),'expires_at',
    (select expires_at from campuslink_private.forum_participation where student_id=auth.uid()));
end;
$$;
revoke all on function public.forum_safety_status() from public,anon,authenticated,service_role;
grant execute on function public.forum_safety_status() to authenticated;
revoke all on function campuslink_private.forum_snapshot(campuslink_private.academic_questions),
  campuslink_private.forum_snapshot(campuslink_private.academic_replies),campuslink_private.capture_forum_version(),
  campuslink_private.forum_restricted(uuid),campuslink_private.require_forum_posting(uuid)
  from public,anon,authenticated,service_role;

create function public.decide_forum_participation(p_student uuid,p_action text,p_reason text,p_revision uuid default null,
  p_expires timestamptz default null,p_case uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; state campuslink_private.forum_participation; prior campuslink_private.administrative_decisions;
  result uuid; moment timestamptz;
begin
  if p_action is null or p_action not in ('restrict','lift','warn') or length(btrim(coalesce(p_reason,''))) not between 1 and 2000 then
    raise exception using errcode='22023',message='Choose a Forum decision and provide a reason.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.is_verified_student(p_student) then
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
    case when p_action='warn' then '{}'::jsonb else jsonb_build_object('restricted_at',
      case when p_action='restrict' then moment end,'expires_at',p_expires) end) returning id into result;
  if p_action<>'warn' then
    insert into campuslink_private.forum_participation(student_id,restricted_at,expires_at,decision)
    values(p_student,case when p_action='restrict' then moment end,p_expires,result)
    on conflict(student_id) do update set restricted_at=excluded.restricted_at,expires_at=excluded.expires_at,decision=excluded.decision;
  end if;
  return result;
end;
$$;
revoke all on function public.decide_forum_participation(uuid,text,text,uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.decide_forum_participation(uuid,text,text,uuid,timestamptz,uuid) to authenticated;

create or replace function campuslink_private.preserve_protected_forum_archive()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior campuslink_private.administrative_decisions;
begin
  if tg_op='DELETE' then return old; end if;
  if old.archived_at is not null and new.archived_at is distinct from old.archived_at then
    prior:=campuslink_private.latest_decision('academic_question',old.id,array['archived','thread_restored']);
    if prior.protected and campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
      raise exception using errcode='42501',message='This Forum archive is protected.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function campuslink_private.record_forum_archive_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare authority text:=campuslink_private.lock_administrator_authority(auth.uid()); prior campuslink_private.administrative_decisions;
begin
  if authority is null or new.moderator_id is distinct from auth.uid() then
    raise exception using errcode='42501',message='Forum archive requires administrator authority.';
  end if;
  prior:=campuslink_private.latest_decision('academic_question',new.question_id,array['archived','thread_restored']);
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    reason,before_values,after_values,protected,investigation_id,reverses_id)
  values ('forums','archived','academic_question',new.question_id,new.moderator_id,new.moderator_name,authority,new.reason,
    '{"status":"active"}','{"status":"archived"}',authority='super_administrator',new.investigation_id,
    case when prior.action='thread_restored' then prior.id end);
  return new;
end;
$$;

create function public.moderate_forum_content(p_question uuid,p_action text,p_version integer,p_reason text,
  p_reply uuid default null,p_case uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; q campuslink_private.academic_questions; r campuslink_private.academic_replies;
  prior campuslink_private.administrative_decisions; entity uuid; entity_kind text; kind text; audit_action text;
  before_state boolean; after_state boolean; decision_actions text[]; moment timestamptz:=clock_timestamp();
begin
  if p_action is null or p_action not in ('archive','restore_thread','lock','unlock','hide_reply','restore_reply')
    or length(btrim(coalesce(p_reason,''))) not between 1 and 2000
    or (p_reply is not null) is distinct from (p_action in ('hide_reply','restore_reply')) then
    raise exception using errcode='22023',message='Select a Forum moderation action and provide a reason.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Forum moderation requires administrator access.'; end if;
  select * into q from campuslink_private.academic_questions where id=p_question for update;
  if q.id is null or q.removed_at is not null then raise exception using errcode='42501',message='Question unavailable.'; end if;
  perform campuslink_private.require_case_target_authority('question',q.id::text,authority);
  if p_reply is not null then
    select * into r from campuslink_private.academic_replies where id=p_reply and question_id=q.id;
    if r.id is null or r.removed_at is not null then raise exception using errcode='42501',message='Reply unavailable.'; end if;
    perform campuslink_private.require_case_target_authority('reply',r.id::text,authority);
    entity:=r.id; entity_kind:='academic_reply'; kind:='reply';
    decision_actions:=array['reply_hidden','reply_restored'];
    audit_action:=case p_action when 'hide_reply' then 'reply_hidden' else 'reply_restored' end;
    before_state:=r.hidden_at is not null;
    after_state:=p_action='hide_reply';
    if r.version is distinct from p_version then raise exception using errcode='PT409',message='The reply changed.'; end if;
  else
    entity:=q.id; entity_kind:='academic_question'; kind:='question';
    if q.version is distinct from p_version then raise exception using errcode='PT409',message='The question changed.'; end if;
    if p_action in ('archive','restore_thread') then
      decision_actions:=array['archived','thread_restored'];
      audit_action:=case p_action when 'archive' then 'archived' else 'thread_restored' end;
      before_state:=q.archived_at is not null; after_state:=p_action='archive';
    else
      decision_actions:=array['thread_locked','thread_unlocked'];
      audit_action:=case p_action when 'lock' then 'thread_locked' else 'thread_unlocked' end;
      before_state:=q.locked_at is not null; after_state:=p_action='lock';
    end if;
  end if;
  perform campuslink_private.check_moderation_case(p_case,kind,entity::text,null);
  if before_state=after_state then raise exception using errcode='PT409',message='The moderation state is unchanged.'; end if;
  prior:=campuslink_private.latest_decision(entity_kind,entity,decision_actions);
  if prior.protected and authority<>'super_administrator' then
    raise exception using errcode='42501',message='This Forum decision is protected.';
  end if;
  if p_action='archive' then
    update campuslink_private.academic_questions set archived_at=moment,version=version+1 where id=q.id;
    insert into campuslink_private.academic_archives(question_id,moderator_id,moderator_name,reason,archived_at,investigation_id)
    values(q.id,auth.uid(),coalesce(campuslink_private.account_actor_name(auth.uid()),'University Administrator'),btrim(p_reason),moment,p_case);
    return entity;
  elsif p_action='restore_thread' then
    update campuslink_private.academic_questions set archived_at=null,version=version+1 where id=q.id;
  elsif p_reply is not null then
    update campuslink_private.academic_replies set hidden_at=case when after_state then moment end,version=version+1 where id=entity;
    update campuslink_private.academic_questions set version=version+1 where id=q.id;
  else
    update campuslink_private.academic_questions set locked_at=case when after_state then moment end,version=version+1 where id=q.id;
  end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    reason,protected,investigation_id,reverses_id,before_values,after_values)
  values('forums',audit_action,entity_kind,entity,auth.uid(),campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),
    authority='super_administrator',p_case,prior.id,
    jsonb_build_object('applied',before_state,'version',p_version),
    jsonb_build_object('applied',after_state,'version',p_version+1));
  return entity;
end;
$$;
revoke all on function public.moderate_forum_content(uuid,text,integer,text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.moderate_forum_content(uuid,text,integer,text,uuid,uuid) to authenticated;



create or replace function public.write_academic_forum(
  p_action text,p_question uuid,p_reply uuid DEFAULT NULL,p_parent uuid DEFAULT NULL,
  p_expected_version integer DEFAULT NULL,p_title text DEFAULT NULL,p_module text DEFAULT NULL,
  p_course text DEFAULT NULL,p_body text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid:=auth.uid(); name text;
  clean_title text:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  module text:=upper(regexp_replace(p_module,'^[[:space:]]+|[[:space:]]+$','','g'));
  course text:=regexp_replace(p_course,'^[[:space:]]+|[[:space:]]+$','','g');
  content text:=regexp_replace(p_body,'^[[:space:]]+|[[:space:]]+$','','g');
  q campuslink_private.academic_questions; r campuslink_private.academic_replies;
  entity uuid;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('create','edit','reply','edit_reply','archive','remove_thread','remove_reply') OR p_question IS NULL THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Academic Forums action.';
  END IF;
  IF p_action='archive' THEN
    RETURN public.moderate_forum_content(p_question,'archive',p_expected_version,content);
  END IF;
  PERFORM campuslink_private.require_academic_forum_access(false);
  IF p_action NOT IN ('remove_thread','remove_reply') THEN PERFORM campuslink_private.require_forum_posting(actor); END IF;
  IF (p_action NOT IN ('remove_thread','remove_reply') AND (content IS NULL OR char_length(content) NOT BETWEEN 1 AND (CASE WHEN p_action IN ('create','edit') THEN 4000 ELSE 2000 END)))
    OR (p_action IN ('create','edit') AND (clean_title IS NULL OR char_length(clean_title) NOT BETWEEN 1 AND 140
      OR module IS NULL OR char_length(module) NOT BETWEEN 1 AND 32 OR course IS NULL OR char_length(course) NOT BETWEEN 1 AND 120)) THEN
    RAISE EXCEPTION USING errcode='22023',message='Check the supplied forum content.';
  END IF;
  name := campuslink_private.account_actor_name(actor);
  IF p_action='create' THEN
    INSERT INTO campuslink_private.academic_questions(id,author_id,author_name,title,module_code,module_name,body)
      VALUES(p_question,actor,name,clean_title,module,course,content) ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_questions old WHERE old.id=p_question AND old.author_id=actor
        AND (old.title,old.module_code,old.module_name,old.body)=(clean_title,module,course,content)) THEN
      RAISE EXCEPTION USING errcode='PT409',message='The question request has already been used.';
    END IF;
    RETURN p_question;
  END IF;

  -- Every modification and archive locks the same parent row first.
  SELECT * INTO q FROM campuslink_private.academic_questions WHERE id=p_question FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='42501',message='Question unavailable.'; END IF;
  PERFORM campuslink_private.require_academic_forum_access(false);
  IF q.removed_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='42501',message='Question unavailable.'; END IF;
  IF p_action IN ('remove_thread','remove_reply') THEN
    IF q.archived_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='42501',message='Archived discussions are retained.'; END IF;
    PERFORM campuslink_private.require_case_target_authority('question',q.id::text,'student');
    IF p_action='remove_thread' THEN
      IF q.author_id<>actor THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
      IF q.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION USING errcode='PT409',message='The question changed.'; END IF;
      IF EXISTS(select from campuslink_private.academic_replies child join campuslink_private.administrative_decisions d
          on d.entity_type='academic_reply' and d.entity_id=child.id and d.protected
          where child.question_id=q.id
          and not exists(select from campuslink_private.administrative_decisions inverse where inverse.reverses_id=d.id))
        OR EXISTS(select from campuslink_private.moderation_cases c join campuslink_private.administrative_decisions d
          on d.id=c.latest_decision and d.protected where c.subject_scope=q.id and c.target_kind='reply'
          and c.status in ('resolved','dismissed')) THEN
        RAISE EXCEPTION USING errcode='42501',message='This discussion retains protected moderation evidence.';
      END IF;
      UPDATE campuslink_private.academic_questions SET removed_at=clock_timestamp(),version=version+1 WHERE id=q.id;
      entity:=q.id;
    ELSE
      SELECT * INTO r FROM campuslink_private.academic_replies WHERE question_id=q.id AND id=p_reply;
      IF NOT FOUND OR r.author_id<>actor OR r.removed_at IS NOT NULL OR r.hidden_at IS NOT NULL THEN
        RAISE EXCEPTION USING errcode='42501',message='Reply unavailable.';
      END IF;
      PERFORM campuslink_private.require_case_target_authority('reply',r.id::text,'student');
      IF (campuslink_private.latest_decision('academic_reply',r.id,array['reply_hidden','reply_restored'])).protected THEN
        RAISE EXCEPTION USING errcode='42501',message='This reply has a protected moderation decision.';
      END IF;
      IF r.version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION USING errcode='PT409',message='The reply changed.'; END IF;
      UPDATE campuslink_private.academic_replies SET removed_at=clock_timestamp(),version=version+1 WHERE id=r.id;
      UPDATE campuslink_private.academic_questions SET version=version+1 WHERE id=q.id;
      entity:=r.id;
    END IF;
    INSERT INTO campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
      administrative_event,before_values,after_values)
    VALUES('forums','removed_by_author',case when p_action='remove_thread' then 'academic_question' else 'academic_reply' end,
      entity,actor,name,'non_administrative',false,jsonb_build_object('version',p_expected_version),
      jsonb_build_object('version',p_expected_version+1));
    RETURN entity;
  END IF;
  IF q.archived_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='PT409',message='The question is archived.'; END IF;
  IF p_action='reply' AND q.locked_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='PT409',message='Replies are locked.'; END IF;
  IF p_action='edit' THEN

    IF q.author_id<>actor THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
    IF p_expected_version IS DISTINCT FROM q.version THEN RAISE EXCEPTION USING errcode='PT409',message='The question changed.'; END IF;
    UPDATE campuslink_private.academic_questions SET title=clean_title,module_code=module,module_name=course,
      body=content,edited_at=clock_timestamp(),version=version+1 WHERE id=q.id;
  ELSIF p_action='reply' THEN
    IF p_reply IS NULL OR p_parent=p_reply OR (p_parent IS NOT NULL AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_replies existing WHERE existing.question_id=q.id AND existing.id=p_parent AND existing.hidden_at IS NULL AND existing.removed_at IS NULL)) THEN
      RAISE EXCEPTION USING errcode='22023',message='Parent reply unavailable.';
    END IF;
    INSERT INTO campuslink_private.academic_replies(id,question_id,parent_id,author_id,author_name,body)
      VALUES(p_reply,q.id,p_parent,actor,name,content) ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_replies old WHERE old.id=p_reply AND old.question_id=q.id AND old.author_id=actor
        AND old.parent_id IS NOT DISTINCT FROM p_parent AND old.body=content) THEN
      RAISE EXCEPTION USING errcode='PT409',message='The reply request has already been used.';
    END IF;
    RETURN p_reply;
  ELSE
    SELECT * INTO r FROM campuslink_private.academic_replies WHERE question_id=q.id AND id=p_reply;
    IF NOT FOUND OR r.author_id<>actor OR r.hidden_at IS NOT NULL OR r.removed_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
    IF p_expected_version IS DISTINCT FROM r.version THEN RAISE EXCEPTION USING errcode='PT409',message='The reply changed.'; END IF;
    UPDATE campuslink_private.academic_replies SET body=content,edited_at=clock_timestamp(),version=version+1 WHERE id=r.id;
    RETURN r.id;
  END IF;
  RETURN q.id;
END;
$$;

create or replace function campuslink_private.academic_question_record(
  q campuslink_private.academic_questions, admin boolean, reply_count bigint, include_body boolean
) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object(
    'id',q.id,'title',q.title,'moduleCode',q.module_code,'moduleName',q.module_name,
    'body',CASE WHEN include_body THEN q.body ELSE left(q.body,360) END,
    'author',q.author_name,'date',q.created_at,'editedAt',q.edited_at,'archivedAt',q.archived_at,
    'lockedAt',q.locked_at,'removedAt',q.removed_at,'own',NOT admin AND q.author_id=auth.uid(),
    'canReply',NOT admin AND q.archived_at IS NULL AND q.locked_at IS NULL AND q.removed_at IS NULL
      AND NOT campuslink_private.forum_restricted(auth.uid()),'version',q.version,'replyCount',reply_count,
    'canEdit',NOT admin AND q.archived_at IS NULL AND q.removed_at IS NULL AND q.author_id=auth.uid()
      AND NOT campuslink_private.forum_restricted(auth.uid()))
$$;

create or replace function campuslink_private.academic_reply_record(r campuslink_private.academic_replies, editable boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',r.id,'parentId',r.parent_id,'ordinal',r.ordinal,'author',r.author_name,
    'date',r.created_at,'editedAt',r.edited_at,'version',r.version,'body',r.body,'hiddenAt',r.hidden_at,'removedAt',r.removed_at,
    'own',r.author_id=auth.uid(),
    'canEdit',editable AND r.author_id=auth.uid() AND r.hidden_at IS NULL AND r.removed_at IS NULL)
$$;

create or replace function public.list_academic_questions(
  p_admin boolean DEFAULT false, p_tab text DEFAULT 'all', p_search text DEFAULT '',
  p_module text DEFAULT '', p_course text DEFAULT '', p_status text DEFAULT 'all',
  p_sort text DEFAULT 'recent', p_offset integer DEFAULT 0, p_limit integer DEFAULT 21
) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE term text:=lower(btrim(p_search));
BEGIN
  PERFORM campuslink_private.require_academic_forum_access(p_admin);
  IF p_tab IS NULL OR p_tab NOT IN ('all','questions','replies')
    OR (p_admin AND p_tab<>'all') OR p_status IS NULL OR p_status NOT IN ('all','active','archived')
    OR p_sort IS NULL OR p_sort NOT IN ('recent','replies')
    OR term IS NULL OR char_length(term)>160 OR p_module IS NULL OR char_length(p_module)>32
    OR p_course IS NULL OR char_length(p_course)>120
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid academic question filters.';
  END IF;

  RETURN QUERY
  SELECT campuslink_private.academic_question_record(q,p_admin,counts.total,false) ||
    CASE WHEN own.id IS NOT NULL THEN jsonb_build_object('ownReply',own.id,'ownReplyExcerpt',left(own.body,240),'ownReplyDate',own.created_at)
      ELSE '{}'::jsonb END
  FROM campuslink_private.academic_questions q
  LEFT JOIN campuslink_private.academic_replies own ON p_tab='replies' AND own.question_id=q.id AND own.author_id=auth.uid() AND own.hidden_at IS NULL AND own.removed_at IS NULL
  CROSS JOIN LATERAL (SELECT count(*) AS total FROM campuslink_private.academic_replies r WHERE r.question_id=q.id AND (p_admin OR (r.hidden_at IS NULL AND r.removed_at IS NULL))) counts
  WHERE (p_admin OR q.removed_at IS NULL) AND (p_tab='all' OR (p_tab='questions' AND q.author_id=auth.uid()) OR (p_tab='replies' AND own.id IS NOT NULL))
    AND (p_status='all' OR (q.archived_at IS NULL)=(p_status='active'))
    AND (p_module='' OR q.module_code=upper(btrim(p_module)))
    AND (p_course='' OR lower(q.module_name)=lower(btrim(p_course)))
    AND (term='' OR strpos(lower(q.title),term)>0 OR strpos(lower(q.body),term)>0
      OR strpos(lower(q.module_code),term)>0 OR strpos(lower(q.module_name),term)>0
      OR (p_admin AND strpos(lower(q.author_name),term)>0))
  ORDER BY CASE WHEN p_sort='replies' THEN counts.total END DESC,
    coalesce(own.created_at,q.created_at) DESC,coalesce(own.id,q.id) DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

create or replace function public.list_academic_modules(p_admin boolean DEFAULT false)
RETURNS TABLE("moduleCode" text,"moduleName" text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM campuslink_private.require_academic_forum_access(p_admin);
  RETURN QUERY SELECT q.module_code,min(q.module_name) FROM campuslink_private.academic_questions q
    WHERE p_admin OR q.removed_at IS NULL
    GROUP BY q.module_code,lower(q.module_name) ORDER BY q.module_code,lower(q.module_name) LIMIT 50;
END;
$$;

create or replace function public.read_academic_question(
  p_id uuid,p_admin boolean DEFAULT false,p_after bigint DEFAULT 0,p_limit integer DEFAULT 41,p_focus uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q campuslink_private.academic_questions; replies jsonb; total bigint; audit jsonb; focused jsonb; editable boolean;
BEGIN
  PERFORM campuslink_private.require_academic_forum_access(p_admin);
  IF p_id IS NULL OR p_after IS NULL OR p_after<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid reply pagination.';
  END IF;
  SELECT * INTO q FROM campuslink_private.academic_questions WHERE id=p_id;
  IF NOT FOUND OR (NOT p_admin AND q.removed_at IS NOT NULL) THEN RETURN NULL; END IF;

  editable:=NOT p_admin AND q.archived_at IS NULL AND NOT campuslink_private.forum_restricted(auth.uid());
  SELECT count(*) INTO total FROM campuslink_private.academic_replies WHERE question_id=q.id AND (p_admin OR (hidden_at IS NULL AND removed_at IS NULL));
  SELECT coalesce(jsonb_agg(campuslink_private.academic_reply_record(r,editable) ORDER BY r.ordinal),'[]'::jsonb) INTO replies
  FROM (SELECT * FROM campuslink_private.academic_replies
    WHERE question_id=q.id AND ordinal>p_after AND (p_admin OR (hidden_at IS NULL AND removed_at IS NULL)) ORDER BY ordinal LIMIT p_limit) r;
  IF p_admin AND q.archived_at IS NOT NULL THEN
    SELECT jsonb_build_object('moderator',a.moderator_name,'reason',a.reason,'date',a.archived_at) INTO audit
    FROM campuslink_private.academic_archives a WHERE a.question_id=q.id ORDER BY a.archived_at DESC,a.id DESC LIMIT 1;
  END IF;
  IF p_focus IS NOT NULL THEN
    SELECT campuslink_private.academic_reply_record(r,editable) INTO focused
    FROM campuslink_private.academic_replies r WHERE r.id=p_focus AND r.question_id=q.id AND (p_admin OR (r.hidden_at IS NULL AND r.removed_at IS NULL));
  END IF;
  RETURN jsonb_build_object('question',campuslink_private.academic_question_record(q,p_admin,total,true),'replies',replies,'archive',audit,'focused',focused);
END;
$$;

commit;
