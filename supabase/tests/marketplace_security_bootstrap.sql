-- Disposable fixture. Reproduces hosted ACLs and the reviewed seller contract,
-- with simulated Storage operations. It does not run the Storage HTTP service.
create role anon;
create role authenticated;
create role service_role bypassrls;
create role supabase_auth_admin;
create schema auth;
create schema storage;
create schema campuslink_private;
grant usage on schema auth,storage to authenticated,anon;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
create function campuslink_private.is_verified_student(uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from auth.users where id=$1 and email_confirmed_at is not null
  and email ~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$')
$$;
create function campuslink_private.is_verified_student() returns boolean
language sql stable security definer set search_path='' as $$
 select campuslink_private.is_verified_student(auth.uid())
$$;
create table campuslink_private.platform_administrators(user_id uuid primary key);
alter table campuslink_private.platform_administrators enable row level security;
create function campuslink_private.is_platform_administrator() returns boolean
language sql stable security definer set search_path='' as $$
 select campuslink_private.is_verified_student() and exists (
 select from campuslink_private.platform_administrators where user_id=auth.uid())
$$;
revoke all on function campuslink_private.is_verified_student(uuid),
 campuslink_private.is_verified_student(),campuslink_private.is_platform_administrator() from public;
grant execute on function campuslink_private.is_verified_student(),campuslink_private.is_platform_administrator() to authenticated;

create table public.profiles(id uuid primary key references auth.users on delete cascade, full_name text,
 university text not null default 'Taylor''s University',student_id text,course text,email text not null,
 created_at timestamptz not null default now());
create table public.marketplace_listings(id uuid primary key default gen_random_uuid(),
 seller_id uuid not null references public.profiles on delete cascade,
 title text not null check(length(btrim(title)) between 3 and 120),
 description text not null check(length(btrim(description)) between 10 and 3000),
 price numeric(10,2) not null check(price>=0),is_negotiable boolean not null default false,
 category text not null check(category in ('Textbooks','Electronics','Furniture','Fashion','Other')),
 item_condition text not null check(item_condition in ('New','Like New','Good','Fair')),
 status text not null default 'Available' check(status in ('Available','Reserved','Sold')),
 created_at timestamptz not null default now(),image_paths text[] not null default '{}' check(cardinality(image_paths)<=5));
alter table public.profiles enable row level security;
alter table public.marketplace_listings enable row level security;
grant truncate,references,trigger on public.profiles,public.marketplace_listings to anon,authenticated,service_role;
grant references(id) on public.marketplace_listings to anon;
do $$begin
 if current_setting('server_version_num')::int >= 170000 then
  execute 'grant maintain on public.profiles,public.marketplace_listings to anon,authenticated,service_role';
 end if;
end $$;
grant select,insert,update on public.profiles to authenticated;
grant select,insert,update,delete on public.marketplace_listings to authenticated;
create policy profile_read on public.profiles for select to authenticated using ((select auth.uid())=id);
create policy profile_insert on public.profiles for insert to authenticated with check (
 (select auth.uid())=id and lower(email)=lower((select auth.jwt()->>'email')) and university='Taylor''s University');
create policy profile_update on public.profiles for update to authenticated using ((select auth.uid())=id) with check (
 (select auth.uid())=id and lower(email)=lower((select auth.jwt()->>'email')) and university='Taylor''s University');
create policy listing_read on public.marketplace_listings for select to authenticated using(true);
create policy listing_create on public.marketplace_listings for insert to authenticated with check(seller_id=auth.uid());
create policy listing_update on public.marketplace_listings for update to authenticated using(seller_id=auth.uid()) with check(seller_id=auth.uid());
create policy listing_delete on public.marketplace_listings for delete to authenticated using(seller_id=auth.uid());
create function public.get_marketplace_sellers() returns table(id uuid,full_name text,university text)
 language sql stable security definer set search_path='' as $$
 select p.id,p.full_name,p.university from public.profiles p
 where campuslink_private.is_verified_student() and exists(select from public.marketplace_listings l where l.seller_id=p.id)
$$;
revoke all on function public.get_marketplace_sellers() from public;
grant execute on function public.get_marketplace_sellers() to authenticated;

create table storage.buckets(id text primary key,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets,
 name text not null,owner_id text,owner uuid,created_at timestamptz not null default now(),unique(bucket_id,name));
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
insert into storage.buckets
 select id,false,5242880,array['image/jpeg','image/png','image/webp']
 from unnest(array['marketplace-images','club-event-images','club-post-images']) id;
grant select,insert,update,delete on storage.buckets,storage.objects to authenticated,anon;
create policy fixture_broad_object_policy on storage.objects for all using(true) with check(true);
create policy fixture_broad_bucket_policy on storage.buckets for all using(true) with check(true);
create function storage.allow_only_operation(text) returns boolean language sql stable as $$
 select coalesce(current_setting('storage.operation',true)=$1,false)
$$;
create function storage.allow_any_operation(text[]) returns boolean language sql stable as $$
 select coalesce(current_setting('storage.operation',true)=any($1),false)
$$;
