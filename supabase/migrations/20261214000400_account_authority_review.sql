-- Serialize administrative writes with current authority and scope Event submission reads.

begin;
set local lock_timeout = '5s';

create or replace function campuslink_private.lock_administrator_authority(actor uuid)
returns text language plpgsql set search_path = '' as $$
declare
  profile_locked boolean;
  assignment_locked boolean;
  current_authority text;
begin
  perform from auth.users where id=actor for share;
  if not found then return null; end if;
  perform from campuslink_private.account_identities where user_id=actor for share;
  perform from campuslink_private.administrator_profiles where user_id=actor for share;
  profile_locked := found;
  perform from campuslink_private.platform_administrators where user_id=actor for share;
  assignment_locked := found;
  perform from campuslink_private.account_separation_rollout where singleton for share;
  current_authority := campuslink_private.administrator_authority(actor);
  -- A newly inserted profile or assignment must be locked by a fresh request.
  return case
    when current_authority in ('administrator','super_administrator') and profile_locked then current_authority
    when current_authority='legacy_administrator' and assignment_locked then current_authority
  end;
end;
$$;

-- Keep read-only authorization helpers STABLE. Write RPCs keep their existing
-- resource order, then hold the caller's authority until commit. New records
-- without a resource row take the authority lock before the first insert.
create function campuslink_private.require_administrator_write()
returns void language plpgsql set search_path = '' as $$
begin
  if campuslink_private.lock_administrator_authority(auth.uid()) is null then
    raise exception using errcode='42501', message='Current administrator authorization is required.';
  end if;
end;
$$;
revoke all on function campuslink_private.require_administrator_write() from public, anon, authenticated, service_role;

-- Normal profile editing remains a column-scoped operation. Future definer
-- paths are also unable to reassign a student's profile to another Auth UUID.
create function campuslink_private.prevent_profile_owner_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id then
    raise exception using errcode='42501', message='A profile cannot change its Auth account.';
  end if;
  return new;
end;
$$;
revoke all on function campuslink_private.prevent_profile_owner_change() from public, anon, authenticated, service_role;
create trigger prevent_profile_owner_change before update of id on public.profiles
for each row execute function campuslink_private.prevent_profile_owner_change();

-- The private cutover switch cannot retire the legacy bridge before an
-- independent Super Administrator has effective authority.
create function campuslink_private.guard_strict_account_separation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.strict_administrator_separation and not old.strict_administrator_separation
    and not exists (
      select from campuslink_private.account_identities i
      where i.authority='super_administrator'
        and campuslink_private.administrator_authority(i.user_id)='super_administrator'
    ) then
    raise exception using errcode='42501', message='Strict separation requires an active Super Administrator.';
  end if;
  return new;
end;
$$;
revoke all on function campuslink_private.guard_strict_account_separation() from public, anon, authenticated, service_role;
create trigger guard_strict_account_separation
  before update of strict_administrator_separation on campuslink_private.account_separation_rollout
  for each row execute function campuslink_private.guard_strict_account_separation();

