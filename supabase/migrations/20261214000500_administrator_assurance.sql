begin;
set local lock_timeout='5s';

create table campuslink_private.institution_email_policy (
  singleton boolean primary key default true check (singleton),
  institution_root text not null check (institution_root ~ '^[a-z0-9]+([.-][a-z0-9]+)*[.][a-z]{2,}$'),
  student_domain text not null check (student_domain ~ '^[a-z0-9]+([.-][a-z0-9]+)*[.][a-z]{2,}$'),
  check (right(student_domain,length(institution_root)+1)='.'||institution_root)
);
insert into campuslink_private.institution_email_policy(institution_root,student_domain)
values ('taylors.edu.my','sd.taylors.edu.my');

create table campuslink_private.administrator_credentials (
  user_id uuid primary key references campuslink_private.administrator_profiles(user_id) on delete restrict,
  email text not null check (email=lower(btrim(email))),
  factor_id uuid not null unique references auth.mfa_factors(id) on delete restrict,
  sessions_after timestamptz not null,
  tokens_after bigint not null default 0 check (tokens_after>=0)
);

create table campuslink_private.administrator_account_audit (
  id bigint generated always as identity primary key,
  action text not null,
  actor_id uuid,
  actor_name text not null,
  actor_authority text not null check (actor_authority in ('owner','administrator','super_administrator')),
  target_id uuid,
  invitation_id uuid,
  reason text check (char_length(reason)<=500),
  recorded_at timestamptz not null default clock_timestamp()
);

alter table campuslink_private.institution_email_policy enable row level security;
alter table campuslink_private.administrator_credentials enable row level security;
alter table campuslink_private.administrator_account_audit enable row level security;
revoke all on campuslink_private.institution_email_policy,campuslink_private.administrator_credentials,
  campuslink_private.administrator_account_audit from public,anon,authenticated,service_role;

create function campuslink_private.matches_student_domain(p_email text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from campuslink_private.institution_email_policy p
    where p_email ~ '^[^[:space:]@]+@[^[:space:]@]+$'
    and lower(split_part(p_email,'@',2))=p.student_domain);
$$;

create or replace function campuslink_private.is_verified_student(student_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from auth.users u
    where u.id=student_id and u.email_confirmed_at is not null
    and campuslink_private.matches_student_domain(u.email)
    and not exists(select from campuslink_private.account_identities i where i.user_id=u.id and i.category='administrative'));
$$;

