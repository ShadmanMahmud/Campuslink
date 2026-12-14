begin;
set local lock_timeout='5s';

create table campuslink_private.administrator_invitations (
  id uuid primary key,
  email text not null check (email=lower(btrim(email))),
  recipient_name text not null check (char_length(btrim(recipient_name)) between 1 and 120),
  authority text not null default 'administrator' check (authority in ('administrator','super_administrator')),
  user_id uuid unique references auth.users(id) on delete restrict,
  proof_digest text not null check (proof_digest ~ '^[0-9a-f]{64}$'),
  provisioned_password_fingerprint text,
  generation integer not null default 1 check (generation>0),
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  issued_by uuid,
  delivery text not null default 'sending' check (delivery in ('sending','sent','failed','owner')),
  revoked_at timestamptz,
  consumed_at timestamptz,
  check(expires_at>issued_at and expires_at<=issued_at+interval '48 hours'),
  check(revoked_at is null or consumed_at is null)
);
create unique index administrator_one_open_invitation on campuslink_private.administrator_invitations(email)
where revoked_at is null and consumed_at is null;
alter table campuslink_private.administrator_invitations enable row level security;
revoke all on campuslink_private.administrator_invitations from public,anon,authenticated,service_role;

-- Only GoTrue's trusted Auth Admin create route can set raw_app_meta_data.
-- GoTrue adds app metadata after the INSERT in the same creation transaction.
-- The server supplies the reserved UUID in the create request. An email match
-- alone can never bind an existing account.
create function campuslink_private.bind_invited_auth_user()
returns trigger language plpgsql security definer set search_path='' as $$
declare ticket campuslink_private.administrator_invitations;
begin
  if tg_op='UPDATE' and (new.raw_app_meta_data->>'campuslink_admin_invitation')
      is not distinct from (old.raw_app_meta_data->>'campuslink_admin_invitation') then
    return new;
  end if;
  if new.raw_app_meta_data ? 'campuslink_admin_invitation' then
    select * into ticket from campuslink_private.administrator_invitations
      where id::text=new.raw_app_meta_data->>'campuslink_admin_invitation' for update;
    if not found or ticket.id<>new.id or ticket.authority<>'administrator' or ticket.user_id is not null
      or ticket.revoked_at is not null or ticket.consumed_at is not null or ticket.expires_at<=clock_timestamp()
      or ticket.email is distinct from lower(new.email) or new.email_confirmed_at is not null then
      raise exception using errcode='42501',message='Administrator provisioning is unavailable.';
    end if;
    insert into campuslink_private.account_identities(user_id,category,authority,state)
      values(new.id,'administrative','administrator','pending');
    update campuslink_private.administrator_invitations set user_id=new.id,
      provisioned_password_fingerprint=encode(sha256(convert_to(coalesce(new.encrypted_password,''),'UTF8')),'hex')
      where id=ticket.id;
  end if;
  return new;
end;
$$;
create trigger campuslink_bind_invited_auth_user after insert or update of raw_app_meta_data on auth.users
for each row execute function campuslink_private.bind_invited_auth_user();

create function campuslink_private.protect_administrator_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if lower(new.email) is distinct from lower(old.email) and exists(
    select from campuslink_private.account_identities where user_id=old.id and category='administrative'
  ) then
    raise exception using errcode='42501',message='Administrator email changes require project-owner recovery.';
  end if;
  return new;
end;
$$;
create trigger campuslink_protect_administrator_email before update of email on auth.users
for each row execute function campuslink_private.protect_administrator_email();

create function campuslink_private.reject_administrator_audit_change()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception using errcode='42501',message='Administrator account history is append-only.';
end;
$$;
create trigger administrator_audit_immutable before update or delete or truncate on campuslink_private.administrator_account_audit
for each statement execute function campuslink_private.reject_administrator_audit_change();