create or replace function public.review_club_application(
  p_application_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  application public.club_applications%rowtype;
  reason text := nullif(btrim(p_rejection_reason), '');
  club_id uuid;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can review club applications.';
  end if;

  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception using errcode = '22023', message = 'Choose approved or rejected.';
  end if;

  if p_decision = 'rejected' and (reason is null or char_length(reason) > 1000 or reason !~ '[^[:space:]]') then
    raise exception using errcode = '22023', message = 'Provide a rejection reason of 1 to 1000 characters.';
  end if;

  if p_decision = 'approved' and reason is not null then
    raise exception using errcode = '22023', message = 'An approved application cannot have a rejection reason.';
  end if;

  select * into application
  from public.club_applications
  where id = p_application_id and status = 'pending'
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'No pending club application was found.';
  end if;

  perform campuslink_private.require_administrator_write();

  if p_decision = 'approved' then
    if not campuslink_private.is_verified_student(application.applicant_id) then
      raise exception using errcode = '22023', message = 'The applicant no longer has a verified Taylor''s student account.';
    end if;

    insert into public.clubs (application_id, leader_id, name, description)
    values (application.id, application.applicant_id, btrim(application.name), btrim(application.description))
    returning id into club_id;
  end if;

  update public.club_applications
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = reason
  where id = application.id;

  return club_id;
end;
$$;

create or replace function public.change_club_status(
  p_club_id uuid,
  p_expected_status text,
  p_new_status text,
  p_reason text,
  p_student_notice text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_status text;
  change_reason text := btrim(p_reason);
  notice_text text := btrim(p_student_notice);
  transition_time timestamptz;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can change club status.';
  end if;

  if change_reason is null or char_length(change_reason) > 1000
    or change_reason !~ '[^[:space:]]' then
    raise exception using errcode = '22023',
      message = 'Provide a private audit reason of 1 to 1000 characters.';
  end if;

  select club.status into previous_status
  from public.clubs as club
  where club.id = p_club_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Club not found.';
  end if;

  perform campuslink_private.require_administrator_write();

  if previous_status is distinct from p_expected_status then
    raise exception using errcode = 'PT409',
      message = 'The club status has changed. Refresh before trying again.';
  end if;

  if p_new_status is null or not (
    (previous_status = 'active' and p_new_status in ('suspended', 'archived'))
    or (previous_status = 'suspended' and p_new_status in ('active', 'archived'))
  ) then
    raise exception using errcode = '22023', message = 'This club status change is not allowed.';
  end if;

  if p_new_status in ('suspended', 'archived') and (
    notice_text is null or char_length(notice_text) > 1000
    or notice_text !~ '[^[:space:]]'
  ) then
    raise exception using errcode = '22023',
      message = 'Provide a student-facing explanation of 1 to 1000 characters.';
  end if;

  -- Keep transition ordering under the club lock even if the clock moves back.
  select greatest(clock_timestamp(), (
    select history.changed_at + interval '1 microsecond'
    from public.club_status_history as history
    where history.club_id = p_club_id
    order by history.changed_at desc, history.id desc
    limit 1
  )) into transition_time;

  update public.clubs
  set status = p_new_status
  where id = p_club_id;

  insert into public.club_status_history (
    club_id, previous_status, new_status, administrator_id, reason, student_notice, changed_at
  )
  values (
    p_club_id, previous_status, p_new_status, auth.uid(), change_reason,
    case when p_new_status in ('suspended', 'archived') then notice_text end,
    transition_time
  );
end;
$$;

create or replace function public.save_club_event_venue(
  p_venue_id uuid,p_expected_version bigint,p_name text,p_capacity integer,
  p_enabled boolean,p_availability_reference text,p_reason text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old_v public.club_event_venues%rowtype; v public.club_event_venues%rowtype; reason text := nullif(btrim(p_reason),'');
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Venue management requires administrator authorization.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 160 or p_name !~ '[^[:space:]]'
    or (p_capacity is not null and p_capacity<1) or p_enabled is null
    or reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]'
    or char_length(p_availability_reference)>1000 then
    raise exception using errcode='22023',message='Provide valid venue details and a management reason.';
  end if;
  if p_venue_id is null then
    if p_expected_version is not null then raise exception using errcode='PT409',message='A new venue has no prior version.'; end if;
    perform campuslink_private.require_administrator_write();
    insert into public.club_event_venues(name,capacity,availability_source,availability_reference,enabled)
      values(btrim(p_name),p_capacity,'manual',p_availability_reference,p_enabled) returning * into v;
  else
    select * into old_v from public.club_event_venues where id=p_venue_id for update;
    if not found or p_expected_version is distinct from old_v.version then
      raise exception using errcode='PT409',message='This venue changed. Reload before saving.';
    end if;
    perform campuslink_private.require_administrator_write();
    if p_capacity is not null and exists(select 1 from public.club_event_reservations b
      join public.club_event_revisions r on r.id=b.revision_id
      where b.venue_id=old_v.id and b.state='active' and r.capacity>p_capacity) then
      raise exception using errcode='PT422',message='Capacity cannot be reduced below an active approved event capacity.';
    end if;
    update public.club_event_venues set name=btrim(p_name),capacity=p_capacity,enabled=p_enabled,
      availability_reference=p_availability_reference,version=version+1,
      updated_at=greatest(clock_timestamp(),old_v.updated_at+interval '1 microsecond')
      where id=p_venue_id returning * into v;
  end if;
  insert into public.club_event_venue_audit(venue_id,actor_id,actor_name_snapshot,reason,before_data,after_data)
    values(v.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),reason,to_jsonb(old_v),to_jsonb(v));
  return v.id;
end;
$$;

create or replace function public.moderate_club_post(p_post_id uuid,p_expected_version bigint,p_archive boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare post public.club_posts%rowtype; club uuid; at_time timestamptz;
begin
  perform campuslink_private.require_university_moderator();
  if p_archive is null or p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 or p_reason !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide an archive decision and a moderation reason of 1–2000 characters.';
  end if;
  select club_id into club from public.club_posts where id=p_post_id;
  if not found then raise exception using errcode='42501',message='Announcement access denied.'; end if;
  perform 1 from public.clubs where id=club for update;
  select * into strict post from public.club_posts where id=p_post_id for update;
  perform campuslink_private.require_administrator_write();
  if post.version is distinct from p_expected_version or post.is_archived=p_archive then
    raise exception using errcode='PT409',message='Announcement changed. Reload before moderating.';
  end if;
  if post.is_deleted then raise exception using errcode='PT422',message='Deleted announcements cannot be archived or restored.'; end if;
  at_time:=greatest(clock_timestamp(),post.updated_at);
  update public.club_posts set is_archived=p_archive,version=version+1,updated_at=at_time where id=post.id;
  insert into public.club_post_moderation_history(post_id,administrator_id,administrator_name_snapshot,action,reason,previous_version,new_version,recorded_at)
    values(post.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
      case when p_archive then 'archived' else 'unarchived' end,btrim(p_reason),post.version,post.version+1,at_time);
  return jsonb_build_object('post_id',post.id,'is_archived',p_archive,'version',post.version+1);
end;
$$;

create or replace function public.set_club_event_venue_buffers(p_venue_id uuid,p_expected_version bigint,p_preparation_minutes integer,p_cleanup_minutes integer,p_reason text)
returns bigint language plpgsql security definer set search_path='' as $$
declare v public.club_event_venues; previous public.club_event_venue_buffer_settings; result bigint;
begin
 perform campuslink_private.require_university_moderator();
 if p_preparation_minutes is null or p_preparation_minutes not between 0 and 1440
   or p_cleanup_minutes is null or p_cleanup_minutes not between 0 and 1440
   or p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 then
   raise exception using errcode='22023',message='Provide valid buffer minutes and an administrator reason.';
 end if;
 select * into v from public.club_event_venues where id=p_venue_id for update;
 perform campuslink_private.require_administrator_write();
 if v.id is null or v.version is distinct from p_expected_version then raise exception using errcode='PT409',message='Venue changed. Reload its settings.'; end if;
 select * into previous from public.club_event_venue_buffer_settings where venue_id=v.id;
 insert into public.club_event_venue_buffer_settings values(v.id,p_preparation_minutes,p_cleanup_minutes)
   on conflict(venue_id) do update set preparation_minutes=excluded.preparation_minutes,cleanup_minutes=excluded.cleanup_minutes;
 -- Closing/replacing bookings already hold Event -> booking locks and may
 -- subsequently need FK/exclusion locks. Never wait for a booking while
 -- holding this venue: fail atomically and ask the administrator to reload.
 -- Venue locking excludes concurrent new approvals at this venue. Once these
 -- locks are obtained, the active set cannot grow or close until commit.
 perform 1 from public.club_event_reservations where venue_id=v.id and state='active' order by id for update nowait;
 update public.club_event_reservations set preparation_minutes=p_preparation_minutes,cleanup_minutes=p_cleanup_minutes
   where venue_id=v.id and state='active';
 update public.club_event_venues set version=version+1,updated_at=clock_timestamp() where id=v.id returning version into result;
 insert into public.club_event_venue_buffer_audit(venue_id,administrator_id,administrator_name,reason,
   previous_preparation,previous_cleanup,preparation_minutes,cleanup_minutes)
 values(v.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),btrim(p_reason),
   previous.preparation_minutes,previous.cleanup_minutes,p_preparation_minutes,p_cleanup_minutes);
 return result;
exception when exclusion_violation then
 raise exception using errcode='PT409',message='Buffer changes conflict with approved bookings. Existing settings were preserved.';
when lock_not_available then
 raise exception using errcode='PT409',message='A booking is changing. Reload the venue and retry the buffer change.';
end $$;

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
  archived timestamptz;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('create','edit','reply','edit_reply','archive') OR p_question IS NULL THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Academic Forums action.';
  END IF;
  PERFORM campuslink_private.require_academic_forum_access(p_action='archive');
  IF content IS NULL OR char_length(content) NOT BETWEEN 1 AND (CASE WHEN p_action IN ('create','edit') THEN 4000 ELSE 2000 END)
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
  PERFORM campuslink_private.require_academic_forum_access(p_action='archive');
  IF q.archived_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='PT409',message='The question is archived.'; END IF;

  IF p_action='archive' THEN
    perform campuslink_private.require_administrator_write();
    IF p_expected_version IS DISTINCT FROM q.version THEN RAISE EXCEPTION USING errcode='PT409',message='The question changed.'; END IF;
    archived:=clock_timestamp();
    UPDATE campuslink_private.academic_questions SET archived_at=archived,version=version+1 WHERE id=q.id;
    INSERT INTO campuslink_private.academic_archives VALUES(q.id,actor,coalesce(name,'University Administrator'),content,archived);
  ELSIF p_action='edit' THEN
    IF q.author_id<>actor THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
    IF p_expected_version IS DISTINCT FROM q.version THEN RAISE EXCEPTION USING errcode='PT409',message='The question changed.'; END IF;
    UPDATE campuslink_private.academic_questions SET title=clean_title,module_code=module,module_name=course,
      body=content,edited_at=clock_timestamp(),version=version+1 WHERE id=q.id;
  ELSIF p_action='reply' THEN
    IF p_reply IS NULL OR p_parent=p_reply OR (p_parent IS NOT NULL AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_replies existing WHERE existing.question_id=q.id AND existing.id=p_parent)) THEN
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
    IF NOT FOUND OR r.author_id<>actor THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
    IF p_expected_version IS DISTINCT FROM r.version THEN RAISE EXCEPTION USING errcode='PT409',message='The reply changed.'; END IF;
    UPDATE campuslink_private.academic_replies SET body=content,edited_at=clock_timestamp(),version=version+1 WHERE id=r.id;
    RETURN r.id;
  END IF;
  RETURN q.id;