-- The installed hook name and the repository's alternate hook both retain an exact domain.
create or replace function public.campuslink_before_user_created(event jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
  select case when campuslink_private.matches_student_domain(event #>> '{user,email}') then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"Use your approved Taylor’s student email to create a CampusLink account."}}'::jsonb end;
$$;
create or replace function public.require_campuslink_signup_domain(event jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
  select case when campuslink_private.matches_student_domain(event #>> '{user,email}') then '{}'::jsonb
    else '{"error":{"http_code":400,"message":"Use your approved Taylor’s student email to create a CampusLink account."}}'::jsonb end;
$$;
revoke all on function public.campuslink_before_user_created(jsonb),public.require_campuslink_signup_domain(jsonb)
from public,anon,authenticated,service_role;
grant execute on function public.campuslink_before_user_created(jsonb),public.require_campuslink_signup_domain(jsonb) to supabase_auth_admin;

create function campuslink_private.current_totp_session(p_user uuid)
returns auth.sessions language sql stable security definer set search_path='' as $$
  select s from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
  where p_user=auth.uid() and s.user_id=p_user and s.id::text=(auth.jwt()->>'session_id')
    and auth.jwt()->>'aal'='aal2' and s.aal::text='aal2'
    and (s.not_after is null or s.not_after>statement_timestamp())
    and f.status='verified' and f.factor_type='totp';
$$;

-- Eligibility checks for other actors (e.g. Official Messages and leadership offers)
-- do not use the viewer's JWT as proof of the other person's MFA.
create function campuslink_private.effective_administrator(p_actor uuid)
returns text language sql stable security definer set search_path='' as $$
  select case when i.category='administrative' then
    case when i.state='active' and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp()) and exists (
        select from campuslink_private.administrator_credentials c
        join auth.mfa_factors f on f.id=c.factor_id and f.user_id=c.user_id
        where c.user_id=u.id and c.email=lower(u.email) and f.status='verified' and f.factor_type='totp'
      ) then i.authority end
    when not coalesce((select strict_administrator_separation from campuslink_private.account_separation_rollout),true)
      and campuslink_private.is_verified_student(u.id)
      and exists(select from campuslink_private.platform_administrators p where p.user_id=u.id)
    then 'legacy_administrator' end
  from auth.users u left join campuslink_private.account_identities i on i.user_id=u.id
  where u.id=p_actor;
$$;

create or replace function campuslink_private.administrator_authority(actor uuid)
returns text language sql stable security definer set search_path='' as $$
  with candidate as (select campuslink_private.effective_administrator(actor) authority)
  select case when authority='legacy_administrator' or actor is distinct from auth.uid() then authority
    when exists(select from campuslink_private.administrator_credentials c
        cross join lateral campuslink_private.current_totp_session(actor) s
        where c.user_id=actor and c.factor_id=s.factor_id and s.created_at>=c.sessions_after
          and (c.tokens_after=0 or case when auth.jwt()->>'iat' ~ '^[0-9]{1,12}$'
            then (auth.jwt()->>'iat')::bigint>=c.tokens_after else false end))
    then authority end
  from candidate;
$$;

create or replace function campuslink_private.lock_administrator_authority(actor uuid)
returns text language plpgsql set search_path='' as $$
declare credential_locked boolean; assignment_locked boolean; current_authority text;
begin
  perform from auth.users where id=actor for share;
  if not found then return null; end if;
  perform from campuslink_private.account_identities where user_id=actor for share;
  perform from campuslink_private.administrator_profiles where user_id=actor for share;
  perform from campuslink_private.administrator_credentials where user_id=actor for share;
  credential_locked := found;
  perform from campuslink_private.platform_administrators where user_id=actor for share;
  assignment_locked := found;
  perform from campuslink_private.account_separation_rollout where singleton for share;
  current_authority:=campuslink_private.administrator_authority(actor);
  return case when current_authority in ('administrator','super_administrator') and credential_locked then current_authority
    when current_authority='legacy_administrator' and assignment_locked then current_authority end;
end;
$$;

create or replace function public.campuslink_account_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'category', case when i.category='administrative' then 'administrative'
      when campuslink_private.is_verified_student(u.id) then 'student' else 'unavailable' end,
    'state',case when i.category='administrative' then
      case when i.state='suspended' then 'suspended'
        when campuslink_private.administrator_authority(u.id) is not null then 'active'
        when campuslink_private.effective_administrator(u.id) is not null then 'mfa_required' else 'pending' end
      when campuslink_private.is_verified_student(u.id) then 'active' else 'unavailable' end,
    'authority',campuslink_private.administrator_authority(u.id),
    'name',case when i.category='administrative' then campuslink_private.account_actor_name(u.id) end
  )
  from auth.users u left join campuslink_private.account_identities i on i.user_id=u.id where u.id=auth.uid();
$$;

create function public.campuslink_admin_recovery_reference()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('account',c.user_id,'session',s.id)
  from campuslink_private.administrator_credentials c
  cross join lateral campuslink_private.current_totp_session(auth.uid()) s
  where c.user_id=auth.uid() and s.factor_id<>c.factor_id and s.created_at>=c.sessions_after
    and s.created_at>statement_timestamp()-interval '15 minutes'
    and campuslink_private.effective_administrator(c.user_id) in ('administrator','super_administrator');
$$;
revoke all on function public.campuslink_admin_recovery_reference() from public,anon,authenticated,service_role;
grant execute on function public.campuslink_admin_recovery_reference() to authenticated;

create function campuslink_private.require_super_write()
returns uuid language plpgsql set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if campuslink_private.lock_administrator_authority(actor) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='Verified Super Administrator access required.';
  end if;
  return actor;
end;
$$;

create function campuslink_private.audit_administrator(p_action text,p_actor uuid,p_role text,p_target uuid,p_invitation uuid,p_reason text default null)
returns void language sql set search_path='' as $$
  insert into campuslink_private.administrator_account_audit(action,actor_id,actor_name,actor_authority,target_id,invitation_id,reason)
  values(p_action,p_actor,coalesce(campuslink_private.account_actor_name(p_actor),'Project owner'),p_role,p_target,p_invitation,p_reason);
$$;

create function campuslink_private.protect_super_auth()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (select from campuslink_private.account_identities i join campuslink_private.administrator_credentials c on c.user_id=i.user_id
    where i.user_id=old.id and i.authority='super_administrator' and i.state='active')
    and (new.email_confirmed_at is null or new.deleted_at is not null or new.banned_until>clock_timestamp()) then
    raise exception using errcode='42501',message='Preserve the effective Super Administrator Auth account.';
  end if;
  return new;
end;
$$;
create trigger campuslink_protect_super_auth before update of email_confirmed_at,deleted_at,banned_until on auth.users
for each row execute function campuslink_private.protect_super_auth();

create function campuslink_private.protect_bound_totp()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (new.status is distinct from old.status or new.user_id is distinct from old.user_id or new.factor_type is distinct from old.factor_type)
    and exists(select from campuslink_private.administrator_credentials where factor_id=old.id) then
    raise exception using errcode='42501',message='Replace the approved administrator authenticator before changing it.';
  end if;
  return new;
end;
$$;
create trigger campuslink_protect_bound_totp before update of status,user_id,factor_type on auth.mfa_factors
for each row execute function campuslink_private.protect_bound_totp();

create function campuslink_private.guard_administrator_credentials()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then
    if exists(select from campuslink_private.account_identities
      where user_id=old.user_id and authority='super_administrator' and state='active') then
      raise exception using errcode='42501',message='Preserve the effective Super Administrator credentials.';
    end if;
    return old;
  end if;
  if (tg_op='UPDATE' and (new.user_id is distinct from old.user_id or new.email is distinct from old.email))
    or not exists(select from auth.mfa_factors f join auth.users u on u.id=f.user_id
       where f.id=new.factor_id and f.user_id=new.user_id and f.status='verified' and f.factor_type='totp'
       and u.email_confirmed_at is not null and lower(u.email)=new.email) then
    raise exception using errcode='42501',message='Credentials require a verified TOTP factor belonging to this account.';
  end if;
  return new;
end;
$$;
create trigger campuslink_guard_administrator_credentials
before insert or update or delete on campuslink_private.administrator_credentials
for each row execute function campuslink_private.guard_administrator_credentials();

-- Project owner replaces a pinned authenticator only after the same principal
-- has proved an independently enrolled replacement through a live Auth session.
create function campuslink_private.recover_administrator_totp(p_user uuid,p_session uuid,p_reason text)
returns void language plpgsql set search_path='' as $$
declare candidate auth.sessions;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
    raise exception using errcode='22023',message='Provide a recovery case reference without secrets.';
  end if;
  perform from auth.users where id=p_user and email_confirmed_at is not null and deleted_at is null for share;
  if not found then raise exception using errcode='42501',message='Verified administrator account required.'; end if;
  perform from campuslink_private.account_identities where user_id=p_user and state='active' for update;
  if not found then raise exception using errcode='42501',message='Active administrator account required.'; end if;
  select s.* into candidate from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
    join campuslink_private.administrator_credentials c on c.user_id=s.user_id and s.created_at>=c.sessions_after
    where s.id=p_session and s.user_id=p_user and s.aal::text='aal2' and f.factor_type='totp' and f.status='verified'
      and s.created_at>clock_timestamp()-interval '15 minutes' and (s.not_after is null or s.not_after>clock_timestamp())
    for share of f;
  if not found then raise exception using errcode='42501',message='A fresh verified replacement TOTP session is required.'; end if;
  -- GoTrue can change the verified factor on the same Auth session. A JWT
  -- issued before the owner completed recovery must not inherit the new pin.
  update campuslink_private.administrator_credentials set factor_id=candidate.factor_id,sessions_after=candidate.created_at,
    tokens_after=floor(extract(epoch from clock_timestamp()))::bigint+1
    where user_id=p_user and factor_id<>candidate.factor_id;
  if not found then raise exception using errcode='42501',message='A separate replacement authenticator is required.'; end if;
  perform campuslink_private.audit_administrator('totp_recovered',null,'owner',p_user,null,btrim(p_reason));
end;
$$;

revoke all on function campuslink_private.matches_student_domain(text),campuslink_private.current_totp_session(uuid),
  campuslink_private.effective_administrator(uuid),campuslink_private.require_super_write(),
  campuslink_private.audit_administrator(text,uuid,text,uuid,uuid,text),campuslink_private.protect_super_auth(),
  campuslink_private.protect_bound_totp(),campuslink_private.guard_administrator_credentials(),
  campuslink_private.recover_administrator_totp(uuid,uuid,text)
from public,anon,authenticated,service_role;

commit;
