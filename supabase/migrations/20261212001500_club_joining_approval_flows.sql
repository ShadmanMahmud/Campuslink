-- Optional follow-up to the reviewed prototype batch. Existing terms and offers remain valid.
begin;
set local lock_timeout = '5s';

create table campuslink_private.club_join_policies (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  policy text not null check (policy in ('request_approval','officer_approval','leader_only')),
  revision uuid not null default gen_random_uuid()
);

create table campuslink_private.club_join_requests (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  policy text not null check (policy in ('request_approval','officer_approval')),
  policy_revision uuid not null,
  leadership_revision uuid not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  invitation_id uuid references public.club_membership_invitations(id) on delete set null
);
create index club_join_requests_club_recipient on campuslink_private.club_join_requests(club_id,recipient_id,created_at desc);
create index club_join_requests_rate on campuslink_private.club_join_requests(club_id,requested_by,created_at);
create index club_join_requests_queue on campuslink_private.club_join_requests(club_id,policy_revision,leadership_revision,created_at,id)
  where status='pending';
create unique index club_join_requests_one_pending on campuslink_private.club_join_requests(club_id,recipient_id,policy_revision,leadership_revision)
  where status='pending';

alter table campuslink_private.club_join_policies enable row level security;
alter table campuslink_private.club_join_requests enable row level security;
revoke all on campuslink_private.club_join_policies,campuslink_private.club_join_requests
  from public,anon,authenticated,service_role;

-- An older client changing Open/Restricted must also invalidate old approvals.
create function campuslink_private.reset_club_join_policy()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.mode is distinct from old.mode then
    delete from campuslink_private.club_join_policies where club_id=new.club_id;
  elsif (new.duration_months,new.fee_myr) is distinct from (old.duration_months,old.fee_myr) then
    update campuslink_private.club_join_policies set revision=gen_random_uuid() where club_id=new.club_id;
  end if;
  return new;
end;
$$;
create trigger reset_club_join_policy after update of mode on public.club_membership_settings
  for each row execute function campuslink_private.reset_club_join_policy();

