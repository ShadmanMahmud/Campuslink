begin;
set local lock_timeout='5s';

-- NULL keeps existing paid and free invitations on their current contract.
create table campuslink_private.club_payment_proof_rollout (
  singleton boolean primary key default true check (singleton),
  required_from timestamptz,
  required_until timestamptz,
  check (required_until is null or (required_from is not null and required_until>required_from))
);
insert into campuslink_private.club_payment_proof_rollout default values;

create table campuslink_private.club_payment_proofs (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.club_membership_invitations(id),
  mime text not null check (mime in ('image/jpeg','image/png')),
  object_path text generated always as (id::text || case mime when 'image/jpeg' then '.jpg' else '.png' end) stored unique,
  state text not null default 'reserved' check (state in ('reserved','submitted','accepted','rejected')),
  created_at timestamptz not null default clock_timestamp(),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewer_id uuid references auth.users(id) on delete set null,
  rejection_reason text check (length(rejection_reason) between 1 and 250),
  deleted_at timestamptz
);
create index club_payment_proofs_invitation on campuslink_private.club_payment_proofs(invitation_id,created_at desc,id);
create unique index club_payment_proofs_current on campuslink_private.club_payment_proofs(invitation_id)
  where state in ('reserved','submitted','accepted') and deleted_at is null;
alter table campuslink_private.club_payment_proof_rollout enable row level security;
alter table campuslink_private.club_payment_proofs enable row level security;
revoke all on campuslink_private.club_payment_proof_rollout,campuslink_private.club_payment_proofs
  from public,anon,authenticated,service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('club-membership-proofs','club-membership-proofs',false,2097152,array['image/jpeg','image/png']);

create function campuslink_private.club_payment_proof_required(i public.club_membership_invitations)
returns boolean language sql stable set search_path='' as $$
  select i.fee_myr>0 and exists(select from campuslink_private.club_payment_proof_rollout r
    where r.required_from is not null and i.issued_at>=r.required_from
      and (r.required_until is null or i.issued_at<r.required_until))
$$;