END;
$$;

create or replace function public.reconcile_club_event_lifecycles(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform campuslink_private.require_administrator_write();
  return campuslink_private.reconcile_event_lifecycle_batch(p_limit);
end;
$$;

create or replace function public.remove_reported_identity_photo(p_report_id uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare report campuslink_private.identity_photo_reports; a campuslink_private.identity_photo_assets; s campuslink_private.identity_photo_slots;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Platform administrator required.';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000 then
    raise exception using errcode='22023',message='A moderation reason is required.';
  end if;
  select * into report from campuslink_private.identity_photo_reports where id=p_report_id for update;
  if not found or report.resolved_at is not null then raise exception using errcode='PT409',message='Report is not pending.'; end if;
  select * into a from campuslink_private.identity_photo_assets where id=report.asset_id;
  select * into s from campuslink_private.identity_photo_slots where kind=a.kind and subject_id=a.subject_id for update;
  if s.active_asset_id is distinct from a.id then raise exception using errcode='PT409',message='Reported asset is no longer active.'; end if;
  perform campuslink_private.require_administrator_write();
  update campuslink_private.identity_photo_slots set active_asset_id=null,version=version+1
    where kind=a.kind and subject_id=a.subject_id;
  perform campuslink_private.identity_photo_retire(a.id,'retired',auth.uid(),btrim(p_reason));
  update campuslink_private.identity_photo_reports set resolved_at=clock_timestamp() where id=report.id;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,asset_id,actor_id,action,reason)
    values(a.kind,a.subject_id,a.id,auth.uid(),'moderated',btrim(p_reason));
end $$;

create or replace function public.get_my_club_image_cleanup(p_club_id uuid)
returns table(path text) language plpgsql security definer set search_path = '' as $$
declare administrator boolean;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, false, false);
  administrator := campuslink_private.is_platform_administrator() and campuslink_private.lock_administrator_authority(auth.uid()) is not null;
  update public.club_post_images set detached_at = clock_timestamp(), cleanup_by = auth.uid()
  where club_id = p_club_id and post_id is null
    and (uploader_id = auth.uid() or administrator
      or exists(select 1 from public.clubs as club where club.id = p_club_id and club.leader_id = auth.uid()))
    and detached_at is null and created_at <= clock_timestamp() - interval '1 hour';
  return query select image.path from public.club_post_images as image where image.club_id = p_club_id
    and public.club_post_image_access(image.path, 'delete')
    and exists(select 1 from storage.objects as object where object.bucket_id = 'club-post-images' and object.name = image.path)
  order by image.created_at, image.id limit 100;
