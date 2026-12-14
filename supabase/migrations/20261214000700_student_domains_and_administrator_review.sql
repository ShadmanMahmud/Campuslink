begin;
set local lock_timeout='5s';

alter table campuslink_private.institution_email_policy add unique(institution_root);
create table campuslink_private.approved_student_domains (
  domain text primary key check (domain ~ '^[a-z0-9]+(-[a-z0-9]+)*([.][a-z0-9]+(-[a-z0-9]+)*)+$'),
  institution_root text not null references campuslink_private.institution_email_policy(institution_root),
  enabled boolean not null default false,
  check (right(domain,length(institution_root)+1)='.'||institution_root)
);
insert into campuslink_private.approved_student_domains(domain,institution_root,enabled)
  select student_domain,institution_root,true from campuslink_private.institution_email_policy;
alter table campuslink_private.institution_email_policy drop column student_domain;
alter table campuslink_private.approved_student_domains enable row level security;
revoke all on campuslink_private.approved_student_domains from public,anon,authenticated,service_role;

create or replace function campuslink_private.matches_student_domain(p_email text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from campuslink_private.approved_student_domains d
    where d.enabled and p_email ~ '^[^[:space:]@]+@[^[:space:]@]+$'
      and lower(split_part(p_email,'@',2))=d.domain);
$$;

-- Enabled domains are public policy. Disabled entries, Auth records and table ACLs stay private.
create function public.campuslink_student_domains()
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(domain order by domain),'{}'::text[])
    from campuslink_private.approved_student_domains where enabled;
$$;
revoke all on function public.campuslink_student_domains() from public,anon,authenticated,service_role;
grant execute on function public.campuslink_student_domains() to anon,authenticated;

-- The domain-aware definitions of student inspection and programme filters
-- follow below, retaining their existing authorization and row contracts.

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
    case when not campuslink_private.is_verified_student(u.id) then 'unverified'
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

create or replace function public.campuslink_admin_programmes()
returns setof text language plpgsql stable security definer set search_path='' as $$
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Student directory access denied.';
  end if;
  return query select min(btrim(p.course))
  from public.profiles p join auth.users u on u.id=p.id
  where campuslink_private.matches_student_domain(u.email) and nullif(btrim(p.course),'') is not null
  group by lower(btrim(p.course)) order by lower(btrim(p.course)) limit 50;
end;
$$;


-- Protect managed Auth state for the duration of an administrative write.
-- Auth can take its own locks in a different order. Fail closed on a contested
-- session or factor instead of waiting while holding application role locks.
create function campuslink_private.lock_totp_session(p_user uuid,p_session text)
returns auth.sessions language plpgsql security definer set search_path='' as $$
declare verified auth.sessions;
begin
  select s.* into verified from auth.sessions s
  join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
  where s.id=case when p_session ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_session::uuid end
    and s.user_id=p_user and s.aal::text='aal2'
    and (s.not_after is null or s.not_after>clock_timestamp())
    and f.status='verified' and f.factor_type='totp'
  for share of s,f nowait;
  return verified;
exception when lock_not_available then
  return null;
end;
$$;
revoke all on function campuslink_private.lock_totp_session(uuid,text) from public,anon,authenticated,service_role;

create or replace function campuslink_private.lock_administrator_authority(actor uuid)
returns text language plpgsql set search_path='' as $$
declare session_row auth.sessions; credential_locked boolean; assignment_locked boolean; current_authority text;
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
  if actor=auth.uid() and credential_locked then
    session_row:=campuslink_private.lock_totp_session(actor,auth.jwt()->>'session_id');
    if session_row.id is null then return null; end if;
  end if;
  current_authority:=campuslink_private.administrator_authority(actor);
  return case when current_authority in ('administrator','super_administrator') and credential_locked then current_authority
    when current_authority='legacy_administrator' and assignment_locked then current_authority end;
end;
$$;

