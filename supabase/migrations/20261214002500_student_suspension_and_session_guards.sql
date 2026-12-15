begin;
set local lock_timeout='5s';

create table campuslink_private.student_account_discipline (
  student_id uuid primary key,
  suspended_at timestamptz,
  expires_at timestamptz,
  latest_decision uuid not null references campuslink_private.administrative_decisions(id),
  check (expires_at is null or (suspended_at is not null and expires_at>suspended_at))
);
alter table campuslink_private.student_account_discipline enable row level security;
revoke all on campuslink_private.student_account_discipline from public,anon,authenticated,service_role;

-- Keep identity separate from permission to participate. The restricted
-- self-service and administrator contracts use verified identity only.
create function campuslink_private.student_identity_verified(p_student uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from auth.users u
    where u.id=p_student and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and campuslink_private.matches_student_domain(u.email)
      and not exists(select from campuslink_private.account_identities i where i.user_id=u.id and i.category='administrative'))
$$;

create function campuslink_private.student_suspended(p_student uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from campuslink_private.student_account_discipline s
    where s.student_id=p_student and s.suspended_at is not null
      and (s.expires_at is null or s.expires_at>statement_timestamp()))
$$;

create or replace function campuslink_private.is_verified_student(student_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.student_identity_verified(student_id)
    and not campuslink_private.student_suspended(student_id)
$$;

-- An ordinary request takes a shared advisory lock before checking the
-- current suspension. The administrative decision uses the exclusive lock
-- and does not lock a listing, Club, message or Storage object.
create function campuslink_private.student_request_allowed()
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null then return true; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(actor::text,519301));
  return not campuslink_private.student_suspended(actor);
end;
$$;
revoke all on function campuslink_private.student_suspended(uuid),campuslink_private.student_identity_verified(uuid),
  campuslink_private.student_request_allowed() from public,anon,authenticated,service_role;
grant execute on function campuslink_private.student_request_allowed() to authenticated;

-- PostgREST invokes this before every Data API transaction. Exact recovery
-- RPC paths are the only exceptions for restricted student sessions.
create function public.campuslink_student_request_guard()
returns void language plpgsql security definer set search_path='' as $$
declare path text:=current_setting('request.path',true);
begin
  if current_setting('role',true)<>'authenticated' or auth.uid() is null then return; end if;
  if path in ('/rpc/campuslink_account_context','/rpc/read_my_student_governance',
      '/rpc/list_my_student_appeals','/rpc/submit_student_appeal') then return; end if;
  if not campuslink_private.student_request_allowed() then
    raise exception using errcode='42501',message='Student account participation is suspended.';
  end if;
end;
$$;
revoke all on function public.campuslink_student_request_guard() from public,anon,authenticated,service_role;
grant execute on function public.campuslink_student_request_guard() to anon,authenticated,service_role;

-- Storage and Realtime do not run the PostgREST hook. The scalar subquery
-- evaluates the session guard once for each applicable RLS statement.
create policy campuslink_active_student_request on storage.objects as restrictive for all to authenticated
  using ((select campuslink_private.student_request_allowed()))
  with check ((select campuslink_private.student_request_allowed()));
create policy campuslink_active_student_request on storage.buckets as restrictive for all to authenticated
  using ((select campuslink_private.student_request_allowed()))
  with check ((select campuslink_private.student_request_allowed()));

do $guard$
declare relation record;
begin
  for relation in
    select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and c.relrowsecurity
      and (n.nspname='public' or (n.nspname='realtime' and c.relname='messages'))
  loop
    execute format('create policy campuslink_active_student_request on %I.%I as restrictive for all to authenticated
      using ((select campuslink_private.student_request_allowed()))
      with check ((select campuslink_private.student_request_allowed()))',relation.nspname,relation.relname);
  end loop;
end
$guard$;

create or replace function campuslink_private.marketplace_can_trade(l public.marketplace_listings)
returns boolean language sql stable security definer set search_path='' as $$
  select l.owner_archived_at is null and l.moderation_state='clear' and l.status in ('Available','Reserved')
    and not campuslink_private.student_suspended(l.seller_id)
    and not campuslink_private.marketplace_restricted(l.seller_id)
    and l.sale_epoch is not distinct from (select epoch from campuslink_private.marketplace_selling_state s where s.seller_id=l.seller_id)
$$;

create function public.decide_student_account(p_student uuid,p_action text,p_expected uuid,p_reason text,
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
    if authority<>'super_administrator' and exists(select from campuslink_private.moderation_cases c
      join campuslink_private.administrative_decisions d on d.id=c.latest_decision and d.protected where c.id=p_case) then
      raise exception using errcode='42501',message='This case outcome is protected.'; end if;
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
revoke all on function public.decide_student_account(uuid,text,uuid,text,text,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.decide_student_account(uuid,text,uuid,text,text,timestamptz,uuid) to authenticated;



commit;
