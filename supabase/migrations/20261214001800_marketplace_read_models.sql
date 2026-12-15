begin;
set local lock_timeout='5s';

create function public.marketplace_admin_listing_state(p_listing uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Marketplace governance requires administrator access.';
  end if;
  return (select jsonb_build_object('seller',l.seller_id,'moderation',l.moderation_state,
    'decision',s.last_decision,'restricted_since',s.restricted_at,'expires_at',s.expires_at,
    'restricted',campuslink_private.marketplace_restricted(l.seller_id),
    'restriction_reason',s.reason,'meetup',l.meetup_location_name)
    from public.marketplace_listings l left join campuslink_private.marketplace_selling_state s on s.seller_id=l.seller_id where l.id=p_listing);
end;
$$;
create function public.marketplace_listing_availability(p_listings uuid[])
returns table(id uuid,trade_open boolean)
language sql stable security definer set search_path='' as $$
  select l.id,campuslink_private.marketplace_can_trade(l) from public.marketplace_listings l
  where l.id=any(p_listings) and cardinality(p_listings) between 1 and 25 and campuslink_private.marketplace_eligible()
    and (campuslink_private.marketplace_can_trade(l) or campuslink_private.marketplace_history_reader(l.id,l.seller_id))
$$;
revoke all on function public.marketplace_admin_listing_state(uuid),public.marketplace_listing_availability(uuid[])
 from public,anon,authenticated,service_role;
grant execute on function public.marketplace_admin_listing_state(uuid),public.marketplace_listing_availability(uuid[]) to authenticated;

create or replace function public.campuslink_message_history(p_scope text,p_club uuid,p_thread uuid,p_before bigint default null,
  p_after bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  t campuslink_private.message_threads;
  since timestamptz;
  first_unread bigint;
  entries jsonb;
begin
  select * into t from campuslink_private.message_threads where id=p_thread;
  since := campuslink_private.message_access(t,p_scope,p_club,false,statement_timestamp());
  if t.id is null or since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  if p_before is null and p_after is null then
    select min(m.id) into first_unread from campuslink_private.messages m
    where m.thread_id=t.id and m.created_at>=since and m.author<>auth.uid() and m.removed is null
      and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=m.id);
  end if;
  with page as (
    select m from campuslink_private.messages m
    where m.thread_id=t.id and m.created_at>=since and (p_before is null or m.id<p_before)
      and (coalesce(p_after,first_unread) is null or m.id>=coalesce(p_after+1,first_unread))
    order by case when coalesce(p_after,first_unread) is not null then m.id end asc,m.id desc limit 41
  ) select coalesce(jsonb_agg(campuslink_private.message_json(m,since) order by (m).id),'[]') into entries from page;
  return jsonb_build_object('thread',campuslink_private.thread_header(t,p_scope,since),'messages',entries,
    'first_unread',first_unread::text,
    'invitee',case when p_scope='club' and t.kind='membership' and t.recipient=auth.uid()
      and campuslink_private.club_message_start(t.subject,t.initiator,statement_timestamp()) is null
      then t.initiator end,
    'earlier',exists(select from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since and m.id<(entries->0->>'id')::bigint),
    'later',exists(select from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since and m.id>(entries->-1->>'id')::bigint),
    'meetup',case when t.kind='marketplace' then
      (select jsonb_build_object('location',meetup_location_name,'instructions',meetup_instructions) from public.marketplace_listings where id=t.subject)
    end,
    'can_write',campuslink_private.message_access(t,p_scope,p_club,true,statement_timestamp()) is not null,
    'can_moderate',t.kind='group' and exists(select from public.clubs c where c.id=t.subject and c.leader_id=auth.uid()));
end;
$$;


do $optional$
begin
  if to_regprocedure('campuslink_private.marketplace_peer_avatar_visible(uuid)') is not null then
    execute $definition$
create or replace function campuslink_private.marketplace_peer_avatar_visible(p_seller uuid)
returns boolean language sql stable set search_path='' as $$
  select coalesce(p_seller<>auth.uid(),false)
    and (select campuslink_private.marketplace_eligible())
    and campuslink_private.is_verified_student(p_seller)
    and exists(select from campuslink_private.identity_photo_preferences p
      where p.student_id=p_seller and p.allow_feature_display)
    and exists(select from public.marketplace_listings l where l.seller_id=p_seller and campuslink_private.marketplace_can_trade(l));
$$;
$definition$;
  end if;
end;
$optional$;
do $optional$
begin
  if to_regprocedure('public.get_marketplace_listing_avatar(uuid)') is not null then
    execute $definition$
create or replace function public.get_marketplace_listing_avatar(p_listing_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select a.canonical_path
  from public.marketplace_listings l
  join campuslink_private.identity_photo_slots s on s.kind='student_avatar' and s.subject_id=l.seller_id
  join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id
  where l.id=p_listing_id and campuslink_private.marketplace_can_trade(l) and a.state='validated' and a.bucket='student-avatars'
    and campuslink_private.marketplace_peer_avatar_visible(l.seller_id);
$$;
$definition$;
  end if;
end;
$optional$;

create function campuslink_private.record_marketplace_governed_lifecycle()
returns trigger language plpgsql security definer set search_path='' as $$
declare action_name text;
begin
  if new.owner_archived_at is distinct from old.owner_archived_at or new.sale_epoch is distinct from old.sale_epoch then
    action_name:=case when new.owner_archived_at is not null then 'owner_archived' else 'availability_restored' end;
  elsif row(new.meetup_location_id,new.meetup_location_name,new.meetup_location_version,new.meetup_instructions)
      is distinct from row(old.meetup_location_id,old.meetup_location_name,old.meetup_location_version,old.meetup_instructions) then
    action_name:='meetup_changed';
  else return new; end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,
    administrative_event,before_values,after_values)
  values('marketplace',action_name,'marketplace_listing',new.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    case when auth.uid() is null then 'system' else 'non_administrative' end,false,
    jsonb_build_object('owner_archived_at',old.owner_archived_at,'location',old.meetup_location_name,'location_version',old.meetup_location_version),
    jsonb_build_object('owner_archived_at',new.owner_archived_at,'location',new.meetup_location_name,'location_version',new.meetup_location_version));
  return new;
end;
$$;
create trigger record_marketplace_governed_lifecycle after update of owner_archived_at,sale_epoch,meetup_location_id,meetup_other,meetup_instructions
  on public.marketplace_listings for each row execute function campuslink_private.record_marketplace_governed_lifecycle();
revoke all on function campuslink_private.record_marketplace_governed_lifecycle() from public,anon,authenticated,service_role;
commit;