end;
$$;

create or replace function public.get_club_event_image_cleanup(p_plan_id uuid) returns table(path text)
language plpgsql security definer set search_path='' as $$
declare target uuid; administrator boolean;
begin
 if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Cleanup access denied.'; end if;
 select club_id into target from public.club_event_plans where id=p_plan_id;
 if not found then raise exception using errcode='42501',message='Cleanup access denied.'; end if;
 perform campuslink_private.lock_club_for_membership(target,false,false);
 perform 1 from public.club_event_plans where id=p_plan_id for update;
 administrator := campuslink_private.is_platform_administrator() and campuslink_private.lock_administrator_authority(auth.uid()) is not null;
 -- Tombstone under the same club -> plan locks as attachment. Storage deletion
 -- can only consume tombstoned files, never files a concurrent save can attach.
 update public.club_event_images i set retired_at=clock_timestamp() where i.plan_id=p_plan_id and i.retired_at is null
   and (i.uploader_id=auth.uid() or administrator or exists(select 1 from public.clubs where id=target and leader_id=auth.uid()))
   and not exists(select 1 from public.club_event_revision_images where image_id=i.id)
   and not exists(select 1 from public.club_event_arrangement_drafts where photo_ids @> array[i.id]);
 return query select i.path from public.club_event_images i join storage.objects o on o.bucket_id='club-event-images' and o.name=i.path
 where i.plan_id=p_plan_id and public.club_event_image_access(i.path,'delete') order by i.created_at,i.id limit 100;