create function campuslink_private.prepare_first_super_administrator(p_user uuid,p_invitation uuid,p_name text,p_digest text)
returns void language plpgsql set search_path='' as $$
declare account auth.users; issued timestamptz:=clock_timestamp();
begin
  perform pg_catalog.pg_advisory_xact_lock(72016,1);
  select * into account from auth.users where id=p_user for update;
  if not found or account.email is null or account.email_confirmed_at is not null
    or account.raw_app_meta_data->>'campuslink_super_setup' is distinct from p_invitation::text
    or account.deleted_at is not null
    or exists(select from auth.sessions where user_id=p_user)
    or exists(select from campuslink_private.account_identities where user_id=p_user or authority='super_administrator')
    or exists(select from public.profiles where id=p_user) then
    raise exception using errcode='42501',message='Use a new, unconfirmed Auth account to provision the first Super Administrator.';
  end if;
  insert into campuslink_private.account_identities(user_id,category,authority,state)
    values(p_user,'administrative','super_administrator','pending');
  insert into campuslink_private.administrator_invitations(id,email,recipient_name,authority,user_id,proof_digest,
    provisioned_password_fingerprint,issued_at,expires_at,delivery)
    values(p_invitation,lower(account.email),btrim(p_name),'super_administrator',p_user,p_digest,
      encode(sha256(convert_to(coalesce(account.encrypted_password,''),'UTF8')),'hex'),
      issued,issued+interval '48 hours','owner');
  perform campuslink_private.audit_administrator('bootstrap_prepared',null,'owner',p_user,p_invitation);
end;
$$;

-- Restore an expired, unfinished bootstrap for the same Auth UUID. Owner only.
create function campuslink_private.reissue_super_setup(p_invitation uuid,p_digest text)
returns void language plpgsql set search_path='' as $$
declare ticket campuslink_private.administrator_invitations; issued timestamptz:=clock_timestamp();
begin
  select * into ticket from campuslink_private.administrator_invitations
    where id=p_invitation and authority='super_administrator' for update;
  if not found or ticket.consumed_at is not null or ticket.revoked_at is not null then
    raise exception using errcode='42501',message='A pending Super Administrator setup is required.';
  end if;
  update campuslink_private.administrator_invitations set proof_digest=p_digest,generation=generation+1,
    issued_at=issued,expires_at=issued+interval '48 hours' where id=ticket.id;
  perform campuslink_private.audit_administrator('bootstrap_reissued',null,'owner',ticket.user_id,ticket.id);
end;
$$;

create function public.campuslink_prepare_admin_invitation(p_id uuid,p_action text,p_email text,p_name text,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=campuslink_private.require_super_write();
  ticket campuslink_private.administrator_invitations;
  address text:=lower(btrim(p_email));
  issued timestamptz:=clock_timestamp();
begin
  if p_id is null or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023',message='Invalid invitation request.';
  end if;
  if p_action='invite' then
    if address is null or char_length(address)>254 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      or p_name is null or char_length(btrim(p_name)) not between 1 and 120 then
      raise exception using errcode='22023',message='Enter a valid name and email address.';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(address,72016));
    if exists(select from auth.users where lower(email)=address)
      or exists(select from campuslink_private.administrator_invitations where email=address and revoked_at is null and consumed_at is null) then
      raise exception using errcode='PT409',message='There is already an account or an invitation for this address.';
    end if;
    insert into campuslink_private.administrator_invitations(id,email,recipient_name,proof_digest,issued_at,expires_at,issued_by)
      values(p_id,address,btrim(p_name),p_digest,issued,issued+interval '48 hours',actor) returning * into ticket;
  elsif p_action='resend' then
    select * into ticket from campuslink_private.administrator_invitations where id=p_id and authority='administrator' for update;
    if not found or ticket.revoked_at is not null or ticket.consumed_at is not null then
      raise exception using errcode='42501',message='A pending administrator invitation is required.';
    end if;
    if ticket.issued_at>issued-interval '60 seconds' then
      raise exception using errcode='PT429',message='Wait one minute before resending.';
    end if;
    if ticket.user_id is null and exists(select from auth.users where lower(email)=ticket.email) then
      raise exception using errcode='PT409',message='This address now belongs to a different account.';
    end if;
    update campuslink_private.administrator_invitations set generation=generation+1,proof_digest=p_digest,
      issued_at=issued,expires_at=issued+interval '48 hours',delivery='sending',issued_by=actor
      where id=ticket.id returning * into ticket;
  else
    raise exception using errcode='22023',message='Choose an invitation action.';
  end if;
  perform campuslink_private.audit_administrator(case when p_action='invite' then 'invited' else 'resent' end,
    actor,'super_administrator',ticket.user_id,ticket.id);
  return jsonb_build_object('id',ticket.id,'email',ticket.email,'user_id',ticket.user_id,
    'generation',ticket.generation,'actor',actor);
