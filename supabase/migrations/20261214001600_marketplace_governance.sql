begin;
set local lock_timeout='5s';

alter table public.marketplace_listings
  add column owner_archived_at timestamptz,
  add column moderation_state text not null default 'clear' check (moderation_state in ('clear','archived','blocked')),
  add column sale_epoch uuid;

create table campuslink_private.marketplace_selling_state (
  seller_id uuid primary key,
  epoch uuid not null,
  restricted_at timestamptz,
  expires_at timestamptz,
  reason text,
  last_decision uuid not null references campuslink_private.administrative_decisions(id),
  check (expires_at is null or (restricted_at is not null and expires_at>restricted_at))
);
alter table campuslink_private.marketplace_selling_state enable row level security;
revoke all on campuslink_private.marketplace_selling_state from public,anon,authenticated,service_role;

create table campuslink_private.marketplace_listing_evidence (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings(id),
  seller_id uuid not null,
  actor_id uuid,
  recorded_at timestamptz not null default clock_timestamp(),
  details jsonb not null,
  image_paths text[] not null
);
create index marketplace_evidence_listing on campuslink_private.marketplace_listing_evidence(listing_id,recorded_at,id);
create index marketplace_evidence_paths on campuslink_private.marketplace_listing_evidence using gin(image_paths);
alter table campuslink_private.marketplace_listing_evidence enable row level security;
revoke all on campuslink_private.marketplace_listing_evidence from public,anon,authenticated,service_role;
create trigger marketplace_evidence_immutable before update or delete on campuslink_private.marketplace_listing_evidence
  for each row execute function campuslink_private.club_event_immutable_record();

create function campuslink_private.marketplace_restricted(p_seller uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from campuslink_private.marketplace_selling_state s where s.seller_id=p_seller
    and s.restricted_at is not null and (s.expires_at is null or s.expires_at>statement_timestamp()))
$$;
create function campuslink_private.marketplace_can_trade(l public.marketplace_listings)
returns boolean language sql stable security definer set search_path='' as $$
  select l.owner_archived_at is null and l.moderation_state='clear' and l.status in ('Available','Reserved')
    and not campuslink_private.marketplace_restricted(l.seller_id)
    and l.sale_epoch is not distinct from (select epoch from campuslink_private.marketplace_selling_state s where s.seller_id=l.seller_id)