end $$;

create or replace function public.get_club_event_submission(p_revision_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.club_event_revisions%rowtype; p public.club_event_plans%rowtype; is_admin boolean;
begin
  is_admin := campuslink_private.is_platform_administrator();
  select * into r from public.club_event_revisions where id=p_revision_id;
  if not found then raise exception using errcode='42501',message='Submission access denied.'; end if;
  select * into strict p from public.club_event_plans where id=r.plan_id;
  if not ((is_admin and r.campus_kind='on_campus' and campuslink_private.official_event_revision(r.id)) or (campuslink_private.is_verified_student() and exists(
    select 1 from public.clubs where id=p.club_id and leader_id=auth.uid() and status='active'))) then
    raise exception using errcode='42501',message='Submission access denied.';
  end if;
  return jsonb_build_object('revision',jsonb_build_object(
      'id',r.id,'plan_id',r.plan_id,'revision_number',r.revision_number,'base_revision_id',r.base_revision_id,
      'title',r.title,'description',r.description,'audience',r.audience,'campus_kind',r.campus_kind,
      'venue_id',r.venue_id,'requested_venue',r.requested_venue,'external_location',r.external_location,'starts_at',r.starts_at,
      'ends_at',r.ends_at,'expected_attendance',r.expected_attendance,'capacity',r.capacity,'registration_mode',r.registration_mode,
      'fee_myr',r.fee_myr,'submitted_at',r.submitted_at),
    'review',(select jsonb_build_object(
      'id',v.id,'revision_id',v.revision_id,'decision',v.decision,'reviewer_name_snapshot',v.reviewer_name_snapshot,
      'reason',v.reason,'alternative_venue_id',v.alternative_venue_id,'alternative_starts_at',v.alternative_starts_at,'alternative_ends_at',v.alternative_ends_at,
      'availability_checked_at',v.availability_checked_at,'availability_reference',v.availability_reference,'reviewed_at',v.reviewed_at) from public.club_event_reviews v where v.revision_id=r.id),
    'plan_id',p.id,'plan_version',p.version,'origin',p.origin,'proposer_name',coalesce(p.proposer_name_snapshot,'Name unavailable'),
    'is_current_submission',exists(select 1 from public.club_event_arrangement_drafts d where d.plan_id=p.id
      and d.submitted_revision_id=r.id and d.submitted_plan_version=p.version and p.status='arrangements'));
end;
$$;

create or replace function public.get_club_event_submissions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare is_leader boolean; is_admin boolean := campuslink_private.is_platform_administrator();
begin
  select campuslink_private.is_verified_student() and exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id
    where p.id=p_plan_id and c.leader_id=auth.uid() and c.status='active') into is_leader;
  if not (is_leader or (is_admin and exists(
    select 1 from public.club_event_revisions r where r.plan_id=p_plan_id and r.campus_kind='on_campus'
      and campuslink_private.official_event_revision(r.id)))) then
    raise exception using errcode='42501',message='Submission history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid submission history pagination.';
  end if;
  return query select public.get_club_event_submission(r.id) from public.club_event_revisions r
    where r.plan_id=p_plan_id and (is_leader or (is_admin and r.campus_kind='on_campus' and campuslink_private.official_event_revision(r.id)))
    order by r.revision_number desc,r.id desc limit p_limit offset p_offset;
end;
$$;

commit;