create or replace function campuslink_private.recover_administrator_totp(p_user uuid,p_session uuid,p_reason text)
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
  candidate:=campuslink_private.lock_totp_session(p_user,p_session::text);
  if candidate.id is null or candidate.created_at<=clock_timestamp()-interval '15 minutes'
    or not exists(select from campuslink_private.administrator_credentials c
      where c.user_id=p_user and candidate.created_at>=c.sessions_after) then
    raise exception using errcode='42501',message='A fresh verified replacement TOTP session is required.';
  end if;
  -- GoTrue can change the verified factor on the same Auth session. A JWT
  -- issued before the owner completed recovery must not inherit the new pin.
  update campuslink_private.administrator_credentials set factor_id=candidate.factor_id,sessions_after=candidate.created_at,
    tokens_after=floor(extract(epoch from clock_timestamp()))::bigint+1
    where user_id=p_user and factor_id<>candidate.factor_id;
  if not found then raise exception using errcode='42501',message='A separate replacement authenticator is required.'; end if;
  perform campuslink_private.audit_administrator('totp_recovered',null,'owner',p_user,null,btrim(p_reason));
end;
$$;




alter table campuslink_private.administrator_invitations add column retired_user_id uuid;

-- Owner-only retirement applies only to a revoked invitation that never
-- activated. Keep the old UUID in the history while removing its Auth principal
-- and managed sessions/factors. A new invite must create a different UUID.
create function campuslink_private.retire_revoked_administrator_setup(p_id uuid,p_reason text)
returns uuid language plpgsql set search_path='' as $$
declare revoked campuslink_private.administrator_invitations;
declare target uuid;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
    raise exception using errcode='22023',message='Enter the approved retirement case reference.';
  end if;
  select * into revoked from campuslink_private.administrator_invitations where id=p_id;
  if not found or revoked.authority<>'administrator' or revoked.user_id is null
    or revoked.revoked_at is null or revoked.consumed_at is not null then
    raise exception using errcode='42501',message='A revoked and never-activated administrator setup is required.';
  end if;
  target:=revoked.user_id;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(revoked.email,72016));
  perform from auth.users u where u.id=target and lower(u.email)=revoked.email for update;
  if not found then raise exception using errcode='42501',message='The bound Auth identity could not be verified.'; end if;
  perform from campuslink_private.account_identities i where i.user_id=target
    and i.category='administrative' and i.authority='administrator' and i.state='pending' for update;
  if not found or exists(select from campuslink_private.administrator_profiles where user_id=target)
    or exists(select from campuslink_private.administrator_credentials where user_id=target)
    or exists(select from campuslink_private.platform_administrators where user_id=target)
    or exists(select from public.profiles p where p.id=target) then
    raise exception using errcode='42501',message='Only a never-activated administrator identity can be retired.';
  end if;
  update campuslink_private.administrator_invitations set user_id=null,retired_user_id=target
    where id=p_id and user_id=target and revoked_at is not null and consumed_at is null and retired_user_id is null;
  if not found then raise exception using errcode='PT409',message='The revoked invitation changed.'; end if;
  delete from campuslink_private.account_identities where user_id=target;
  delete from auth.users where id=target;
  perform campuslink_private.audit_administrator('revoked_setup_retired',null,'owner',target,p_id,btrim(p_reason));
  return target;
end;
$$;
revoke all on function campuslink_private.retire_revoked_administrator_setup(uuid,text) from public,anon,authenticated,service_role;

create function campuslink_private.administrator_invitation_status(i campuslink_private.administrator_invitations,p_state text)
returns text language sql stable set search_path='' as $$
  select case when i.revoked_at is not null then 'revoked'
    when i.consumed_at is not null and p_state in ('active','suspended') then p_state
    when i.expires_at<=statement_timestamp() then 'expired' else 'pending' end;
$$;
revoke all on function campuslink_private.administrator_invitation_status(campuslink_private.administrator_invitations,text)
from public,anon,authenticated,service_role;