$$;
create function campuslink_private.marketplace_history_reader(p_listing uuid,p_seller uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid()=p_seller or exists(select from campuslink_private.message_threads t where t.kind='marketplace'
     and t.subject=p_listing and t.recipient=p_seller and t.initiator=auth.uid())
$$;
revoke all on function campuslink_private.marketplace_restricted(uuid),
 campuslink_private.marketplace_can_trade(public.marketplace_listings),
 campuslink_private.marketplace_history_reader(uuid,uuid) from public,anon,authenticated,service_role;
create function campuslink_private.marketplace_listing_visible(candidate public.marketplace_listings)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.marketplace_eligible() and (candidate.seller_id=auth.uid()
    or exists(select from public.marketplace_listings l where l.id=candidate.id
      and (campuslink_private.marketplace_can_trade(l) or campuslink_private.marketplace_history_reader(l.id,l.seller_id))))
$$;
revoke all on function campuslink_private.marketplace_listing_visible(public.marketplace_listings) from public,anon,authenticated,service_role;
grant execute on function campuslink_private.marketplace_listing_visible(public.marketplace_listings) to authenticated;

-- Take the listing row before the shared seller lock. Restriction writers take
-- only the exclusive seller lock and never rewrite inventory or conversations.
create function campuslink_private.marketplace_seller_lock(p_seller uuid)
returns void language sql set search_path='' as $$
  select pg_advisory_xact_lock_shared(hashtextextended(p_seller::text,519218))
$$;
revoke all on function campuslink_private.marketplace_seller_lock(uuid) from public,anon,authenticated,service_role;

create policy marketplace_governed_read on public.marketplace_listings as restrictive for select to authenticated
  using(campuslink_private.marketplace_listing_visible(marketplace_listings));
create policy marketplace_governed_reader on public.marketplace_listings for select to authenticated
  using (campuslink_private.marketplace_listing_visible(marketplace_listings));
create policy marketplace_governed_owner_edit on public.marketplace_listings for update to authenticated
  using (seller_id=(select auth.uid())) with check (seller_id=(select auth.uid()));
create policy marketplace_governed_owner_create on public.marketplace_listings for insert to authenticated
  with check (seller_id=(select auth.uid()));
revoke delete on public.marketplace_listings from authenticated;
revoke update(status) on public.marketplace_listings from authenticated;

create function campuslink_private.guard_marketplace_state()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception using errcode='42501',message='Archive the listing. Its history must be retained.'; end if;
  perform campuslink_private.marketplace_seller_lock(new.seller_id);
  if new.status is null or new.status not in ('Available','Reserved','Sold') then
    raise exception using errcode='22023',message='Unknown Marketplace sale state.';
  end if;
  if tg_op='INSERT' then
    if new.status<>'Available' or campuslink_private.marketplace_restricted(new.seller_id) then
      raise exception using errcode='42501',message='This seller cannot publish a listing.';
    end if;
    select epoch into new.sale_epoch from campuslink_private.marketplace_selling_state where seller_id=new.seller_id;
  elsif old.status='Sold' and new.status is distinct from old.status then
    raise exception using errcode='PT422',message='Sold listings cannot return to sale.';
  elsif new.status is distinct from old.status and not campuslink_private.marketplace_can_trade(old) then
    raise exception using errcode='PT422',message='This listing is unavailable for a sale status change.';
  end if;
  return new;
end;
$$;
create trigger guard_marketplace_state before insert or update or delete on public.marketplace_listings
 for each row execute function campuslink_private.guard_marketplace_state();
revoke all on function campuslink_private.guard_marketplace_state() from public,anon,authenticated,service_role;

-- Separate administrator identities may perform the moderation-only update
-- through its RPC. Student writes still require the existing profile locks.
create or replace function campuslink_private.check_marketplace_writer()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if current_setting('role',true)='authenticated' then
    if tg_op='UPDATE' and new.moderation_state is distinct from old.moderation_state
      and (to_jsonb(new)-'moderation_state')=(to_jsonb(old)-'moderation_state')
      and campuslink_private.lock_administrator_authority(actor) is not null then
      return new;
    end if;
    perform from auth.users where id=actor for share;
    perform from public.profiles where id=actor for share;
    if not campuslink_private.marketplace_eligible() then
      raise exception using errcode='42501',message='Marketplace eligibility is required.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

create function campuslink_private.capture_marketplace_evidence()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into campuslink_private.marketplace_listing_evidence(listing_id,seller_id,actor_id,details,image_paths)
  values(new.id,new.seller_id,auth.uid(),jsonb_build_object('title',new.title,'description',new.description,
    'price',new.price,'is_negotiable',new.is_negotiable,'category',new.category,'condition',new.item_condition,'status',new.status,
    'owner_archived_at',new.owner_archived_at,'moderation_state',new.moderation_state,'sale_epoch',new.sale_epoch),coalesce(new.image_paths,'{}'));
  return new;
end;
$$;
insert into campuslink_private.marketplace_listing_evidence(listing_id,seller_id,details,image_paths)
select id,seller_id,jsonb_build_object('title',title,'description',description,'price',price,'is_negotiable',is_negotiable,
  'category',category,'condition',item_condition,'status',status,'legacy_snapshot',true),coalesce(image_paths,'{}')
from public.marketplace_listings;
create trigger capture_marketplace_evidence after insert or update on public.marketplace_listings
  for each row execute function campuslink_private.capture_marketplace_evidence();
revoke all on function campuslink_private.capture_marketplace_evidence() from public,anon,authenticated,service_role;

create function campuslink_private.guard_marketplace_evidence_paths()
returns trigger language plpgsql security definer set search_path='' as $$
declare path text; retained text[]:='{}';
begin
  if tg_op='UPDATE' then retained:=old.image_paths; end if;
  for path in select distinct p from unnest(new.image_paths) p where not (p=any(coalesce(retained,'{}'))) order by p loop
    perform pg_advisory_xact_lock(hashtextextended(path,519219));
    if exists(select from campuslink_private.marketplace_listing_evidence e
        where e.listing_id<>new.id and e.image_paths @> array[path]) then
      raise exception using errcode='PT422',message='A retained Marketplace photograph belongs to another listing.';
    end if;
  end loop;
  return new;
end;
$$;
create trigger guard_marketplace_evidence_paths before insert or update of image_paths on public.marketplace_listings
  for each row execute function campuslink_private.guard_marketplace_evidence_paths();
revoke all on function campuslink_private.guard_marketplace_evidence_paths() from public,anon,authenticated,service_role;

create function public.marketplace_listing_action(p_id uuid,p_action text,p_expected_status text,p_confirm_sold boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; next_epoch uuid;
begin
  select * into l from public.marketplace_listings where id=p_id and seller_id=auth.uid() for update;
  if l.id is null or not campuslink_private.marketplace_eligible() then raise exception using errcode='42501',message='Listing unavailable.'; end if;
  perform campuslink_private.marketplace_seller_lock(l.seller_id);
  if p_expected_status is distinct from l.status then raise exception using errcode='PT409',message='Listing changed. Refresh before continuing.'; end if;
  if p_action='archive' then
    update public.marketplace_listings set owner_archived_at=coalesce(owner_archived_at,clock_timestamp()) where id=l.id;
  elsif p_action='restore' then
    if l.status='Sold' or l.moderation_state<>'clear' or campuslink_private.marketplace_restricted(l.seller_id) then
      raise exception using errcode='42501',message='This listing cannot be restored.';
    end if;
    select epoch into next_epoch from campuslink_private.marketplace_selling_state where seller_id=l.seller_id;
    update public.marketplace_listings set owner_archived_at=null,sale_epoch=next_epoch where id=l.id;
  elsif p_action in ('Available','Reserved','Sold') then
    if p_action='Sold' and p_confirm_sold is distinct from true then raise exception using errcode='22023',message='Confirm the irreversible Sold declaration.'; end if;
    update public.marketplace_listings set status=p_action where id=l.id;
  else raise exception using errcode='22023',message='Invalid listing action.';
  end if;
  return l.id;
end;
$$;
revoke all on function public.marketplace_listing_action(uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_listing_action(uuid,text,text,boolean) to authenticated;

create function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,p_reason text,p_expected uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; prior campuslink_private.marketplace_selling_state; original campuslink_private.administrative_decisions; decision uuid; moment timestamptz;
begin
  if p_seller is null or p_restrict is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='A seller, decision and reason are required.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.is_verified_student(p_seller) then raise exception using errcode='42501',message='Seller decision unavailable.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_seller::text,519218));
  moment:=clock_timestamp();
  if p_expires is not null and (not p_restrict or not isfinite(p_expires) or p_expires<=moment) then
    raise exception using errcode='22023',message='Select an expiration in the future.';
  end if;
  select * into prior from campuslink_private.marketplace_selling_state where seller_id=p_seller;
  if prior.last_decision is distinct from p_expected or (not p_restrict and prior.restricted_at is null) then
    raise exception using errcode='PT409',message='Seller restriction changed. Refresh before continuing.';
  end if;
  select * into original from campuslink_private.administrative_decisions where id=prior.last_decision;
  if original.protected and authority<>'super_administrator' then raise exception using errcode='42501',message='This selling decision is protected.'; end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,reverses_id,before_values,after_values)
  values('marketplace',case when p_restrict then 'selling_restricted' else 'selling_restored' end,'marketplace_seller',p_seller,
    auth.uid(),campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),authority='super_administrator',
    case when p_restrict=(prior.restricted_at is null) then original.id end,
    jsonb_build_object('restricted_at',prior.restricted_at,'expires_at',prior.expires_at),
    jsonb_build_object('restricted_at',case when p_restrict then moment end,'expires_at',p_expires)) returning id into decision;
  insert into campuslink_private.marketplace_selling_state(seller_id,epoch,restricted_at,expires_at,reason,last_decision)
  values(p_seller,case when p_restrict then gen_random_uuid() else prior.epoch end,case when p_restrict then moment end,p_expires,btrim(p_reason),decision)
  on conflict(seller_id) do update set epoch=excluded.epoch,restricted_at=excluded.restricted_at,
    expires_at=excluded.expires_at,reason=excluded.reason,last_decision=excluded.last_decision;
  return decision;