create function campuslink_private.lock_club_payment_invitation(p_invitation uuid,p_review boolean)
returns public.club_membership_invitations language plpgsql set search_path='' as $$
declare i public.club_membership_invitations;
begin
  select * into i from public.club_membership_invitations where id=p_invitation;
  if i.id is null or not campuslink_private.is_verified_student()
    or (not p_review and i.recipient_id<>auth.uid())
    or (p_review and not exists(select from public.clubs where id=i.club_id and leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Payment proof unavailable.';
  end if;
  perform campuslink_private.lock_club_for_membership(i.club_id,p_review,true);
  select * into i from public.club_membership_invitations where id=p_invitation for update;
  if i.status<>'pending' or i.expires_at<=clock_timestamp()
    or not campuslink_private.club_payment_proof_required(i) then
    raise exception using errcode='PT422',message='This invitation no longer accepts payment proof.';
  end if;
  return i;
end $$;

create function public.get_my_club_payment_proof(p_invitation uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('required',campuslink_private.club_payment_proof_required(i),
    'state',case when p.state<>'reserved' then p.state end,'reason',p.rejection_reason)
  from public.club_membership_invitations i
  left join lateral (select state,rejection_reason from campuslink_private.club_payment_proofs
    where invitation_id=i.id order by created_at desc,id desc limit 1) p on true
  where i.id=p_invitation and i.recipient_id=auth.uid() and campuslink_private.is_verified_student()
$$;

create function public.reserve_club_payment_proof(p_invitation uuid,p_mime text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p campuslink_private.club_payment_proofs;
begin
  perform campuslink_private.lock_club_payment_invitation(p_invitation,false);
  if p_mime is null or p_mime not in ('image/jpeg','image/png') then
    raise exception using errcode='22023',message='Choose a JPEG or PNG receipt.';
  end if;
  select * into p from campuslink_private.club_payment_proofs
    where invitation_id=p_invitation and state in ('reserved','submitted','accepted') and deleted_at is null;
  if p.state in ('submitted','accepted') then
    raise exception using errcode='PT409',message='This invitation already has a payment proof.';
  end if;
  if p.state='reserved' and p.created_at>clock_timestamp()-interval '15 minutes' then
    if p.mime=p_mime then return jsonb_build_object('id',p.id,'path',p.object_path); end if;
    raise exception using errcode='PT409',message='Use the same file type or wait for the previous reservation to expire.';
  end if;
  if (select count(*) from campuslink_private.club_payment_proofs where invitation_id=p_invitation)>=6 then
    raise exception using errcode='PT422',message='Contact the Club Leader for a fresh invitation.';
  end if;
  if p.id is not null then
    update campuslink_private.club_payment_proofs set state='rejected',reviewed_at=clock_timestamp()
      where id=p.id;
  end if;
  insert into campuslink_private.club_payment_proofs(invitation_id,mime) values(p_invitation,p_mime) returning * into p;
  return jsonb_build_object('id',p.id,'path',p.object_path);
end $$;

create function public.submit_club_payment_proof(p_invitation uuid,p_proof uuid)
returns void language plpgsql security definer set search_path='' as $$
declare p campuslink_private.club_payment_proofs;
begin
  perform campuslink_private.lock_club_payment_invitation(p_invitation,false);
  select * into p from campuslink_private.club_payment_proofs where id=p_proof and invitation_id=p_invitation;
  if p.state='submitted' then return; end if;
  if p.state is distinct from 'reserved' or p.created_at<=clock_timestamp()-interval '15 minutes'
    or not exists (select from storage.objects o where o.bucket_id='club-membership-proofs' and o.name=p.object_path
      and o.owner_id=auth.uid()::text and o.metadata->>'mimetype'=p.mime
      and case when o.metadata->>'size' ~ '^[0-9]{1,7}$' then (o.metadata->>'size')::integer between 1 and 2097152 else false end) then
    raise exception using errcode='PT422',message='No complete receipt was found for this upload.';
  end if;
  update campuslink_private.club_payment_proofs set state='submitted',submitted_at=clock_timestamp() where id=p.id;
end $$;

create function public.get_club_payment_proof_queue(p_club uuid,p_offset integer default 0)
returns table(proof_id uuid,invitation_id uuid,recipient_name text,purpose text,fee_myr numeric,path text,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
  select p.id,i.id,pr.full_name,i.purpose,i.fee_myr,p.object_path,p.submitted_at
  from campuslink_private.club_payment_proofs p
  join public.club_membership_invitations i on i.id=p.invitation_id
  join public.clubs c on c.id=i.club_id
  left join public.profiles pr on pr.id=i.recipient_id
  where c.id=p_club and c.leader_id=auth.uid() and c.status='active' and campuslink_private.is_verified_student()
    and i.status='pending' and i.expires_at>statement_timestamp() and p.state='submitted' and p.deleted_at is null
  order by p.submitted_at,p.id limit 21 offset greatest(0,coalesce(p_offset,0))
$$;

create function public.review_club_payment_proof(p_invitation uuid,p_proof uuid,p_accept boolean,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform campuslink_private.lock_club_payment_invitation(p_invitation,true);
  if p_accept is null or (not p_accept and length(coalesce(btrim(p_reason),'')) not between 1 and 250) then
    raise exception using errcode='22023',message='Provide a reason for rejection.';
  end if;
  update campuslink_private.club_payment_proofs
    set state=case when p_accept then 'accepted' else 'rejected' end,
      reviewer_id=auth.uid(),reviewed_at=clock_timestamp(),rejection_reason=case when not p_accept then btrim(p_reason) end
  where id=p_proof and invitation_id=p_invitation and state='submitted' and deleted_at is null;
  if not found then raise exception using errcode='PT409',message='The receipt is no longer awaiting review.'; end if;
end $$;

create function campuslink_private.enforce_club_payment_proof()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='accepted' and old.status<>'accepted' and campuslink_private.club_payment_proof_required(old)
    and not exists(select from campuslink_private.club_payment_proofs p where p.invitation_id=old.id and p.state='accepted') then
    raise exception using errcode='PT422',message='The Club Leader must verify payment proof before acceptance.';
  end if;
  return new;
end $$;
create trigger enforce_club_payment_proof before update of status on public.club_membership_invitations
  for each row execute function campuslink_private.enforce_club_payment_proof();

create function campuslink_private.club_payment_object_access(p_path text,p_upload boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.is_verified_student() and exists(
    select from campuslink_private.club_payment_proofs p join public.club_membership_invitations i on i.id=p.invitation_id
      join public.clubs c on c.id=i.club_id
    where p.object_path=p_path and p.deleted_at is null and i.status='pending' and i.expires_at>statement_timestamp()
      and c.status='active' and (case when p_upload then
        storage.allow_only_operation('object.upload') and i.recipient_id=auth.uid() and p.state='reserved'
          and p.created_at>statement_timestamp()-interval '15 minutes' and campuslink_private.club_payment_proof_required(i)
      else storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info'])
        and (i.recipient_id=auth.uid() or c.leader_id=auth.uid()) and p.state in ('submitted','accepted') end)
  )
$$;
create policy club_payment_proof_read on storage.objects for select to authenticated using(
  bucket_id='club-membership-proofs' and campuslink_private.club_payment_object_access(name,false));
create policy club_payment_proof_read_guard on storage.objects as restrictive for select to authenticated using(
  bucket_id<>'club-membership-proofs' or campuslink_private.club_payment_object_access(name,false));
create policy club_payment_proof_upload on storage.objects for insert to authenticated with check(
  bucket_id='club-membership-proofs' and owner_id=auth.uid()::text and campuslink_private.club_payment_object_access(name,true));
create policy club_payment_proof_upload_guard on storage.objects as restrictive for insert to authenticated with check(
  bucket_id<>'club-membership-proofs' or (owner_id=auth.uid()::text and campuslink_private.club_payment_object_access(name,true)));
create policy club_payment_proof_no_update on storage.objects as restrictive for update to authenticated
  using(bucket_id<>'club-membership-proofs') with check(bucket_id<>'club-membership-proofs');
create policy club_payment_proof_no_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'club-membership-proofs');
create policy club_payment_proof_no_anon on storage.objects as restrictive for all to anon
  using(bucket_id<>'club-membership-proofs') with check(bucket_id<>'club-membership-proofs');
create policy club_payment_bucket_no_client_mutation on storage.buckets as restrictive for update to anon,authenticated
  using(id<>'club-membership-proofs') with check(id<>'club-membership-proofs');
create policy club_payment_bucket_no_client_delete on storage.buckets as restrictive for delete to anon,authenticated
  using(id<>'club-membership-proofs');

-- The maintenance operator deletes eligible paths through Storage, then records completion.
-- Once eligible, a proof is irrevocably inaccessible and can never re-enter review.
create function public.get_expired_club_payment_proof_objects(p_limit integer default 50)
returns table(proof_id uuid,path text) language sql stable security definer set search_path='' as $$
  select p.id,p.object_path from campuslink_private.club_payment_proofs p
  join public.club_membership_invitations i on i.id=p.invitation_id
  where p.deleted_at is null and
    (i.status<>'pending' or i.expires_at<statement_timestamp()-interval '1 minute'
      or (p.state='reserved' and p.created_at<statement_timestamp()-interval '30 minutes')
      or (p.state='rejected' and p.reviewed_at<statement_timestamp()-interval '15 minutes'))
  order by p.created_at,p.id limit least(100,greatest(1,coalesce(p_limit,50)))
$$;
create function public.confirm_club_payment_proof_object_deleted(p_proof uuid)
returns boolean language sql security definer set search_path='' as $$
  with updated as (
    update campuslink_private.club_payment_proofs p set deleted_at=clock_timestamp()
    from public.club_membership_invitations i where i.id=p.invitation_id and p.id=p_proof
      and (i.status<>'pending' or i.expires_at<statement_timestamp()-interval '1 minute'
        or (p.state='reserved' and p.created_at<statement_timestamp()-interval '30 minutes')
        or (p.state='rejected' and p.reviewed_at<statement_timestamp()-interval '15 minutes'))
      and not exists(select from storage.objects o where o.bucket_id='club-membership-proofs' and o.name=p.object_path)
    returning p.id
  ) select exists(select from updated)
$$;

revoke all on function campuslink_private.club_payment_proof_required(public.club_membership_invitations),
  campuslink_private.lock_club_payment_invitation(uuid,boolean),campuslink_private.enforce_club_payment_proof(),
  campuslink_private.club_payment_object_access(text,boolean),public.get_my_club_payment_proof(uuid),
  public.reserve_club_payment_proof(uuid,text),public.submit_club_payment_proof(uuid,uuid),
  public.get_club_payment_proof_queue(uuid,integer),public.review_club_payment_proof(uuid,uuid,boolean,text),
  public.get_expired_club_payment_proof_objects(integer),public.confirm_club_payment_proof_object_deleted(uuid)
  from public,anon,authenticated,service_role;
grant execute on function campuslink_private.club_payment_object_access(text,boolean),public.get_my_club_payment_proof(uuid),
  public.reserve_club_payment_proof(uuid,text),public.submit_club_payment_proof(uuid,uuid),
  public.get_club_payment_proof_queue(uuid,integer),public.review_club_payment_proof(uuid,uuid,boolean,text) to authenticated;
grant execute on function public.get_expired_club_payment_proof_objects(integer),
  public.confirm_club_payment_proof_object_deleted(uuid) to service_role;
commit;