end;
$$;

create function public.campuslink_admin_delivery_target(p_id uuid,p_generation integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ticket campuslink_private.administrator_invitations;
begin
  perform campuslink_private.require_super_write();
  select i.* into ticket from campuslink_private.administrator_invitations i
    join auth.users u on u.id=i.user_id and lower(u.email)=i.email
    where i.id=p_id and i.generation=p_generation and i.authority='administrator' and i.delivery='sending'
      and i.revoked_at is null and i.consumed_at is null and i.expires_at>clock_timestamp();
  if not found then raise exception using errcode='42501',message='Invitation delivery is unavailable.'; end if;
  return jsonb_build_object('user_id',ticket.user_id,'email',ticket.email,
    'confirmed',exists(select from auth.users where id=ticket.user_id and email_confirmed_at is not null));
end;
$$;

create function public.campuslink_record_admin_delivery(p_id uuid,p_generation integer,p_delivered boolean)
returns void language plpgsql security definer set search_path='' as $$
declare ticket campuslink_private.administrator_invitations;
begin
  if p_delivered is null then raise exception using errcode='22023',message='Missing delivery result.'; end if;
  update campuslink_private.administrator_invitations set delivery=case when p_delivered then 'sent' else 'failed' end
    where id=p_id and generation=p_generation and authority='administrator' and delivery='sending'
    returning * into ticket;
  if found then
    perform campuslink_private.audit_administrator(case when p_delivered then 'delivery_sent' else 'delivery_failed' end,
      ticket.issued_by,'super_administrator',ticket.user_id,ticket.id);
  end if;
end;
$$;

create function campuslink_private.invitation_digest(p_proof text)
returns text language sql immutable set search_path='' as $$
  select case when p_proof ~ '^[0-9a-f]{64}$' then encode(sha256(convert_to(p_proof,'UTF8')),'hex') end;
$$;

create function public.campuslink_admin_setup_status(p_id uuid,p_proof text)
returns text language sql stable security definer set search_path='' as $$
  select coalesce((select case when i.revoked_at is not null then 'revoked'
    when i.consumed_at is not null then 'used'
    when i.expires_at<=statement_timestamp() then 'expired' else 'ready' end
    from campuslink_private.administrator_invitations i join auth.users u on u.id=i.user_id and lower(u.email)=i.email
    where i.id=p_id and i.user_id=auth.uid() and i.proof_digest=campuslink_private.invitation_digest(p_proof)
      and u.email_confirmed_at is not null
      and exists(select from auth.sessions s where s.user_id=u.id and s.id::text=auth.jwt()->>'session_id' and s.created_at>=i.issued_at
        and (s.not_after is null or s.not_after>statement_timestamp()))),'invalid');
$$;

create function public.campuslink_activate_administrator(p_id uuid,p_proof text,p_name text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
  account auth.users;
  ticket campuslink_private.administrator_invitations;
  identity campuslink_private.account_identities;
  verified_session auth.sessions;
begin
  select * into account from auth.users where id=actor for update;
  select * into identity from campuslink_private.account_identities where user_id=actor for update;
  select * into ticket from campuslink_private.administrator_invitations where id=p_id and user_id=actor for update;
  verified_session:=campuslink_private.current_totp_session(actor);
  if ticket.id is null or ticket.proof_digest is distinct from campuslink_private.invitation_digest(p_proof)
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

create function public.campuslink_admin_account_action(p_id uuid,p_action text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=campuslink_private.require_super_write();
  ticket campuslink_private.administrator_invitations;
  expected text;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
    raise exception using errcode='22023',message='Enter an administrative reason.';
  end if;
  -- State changes take the target Auth/classification locks in the same order
  -- as its existing administrator writes. The sole Super cannot target itself.
  select * into ticket from campuslink_private.administrator_invitations where id=p_id and authority='administrator';
  if not found then raise exception using errcode='42501',message='Administrator record unavailable.'; end if;
  if p_action='revoke' then
    update campuslink_private.administrator_invitations set revoked_at=clock_timestamp()
      where id=p_id and consumed_at is null and revoked_at is null;
  elsif p_action in ('suspend','reactivate') and ticket.consumed_at is not null then
    expected:=case when p_action='suspend' then 'active' else 'suspended' end;
    perform from auth.users where id=ticket.user_id for share;
    update campuslink_private.account_identities set state=case when p_action='suspend' then 'suspended' else 'active' end
      where user_id=ticket.user_id and state=expected and authority='administrator';
    if found then
      update campuslink_private.administrator_credentials set sessions_after=clock_timestamp() where user_id=ticket.user_id;
    end if;
  else
    raise exception using errcode='22023',message='This action is unavailable for the selected record.';
  end if;
  if not found then raise exception using errcode='PT409',message='The administrator record changed. Refresh and try again.'; end if;
  perform campuslink_private.audit_administrator(case p_action when 'revoke' then 'revoked' when 'suspend' then 'suspended' else 'reactivated' end,
    actor,'super_administrator',ticket.user_id,ticket.id,btrim(p_reason));
end;
$$;

create function public.campuslink_admin_accounts(p_search text default '',p_status text default null,p_offset integer default 0)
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
    cross join lateral (select case when i.revoked_at is not null then 'revoked'
      when i.consumed_at is not null and a.state in ('active','suspended') then a.state
      when i.expires_at<=statement_timestamp() then 'expired' else 'pending' end value) current_state
    where (p_status is null or current_state.value=p_status)
      and strpos(lower(concat_ws(' ',p.full_name,i.recipient_name,i.email)),lower(btrim(coalesce(p_search,''))))>0
    order by i.issued_at desc,i.id limit 21 offset p_offset;
end;
$$;

create function public.campuslink_admin_account_history(p_id uuid,p_before bigint default null)
returns table(id text,action text,actor_name text,actor_authority text,reason text,recorded_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if campuslink_private.administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='Verified Super Administrator access required.';
  end if;
  return query select h.id::text,h.action,h.actor_name,h.actor_authority,h.reason,h.recorded_at
    from campuslink_private.administrator_account_audit h
    join campuslink_private.administrator_invitations i on i.id=p_id and (i.id=h.invitation_id or i.user_id=h.target_id)
    where p_before is null or h.id<p_before order by h.id desc limit 21;
end;
$$;

revoke all on function campuslink_private.bind_invited_auth_user(),campuslink_private.protect_administrator_email(),
  campuslink_private.reject_administrator_audit_change(),campuslink_private.prepare_first_super_administrator(uuid,uuid,text,text),
  campuslink_private.reissue_super_setup(uuid,text),campuslink_private.invitation_digest(text)
from public,anon,authenticated,service_role;
revoke all on function public.campuslink_prepare_admin_invitation(uuid,text,text,text,text),
  public.campuslink_admin_delivery_target(uuid,integer),public.campuslink_record_admin_delivery(uuid,integer,boolean),
  public.campuslink_admin_setup_status(uuid,text),public.campuslink_activate_administrator(uuid,text,text),
  public.campuslink_admin_account_action(uuid,text,text),public.campuslink_admin_accounts(text,text,integer),
  public.campuslink_admin_account_history(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.campuslink_prepare_admin_invitation(uuid,text,text,text,text),
  public.campuslink_admin_delivery_target(uuid,integer),
  public.campuslink_admin_setup_status(uuid,text),public.campuslink_activate_administrator(uuid,text,text),
  public.campuslink_admin_account_action(uuid,text,text),public.campuslink_admin_accounts(text,text,integer),
  public.campuslink_admin_account_history(uuid,bigint) to authenticated;
grant execute on function public.campuslink_record_admin_delivery(uuid,integer,boolean) to service_role;

commit;