end;
$$;
revoke all on function public.marketplace_selling_decision(uuid,boolean,timestamptz,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_selling_decision(uuid,boolean,timestamptz,text,uuid) to authenticated;

create or replace function public.open_campuslink_message(p_kind text,p_subject uuid,p_contact uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  other_actor uuid;
  first_actor uuid := actor;
  label text;
  result uuid;
  moment timestamptz;
begin
  if p_kind is null or (case when p_kind='university' then campuslink_private.lock_administrator_authority(actor) is null
    else not coalesce(campuslink_private.student_profile_complete(actor),false) end) then
    raise exception using errcode='42501',message='Messaging access denied.';
  end if;
  if p_kind='marketplace' and p_contact is null then
    select l.seller_id,l.title into other_actor,label from public.marketplace_listings l
    where l.id=p_subject and l.status='Available' for share;
    if other_actor is not null then
      perform campuslink_private.marketplace_seller_lock(other_actor);
      if not exists(select from public.marketplace_listings l where l.id=p_subject and campuslink_private.marketplace_can_trade(l)) then
        raise exception using errcode='42501',message='This listing is unavailable for new conversations.';
      end if;
    end if;
  elsif p_kind='university' and campuslink_private.is_platform_administrator() and p_subject=p_contact then
    other_actor := p_contact;
  elsif p_kind in ('club','membership','group') then
    perform from public.clubs c where c.id=p_subject and c.status='active' for update;
    if not found then raise exception using errcode='42501',message='Messaging access denied.'; end if;
    moment := clock_timestamp();
    if p_kind='group' and campuslink_private.club_message_start(p_subject,actor,moment) is not null then
      return p_subject;
    elsif p_kind='membership' and campuslink_private.can_contact_club(p_kind,p_subject,actor,p_contact,moment) then
      other_actor := p_contact;
    elsif p_kind='club' and campuslink_private.can_contact_club(p_kind,p_subject,actor,p_contact,moment) then
      first_actor := least(actor,p_contact);
      other_actor := greatest(actor,p_contact);
    end if;
  end if;
  if other_actor is null or actor=p_contact or first_actor=other_actor
    or not coalesce(campuslink_private.student_profile_complete(other_actor),false)
    or (p_kind<>'university' and not coalesce(campuslink_private.student_profile_complete(first_actor),false)) then
    raise exception using errcode='42501',message='Messaging access denied.';
  end if;
  insert into campuslink_private.message_threads(kind,subject,initiator,recipient,snapshot)
  values(p_kind,p_subject,first_actor,other_actor,label)
  on conflict (kind,subject,initiator,recipient) do nothing returning id into result;
  return coalesce(result,(select id from campuslink_private.message_threads
    where kind=p_kind and subject=p_subject and initiator=first_actor and recipient=other_actor));
end;
$$;

create or replace function campuslink_private.message_access(
  t campuslink_private.message_threads, scope text, club_id uuid, writing boolean, at_time timestamptz
) returns timestamptz language plpgsql stable set search_path='' as $$
declare
  actor uuid := auth.uid();
begin
  if scope='administrator' then
    if t.kind <> 'university' or t.initiator <> actor or not campuslink_private.is_platform_administrator() then return null; end if;
  elsif not coalesce(campuslink_private.student_profile_complete(actor),false) then return null;
  elsif scope='club' then
    if t.kind not in ('group','club','membership') or t.subject is distinct from club_id
       or not campuslink_private.has_club_management_permission(t.subject,actor,
          case when t.kind='membership' then 'manage_invitations' else 'post_club' end,at_time) then return null; end if;
  elsif scope is distinct from 'student' then return null;
  elsif t.kind='university' and t.recipient<>actor then return null;
  end if;

  if t.kind='group' then return campuslink_private.club_message_start(t.subject,actor,at_time); end if;
  if actor not in (t.initiator,t.recipient) then return null; end if;
  if writing then
    if not campuslink_private.student_profile_complete(t.recipient) or
      (case when t.kind='university' then campuslink_private.administrator_authority(t.initiator) is null
        else not campuslink_private.student_profile_complete(t.initiator) end) then return null; end if;
    if t.kind='marketplace' and not exists(select from public.marketplace_listings l
          where l.id=t.subject and l.seller_id=t.recipient and campuslink_private.marketplace_can_trade(l)) then return null; end if;
    if t.kind='membership' and (exists(select from public.club_rejoin_restrictions r where r.club_id=t.subject and r.student_id=t.initiator) or not exists(select from public.club_membership_settings s
          where s.club_id=t.subject and s.mode='restricted') or not campuslink_private.has_club_management_permission(
          t.subject,t.recipient,'manage_invitations',at_time)) then return null; end if;
    if t.kind='club' and (campuslink_private.club_message_start(t.subject,t.initiator,at_time) is null
       or campuslink_private.club_message_start(t.subject,t.recipient,at_time) is null
       or not (campuslink_private.has_club_management_permission(t.subject,t.initiator,'post_club',at_time)
            or campuslink_private.has_club_management_permission(t.subject,t.recipient,'post_club',at_time))) then return null; end if;
  end if;
  return '-infinity'::timestamptz;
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
    perform campuslink_private.marketplace_seller_lock(t.recipient);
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
    if content in ('Unsafe Meetup Arrangement','Suspicious Payment Request') and t.kind<>'marketplace' then
      raise exception using errcode='22023',message='Choose a report reason for this conversation.';
    end if;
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
create or replace function campuslink_private.marketplace_image_read(p_path text,p_owner text,p_created timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select (campuslink_private.marketplace_eligible() and exists(select from public.marketplace_listings l
      where l.image_paths @> array[p_path] and campuslink_private.marketplace_can_trade(l)
      and campuslink_private.marketplace_image_path(p_path,l.seller_id)))
    or exists(select from campuslink_private.marketplace_listing_evidence e
      where e.image_paths @> array[p_path] and campuslink_private.marketplace_image_path(p_path,e.seller_id)
        and (campuslink_private.is_platform_administrator() or (campuslink_private.marketplace_eligible()
          and campuslink_private.marketplace_history_reader(e.listing_id,e.seller_id))))
    or (campuslink_private.marketplace_eligible() and p_owner=auth.uid()::text
      and campuslink_private.marketplace_image_path(p_path,auth.uid())
      and p_created >= (select installed_at from campuslink_private.marketplace_image_policy_epoch)
      and not exists(select from campuslink_private.marketplace_image_publications p where p.path=p_path))
$$;
create or replace function public.get_marketplace_sellers_for_listings(p_listings uuid[])
returns table(id uuid, full_name text, university text)
language sql stable security definer set search_path='' as $$
  select distinct p.id,p.full_name,p.university
  from public.marketplace_listings l join public.profiles p on p.id=l.seller_id
  where campuslink_private.marketplace_eligible() and cardinality(p_listings) between 1 and 24 and l.id=any(p_listings)
    and (campuslink_private.marketplace_can_trade(l) or campuslink_private.marketplace_history_reader(l.id,l.seller_id))
$$;
create function public.marketplace_selling_notice()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('restricted',campuslink_private.marketplace_restricted(auth.uid()),
    'expires_at',s.expires_at,'reason',case when campuslink_private.marketplace_restricted(auth.uid())
      then 'You can still browse, buy and read your conversation history.' end)
  from campuslink_private.marketplace_selling_state s where seller_id=auth.uid()
$$;
revoke all on function public.marketplace_selling_notice() from public,anon,authenticated,service_role;
grant execute on function public.marketplace_selling_notice() to authenticated;
commit;