create function public.campuslink_admin_account_counts()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='Verified Super Administrator access required.';
  end if;
  return (select jsonb_build_object(
    'active',count(*) filter (where current_state.value='active'),
    'pending',count(*) filter (where current_state.value='pending'),
    'suspended',count(*) filter (where current_state.value='suspended'))
    from campuslink_private.administrator_invitations i
    left join campuslink_private.account_identities a on a.user_id=i.user_id
    cross join lateral (select campuslink_private.administrator_invitation_status(i,a.state) value) current_state);
end;
$$;
revoke all on function public.campuslink_admin_account_counts() from public,anon,authenticated,service_role;
grant execute on function public.campuslink_admin_account_counts() to authenticated;

create or replace function public.campuslink_admin_accounts(p_search text default '',p_status text default null,p_offset integer default 0)
returns table(id uuid,name text,email text,authority text,status text,delivery text,expires_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='Verified Super Administrator access required.';
  end if;
  if p_offset is null or p_offset not between 0 and 100000 or char_length(coalesce(p_search,''))>120
    or (p_status is not null and p_status not in ('active','pending','expired','revoked','suspended')) then
    raise exception using errcode='22023',message='Invalid administrator filters.';
  end if;
  return query
    select i.id,coalesce(p.full_name,i.recipient_name),i.email,i.authority,current_state.value,i.delivery,i.expires_at
    from campuslink_private.administrator_invitations i
    left join campuslink_private.account_identities a on a.user_id=i.user_id
    left join campuslink_private.administrator_profiles p on p.user_id=i.user_id
    cross join lateral (select campuslink_private.administrator_invitation_status(i,a.state) value) current_state
    where (p_status is null or current_state.value=p_status)
      and strpos(lower(concat_ws(' ',p.full_name,i.recipient_name,i.email)),lower(btrim(coalesce(p_search,''))))>0
    order by i.issued_at desc,i.id limit 21 offset p_offset;
end;
$$;


create table campuslink_private.administrator_setup_sessions (
  invitation_id uuid primary key references campuslink_private.administrator_invitations(id),
  generation integer not null,
  session_id uuid not null
);
alter table campuslink_private.administrator_setup_sessions enable row level security;
revoke all on campuslink_private.administrator_setup_sessions from public,anon,authenticated,service_role;

create function campuslink_private.current_admin_setup_session(i campuslink_private.administrator_invitations)
returns boolean language sql stable set search_path='' as $$
  select exists(select from campuslink_private.administrator_setup_sessions claim
    join auth.sessions s on s.id=claim.session_id and s.user_id=i.user_id
    where claim.invitation_id=i.id and claim.generation=i.generation
      and s.id::text=(auth.jwt()->>'session_id') and i.user_id=auth.uid()
      and (s.not_after is null or s.not_after>statement_timestamp()) and s.created_at>=i.issued_at);
$$;

create function public.campuslink_claim_administrator_setup(p_id uuid,p_proof text)
returns text language plpgsql security definer set search_path='' as $$
declare invitation campuslink_private.administrator_invitations; state text; session_id uuid;
begin
  select * into invitation from campuslink_private.administrator_invitations i
    where i.id=p_id and i.user_id=auth.uid() for update;
  state:=public.campuslink_admin_setup_status(p_id,p_proof);
  if state<>'ready' then return state; end if;
  select s.id into session_id from auth.sessions s where s.user_id=auth.uid() and s.id::text=(auth.jwt()->>'session_id');
  if session_id is null then return 'invalid'; end if;
  insert into campuslink_private.administrator_setup_sessions as existing(invitation_id,generation,session_id)
    values(invitation.id,invitation.generation,session_id)
    on conflict(invitation_id) do update set generation=excluded.generation,session_id=excluded.session_id
      where existing.generation<excluded.generation or existing.session_id=excluded.session_id;
  return case when found then 'ready' else 'invalid' end;
end;
$$;

create function public.campuslink_resume_administrator_setup()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((select jsonb_build_object('state',case when i.revoked_at is not null then 'revoked'
      when i.consumed_at is not null then 'used' when i.expires_at<=statement_timestamp() then 'expired' else 'ready' end,
      'name',i.recipient_name,'password_set',coalesce(u.encrypted_password,'')<>''
        and encode(sha256(convert_to(u.encrypted_password,'UTF8')),'hex')<>i.provisioned_password_fingerprint)
    from campuslink_private.administrator_invitations i
    join auth.users u on u.id=i.user_id and lower(u.email)=i.email
    where i.user_id=auth.uid() and u.email_confirmed_at is not null
      and campuslink_private.current_admin_setup_session(i)),jsonb_build_object('state','invalid'));
$$;

revoke all on function campuslink_private.current_admin_setup_session(campuslink_private.administrator_invitations),
 public.campuslink_claim_administrator_setup(uuid,text),public.campuslink_resume_administrator_setup()
 from public,anon,authenticated,service_role;
grant execute on function public.campuslink_claim_administrator_setup(uuid,text),public.campuslink_resume_administrator_setup() to authenticated;


create or replace function public.campuslink_activate_administrator(p_id uuid,p_proof text,p_name text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
  account auth.users;
  ticket campuslink_private.administrator_invitations;
  identity campuslink_private.account_identities;
  verified_session auth.sessions;
begin
  select * into account from auth.users where id=actor for update;
  select * into identity from campuslink_private.account_identities where user_id=actor for update;
  select * into ticket from campuslink_private.administrator_invitations where user_id=actor and (id=p_id or (p_id is null and campuslink_private.current_admin_setup_session(administrator_invitations))) for update;
  if auth.jwt()->>'aal'='aal2' then
    verified_session:=campuslink_private.lock_totp_session(actor,auth.jwt()->>'session_id');
  end if;
  if ticket.id is null or (case when p_proof is null then not campuslink_private.current_admin_setup_session(ticket)
      else ticket.proof_digest is distinct from campuslink_private.invitation_digest(p_proof) end)
    or (exists(select from campuslink_private.administrator_setup_sessions c
      where c.invitation_id=ticket.id and c.generation=ticket.generation)
      and not campuslink_private.current_admin_setup_session(ticket))
    or ticket.revoked_at is not null or ticket.consumed_at is not null or ticket.expires_at<=clock_timestamp()
    or identity.category is distinct from 'administrative' or identity.state is distinct from 'pending'
    or identity.authority is distinct from ticket.authority or lower(account.email) is distinct from ticket.email
    or account.email_confirmed_at is null or account.deleted_at is not null or account.banned_until>clock_timestamp()
    or coalesce(account.encrypted_password,'')='' or ticket.provisioned_password_fingerprint is null
    or encode(sha256(convert_to(account.encrypted_password,'UTF8')),'hex')=ticket.provisioned_password_fingerprint
    or verified_session.id is null or verified_session.created_at<ticket.issued_at then
    raise exception using errcode='42501',message='This setup is unavailable. Verify the latest link and your authenticator.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then
    raise exception using errcode='22023',message='Enter your full name.';
  end if;
  insert into campuslink_private.administrator_profiles(user_id,full_name) values(actor,btrim(p_name));
  insert into campuslink_private.administrator_credentials(user_id,email,factor_id,sessions_after)
    values(actor,ticket.email,verified_session.factor_id,verified_session.created_at);
  update campuslink_private.account_identities set state='active' where user_id=actor;
  update campuslink_private.administrator_invitations set consumed_at=clock_timestamp() where id=ticket.id;
  perform campuslink_private.audit_administrator('activated',actor,ticket.authority,actor,ticket.id);
end;
$$;

create or replace function public.campuslink_message_mutation(p_scope text,p_club uuid,p_thread uuid,p_action text,
  p_id bigint default null,p_version integer default null,p_body text default null,p_request uuid default null,
  p_parent bigint default null,p_seen bigint[] default null,p_explanation text default null) returns text
language plpgsql security definer set search_path='' as $$
declare
  t campuslink_private.message_threads;
  target campuslink_private.messages;
  since timestamptz;
  moment timestamptz;
  actor uuid := auth.uid();
  content text := btrim(p_body);
  payload_digest bytea := case when p_action='send' and char_length(content) between 1 and 4000
    then pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(content,p_parent)::text,'UTF8')) end;
