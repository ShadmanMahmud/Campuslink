begin;
set local lock_timeout = '5s';
lock table public.marketplace_listings in share row exclusive mode;

do $$
begin
  if not exists(select from storage.buckets where id='marketplace-images' and public is false
    and file_size_limit=5242880 and cardinality(allowed_mime_types)=3
    and allowed_mime_types @> array['image/jpeg','image/png','image/webp']) then
    raise exception 'Unexpected Marketplace bucket configuration.';
  end if;
end $$;

-- A publication is retained after the last reference disappears so the path is
-- never mistaken for a pending upload. Never mutate managed Storage metadata.
create table campuslink_private.marketplace_image_publications(path text primary key);
alter table campuslink_private.marketplace_image_publications enable row level security;
revoke all on campuslink_private.marketplace_image_publications from public, anon, authenticated, service_role;

create function campuslink_private.marketplace_image_path(p_path text,p_seller uuid)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(split_part(p_path,'/',1)=p_seller::text and length(p_path)<=1024
    and p_path ~* '^[0-9a-f-]+(/[a-z0-9_-][a-z0-9_.-]*)*\.[a-z]+$'
    and p_path ~* '\.(jpe?g|png|webp)$'
    and strpos(p_path,'/')>0,false)
$$;
revoke all on function campuslink_private.marketplace_image_path(text,uuid) from public, anon, authenticated, service_role;

create table campuslink_private.marketplace_image_policy_epoch (
  singleton boolean primary key default true check (singleton),
  installed_at timestamptz not null default transaction_timestamp()
);
alter table campuslink_private.marketplace_image_policy_epoch enable row level security;
revoke all on campuslink_private.marketplace_image_policy_epoch from public, anon, authenticated, service_role;
insert into campuslink_private.marketplace_image_policy_epoch default values;

insert into campuslink_private.marketplace_image_publications(path)
select distinct p.path from public.marketplace_listings l cross join lateral unnest(l.image_paths) p(path)
where campuslink_private.marketplace_image_path(p.path,l.seller_id);

create function campuslink_private.validate_marketplace_images()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.image_paths is not distinct from old.image_paths then return new; end if;
  end if;
  if cardinality(new.image_paths)>5
    or cardinality(new.image_paths)<>(select count(distinct path) from unnest(new.image_paths) p(path))
    or exists (
      select from unnest(new.image_paths) p(path)
      where not campuslink_private.marketplace_image_path(p.path,new.seller_id)
        or not exists (
          select from storage.objects o where o.bucket_id='marketplace-images' and o.name=p.path
            and to_jsonb(o)->>'archived_at' is null and coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false)=false
            and (coalesce(o.owner_id,o.owner::text)=new.seller_id::text
              or (coalesce(o.owner_id,o.owner::text) is null and exists (
                select from campuslink_private.marketplace_image_publications p where p.path=o.name)))
        )
    ) then
    raise exception using errcode='23514',message='Invalid Marketplace image references.';
  end if;
  insert into campuslink_private.marketplace_image_publications(path)
    select path from unnest(new.image_paths) p(path) order by path on conflict do nothing;
  return new;
end $$;
revoke all on function campuslink_private.validate_marketplace_images() from public, anon, authenticated, service_role;
create trigger marketplace_validate_images before insert or update of image_paths on public.marketplace_listings
  for each row execute function campuslink_private.validate_marketplace_images();

create function campuslink_private.marketplace_image_read(p_path text,p_owner text,p_created timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select ((campuslink_private.marketplace_eligible() or campuslink_private.is_platform_administrator())
      and exists (select from public.marketplace_listings l
        where l.image_paths @> array[p_path] and campuslink_private.marketplace_image_path(p_path,l.seller_id)))
    or (campuslink_private.marketplace_eligible() and p_owner=auth.uid()::text
      and campuslink_private.marketplace_image_path(p_path,auth.uid())
      and p_created >= (select installed_at from campuslink_private.marketplace_image_policy_epoch)
      and not exists (select from campuslink_private.marketplace_image_publications p where p.path=p_path))
$$;
create function campuslink_private.marketplace_image_upload(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.marketplace_eligible()
    and split_part(p_path,'/',1)=auth.uid()::text
    and p_path ~ '^[0-9a-f-]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
    and not exists (select from campuslink_private.marketplace_image_publications p where p.path=p_path)
$$;
revoke all on function campuslink_private.marketplace_image_read(text,text,timestamptz),
  campuslink_private.marketplace_image_upload(text) from public, anon, authenticated, service_role;
grant execute on function campuslink_private.marketplace_image_read(text,text,timestamptz),
  campuslink_private.marketplace_image_upload(text) to authenticated;

-- Existing permissive policies remain in place. Restrictive guards intersect
-- every permissive policy for this bucket and leave the other buckets alone.
create policy marketplace_image_no_anon on storage.objects as restrictive for all to anon
  using (bucket_id is distinct from 'marketplace-images') with check (bucket_id is distinct from 'marketplace-images');
create policy marketplace_image_read_guard on storage.objects as restrictive for select to authenticated
  using (bucket_id is distinct from 'marketplace-images'
    or (storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info'])
      and campuslink_private.marketplace_image_read(name,coalesce(owner_id,owner::text),created_at)));
create policy marketplace_image_insert_guard on storage.objects as restrictive for insert to authenticated
  with check (bucket_id is distinct from 'marketplace-images'
    or (storage.allow_only_operation('object.upload') and campuslink_private.marketplace_image_upload(name)));
create policy marketplace_image_no_replace on storage.objects as restrictive for update to authenticated
  using (bucket_id is distinct from 'marketplace-images') with check (bucket_id is distinct from 'marketplace-images');
create policy marketplace_image_hold_bytes on storage.objects as restrictive for delete to authenticated
  using (bucket_id is distinct from 'marketplace-images');
create policy marketplace_bucket_no_client_update on storage.buckets as restrictive for update to anon, authenticated
  using (id is distinct from 'marketplace-images') with check (id is distinct from 'marketplace-images');
create policy marketplace_bucket_no_client_insert on storage.buckets as restrictive for insert to anon, authenticated
  with check (id is distinct from 'marketplace-images');
create policy marketplace_bucket_no_client_delete on storage.buckets as restrictive for delete to anon, authenticated
  using (id is distinct from 'marketplace-images');

commit;