create function public.set_club_join_policy(p_club_id uuid,p_policy text,p_duration_months integer,p_fee_myr numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_policy is null or p_policy not in ('open','restricted','request_approval','officer_approval','leader_only') then
    raise exception using errcode='22023', message='Invalid membership policy.';
  end if;
  perform public.set_club_membership_settings(p_club_id,case when p_policy='open' then 'open' else 'restricted' end,
    p_duration_months,p_fee_myr);
  if p_policy in ('open','restricted') then
    delete from campuslink_private.club_join_policies where club_id=p_club_id;
  else
    insert into campuslink_private.club_join_policies as p(club_id,policy) values (p_club_id,p_policy)
    on conflict (club_id) do update set policy=excluded.policy, revision=gen_random_uuid()
    where p.policy is distinct from excluded.policy;
  end if;
end;
$$;

create function public.get_club_join_state(p_club_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('policy',p.policy,'request_status',(
    select case when r.status='approved' and (i.id is null or i.status<>'pending' or i.expires_at<=now())
      then null else r.status end
    from campuslink_private.club_join_requests r
    left join public.club_membership_invitations i on i.id=r.invitation_id
    where r.club_id=c.id and r.recipient_id=auth.uid() and r.requested_by=auth.uid()
      and r.policy_revision=p.revision and r.leadership_revision=c.leadership_revision
    order by r.created_at desc,r.id desc limit 1))
  from public.clubs c left join campuslink_private.club_join_policies p on p.club_id=c.id
  where c.id=p_club_id and (c.status='active' or c.leader_id=auth.uid())
    and (select campuslink_private.is_verified_student());
$$;

-- Protect the existing issuance endpoint, including its legacy overload.
create function campuslink_private.enforce_club_join_policy()
returns trigger language plpgsql security definer set search_path='' as $$
declare subject public.clubs%rowtype; selected campuslink_private.club_join_policies%rowtype;
begin
  if new.purpose <> 'join' then return new; end if;
  select * into selected from campuslink_private.club_join_policies where club_id=new.club_id;
  if not found then return new; end if;
  select * into subject from public.clubs where id=new.club_id;
  if subject.leader_id is distinct from auth.uid() or subject.leader_id is distinct from new.issuer_id
    or (selected.policy='request_approval' and not exists(select from campuslink_private.club_join_requests r where r.club_id=new.club_id
      and r.recipient_id=new.recipient_id and r.policy_revision=selected.revision
      and r.leadership_revision=subject.leadership_revision and r.status='approved'
      and r.decided_by=subject.leader_id and r.invitation_id is null)) then
    raise exception using errcode='42501', message='This joining policy requires current Leader approval.';
  end if;
  return new;
end;
$$;
create trigger enforce_club_join_policy before insert on public.club_membership_invitations
  for each row execute function campuslink_private.enforce_club_join_policy();

create function public.request_club_join_approval(p_club_id uuid,p_recipient_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); recipient uuid:=coalesce(p_recipient_id,actor); leader uuid;
  selected campuslink_private.club_join_policies%rowtype; leadership uuid; existing uuid;
begin
  leader:=campuslink_private.lock_club_for_membership(p_club_id,false,true);
  select * into selected from campuslink_private.club_join_policies where club_id=p_club_id;
  if leader is null or not found or not (
    (selected.policy='request_approval' and p_recipient_id is null and actor<>leader) or
    (selected.policy='officer_approval' and p_recipient_id is not null and actor<>recipient and actor<>leader
      and campuslink_private.has_club_management_permission(p_club_id,actor,'manage_invitations',clock_timestamp()))
  ) then raise exception using errcode='42501', message='This request is unavailable.'; end if;
  select leadership_revision into leadership from public.clubs where id=p_club_id;
  if not campuslink_private.is_verified_student(recipient) or recipient=leader
    or exists(select from public.club_rejoin_restrictions where club_id=p_club_id and student_id=recipient)
    or exists(select from public.club_membership_terms where club_id=p_club_id and student_id=recipient
      and ended_at is null and (expires_at is null or expires_at>clock_timestamp()))
    or exists(select from public.club_membership_invitations where club_id=p_club_id and recipient_id=recipient
      and status='pending' and expires_at>clock_timestamp()) then
    raise exception using errcode='PT422', message='The prospective member cannot request an invitation.';
  end if;
  select id into existing from campuslink_private.club_join_requests
  where club_id=p_club_id and recipient_id=recipient and policy_revision=selected.revision
    and leadership_revision=leadership and status='pending';
  if found then
    if not exists(select from campuslink_private.club_join_requests where id=existing and requested_by=actor) then
      raise exception using errcode='PT409', message='An approval is already pending.';
    end if;
    return existing;
  end if;
  if (select count(*) from campuslink_private.club_join_requests where club_id=p_club_id and requested_by=actor
    and created_at>clock_timestamp()-interval '1 day') >= (case when p_recipient_id is null then 3 else 30 end) then
    raise exception using errcode='PT422', message='Approval request limit reached. Try again tomorrow.';
  end if;
  insert into campuslink_private.club_join_requests(club_id,recipient_id,requested_by,policy,policy_revision,leadership_revision)
  values (p_club_id,recipient,actor,selected.policy,selected.revision,leadership) returning id into existing;
  return existing;
end;
$$;

create function public.get_club_join_approvals(p_club_id uuid,p_offset integer default 0)
returns table(id uuid,recipient_name text,policy text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select r.id, pr.full_name, r.policy, r.created_at
  from campuslink_private.club_join_requests r join public.clubs c on c.id=r.club_id
  join campuslink_private.club_join_policies p on p.club_id=c.id
  left join public.profiles pr on pr.id=r.recipient_id
  where c.id=p_club_id and c.leader_id=auth.uid() and c.status='active'
    and r.status='pending' and r.policy_revision=p.revision and r.leadership_revision=c.leadership_revision
    and (select campuslink_private.is_verified_student())
  order by r.created_at,r.id limit 21 offset greatest(0,coalesce(p_offset,0));
$$;

create function public.decide_club_join_approval(p_club_id uuid,p_request_id uuid,p_approve boolean)
returns text language plpgsql security definer set search_path='' as $$
declare request campuslink_private.club_join_requests%rowtype; issued uuid;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id,true,true);
  select r.* into request from campuslink_private.club_join_requests r
    join public.clubs c on c.id=r.club_id join campuslink_private.club_join_policies p on p.club_id=c.id
    where r.club_id=p_club_id and r.id=p_request_id and r.policy_revision=p.revision
      and r.leadership_revision=c.leadership_revision;
  if not found or p_approve is null then raise exception using errcode='PT422',message='Request unavailable.'; end if;
  if request.status <> 'pending' then return request.status; end if;
  if p_approve and request.policy='officer_approval' and not campuslink_private.has_club_management_permission(
      p_club_id,request.requested_by,'manage_invitations',clock_timestamp()) then
    raise exception using errcode='42501',message='The officer no longer has invitation authority.';
  end if;
  update campuslink_private.club_join_requests set status=case when p_approve then 'approved' else 'rejected' end,
    decided_by=auth.uid(),decided_at=clock_timestamp() where id=request.id returning status into request.status;
  if p_approve then
    issued:=public.issue_club_membership_invitation(p_club_id,request.recipient_id,'join',null);
    update campuslink_private.club_join_requests set invitation_id=issued where id=request.id;
  end if;
  return request.status;
end;
$$;

revoke all on function campuslink_private.reset_club_join_policy(),campuslink_private.enforce_club_join_policy()
  from public,anon,authenticated,service_role;
revoke all on function public.set_club_join_policy(uuid,text,integer,numeric),public.get_club_join_state(uuid),
  public.request_club_join_approval(uuid,uuid),public.get_club_join_approvals(uuid,integer),
  public.decide_club_join_approval(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_club_join_policy(uuid,text,integer,numeric),public.get_club_join_state(uuid),
  public.request_club_join_approval(uuid,uuid),public.get_club_join_approvals(uuid,integer),
  public.decide_club_join_approval(uuid,uuid,boolean) to authenticated;
commit;