begin
  -- Serialize with actor verification changes before taking Club or listing locks.
  perform from auth.users where id=actor for share;
  if not found then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  -- Take the same club row lock used by membership and officer mutations, before locking the thread.
  select * into t from campuslink_private.message_threads where id=p_thread;
  if t.kind in ('group','club','membership') then
    perform from public.clubs c where c.id=t.subject for update;
  elsif t.kind='marketplace' then
    perform from public.marketplace_listings l where l.id=t.subject for share;
  elsif t.kind='university' then
    if campuslink_private.lock_administrator_authority(t.initiator) is null and p_scope='administrator' then
      raise exception using errcode='42501',message='Current administrator authorization is required.';
    end if;
  end if;
  select * into t from campuslink_private.message_threads where id=p_thread for update;
  moment := clock_timestamp();
  since := campuslink_private.message_access(t,p_scope,p_club,false,moment);
  if t.id is null or since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  if p_action='read' then
    if coalesce(cardinality(p_seen),0)>50 then raise exception using errcode='22023',message='Too many messages.'; end if;
    insert into campuslink_private.message_reads(viewer,message_id)
    select actor,m.id from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since
      and m.id=any(p_seen) and m.author<>actor on conflict do nothing;
    return null;
  end if;
  if p_action='send' then
    select * into target from campuslink_private.messages m where m.thread_id=t.id and m.author=actor
      and m.request_id=p_request and m.created_at>=since;
    if found then
      if payload_digest is null
        or (target.request_digest is not null and target.request_digest<>payload_digest) then
        raise exception using errcode='PT409',message='This send request already identifies another message.';
      end if;
      return target.id::text;
    end if;
  else
    select * into target from campuslink_private.messages m where m.thread_id=t.id and m.id=p_id and m.created_at>=since;
    if not found then raise exception using errcode='42501',message='Message unavailable.'; end if;
  end if;
  if p_action='report' and p_scope='student' and t.kind<>'group' and target.author<>actor and target.removed is null then
    insert into campuslink_private.message_reports(message_id,reporter,reason,explanation)
    values(target.id,actor,content,coalesce(p_explanation,'')) on conflict (reporter,message_id) do nothing;
    return target.id::text;
  end if;
  if campuslink_private.message_access(t,p_scope,p_club,true,moment) is null then
    raise exception using errcode='42501',message='This conversation is read-only.';
  end if;
  if p_action='send' and p_request is not null and char_length(content) between 1 and 4000 and (
    p_parent is null or exists(select from campuslink_private.messages m
      where m.thread_id=t.id and m.id=p_parent and m.created_at>=since and m.removed is null)) then
    insert into campuslink_private.messages(thread_id,author,request_id,parent_id,body,created_at,request_digest)
    values(t.id,actor,p_request,p_parent,content,moment,payload_digest) returning id into target.id;
  elsif p_action='edit' and target.author=actor and target.removed is null and target.version=p_version
     and char_length(content) between 1 and 4000 then
    update campuslink_private.messages set body=content,edited_at=moment,version=version+1 where id=target.id;
  elsif p_action='delete' and target.author=actor and target.removed is null and target.version=p_version then
    update campuslink_private.messages set body=null,removed='deleted',version=version+1 where id=target.id;
  elsif p_action='moderate' and t.kind='group' and target.author<>actor and target.removed is null
     and target.version=p_version and char_length(content) between 1 and 500
     and exists(select from public.clubs c where c.id=t.subject and c.leader_id=actor) then
    update campuslink_private.messages set body=null,removed='moderated',version=version+1 where id=target.id;
    insert into campuslink_private.message_removals(message_id,actor,reason) values(target.id,actor,content);
  else
    raise exception using errcode='42501',message='Message action unavailable. Refresh the conversation and try again.';
  end if;
  return target.id::text;
end;
$$;

commit;
