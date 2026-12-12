-- Aggregates only. This can scan Marketplace Storage metadata. Run during a quiet period.
begin read only;
with identity as (
 select p.*,u.id as auth_id,u.email as auth_email,u.email_confirmed_at
 from public.profiles p left join auth.users u on u.id=p.id
), paths as (
 select l.id,l.seller_id,p.path
 from public.marketplace_listings l cross join lateral unnest(l.image_paths) p(path)
), distinct_paths as (select distinct path from paths where path is not null),
checks(check_name,affected_count) as (
 select 'Orphaned profiles',count(*) from identity where auth_id is null
 union all select 'Profile email differs from Auth',count(*) from identity
  where auth_id is not null and lower(email) is distinct from lower(auth_email)
 union all select 'Profile student ID differs from Auth prefix',count(*) from identity
  where auth_id is not null and student_id is distinct from split_part(auth_email,'@',1)
 union all select 'Mismatched university',count(*) from identity where university is distinct from 'Taylor''s University'
 union all select 'Unconfirmed Auth',count(*) from identity where auth_id is not null and email_confirmed_at is null
 union all select 'Outside exact Taylor domain',count(*) from identity
  where auth_id is not null and coalesce(auth_email,'') !~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$'
 union all select 'Missing identity fields',count(*) from identity
  where coalesce(btrim(email),'')='' or coalesce(btrim(student_id),'')='' or coalesce(btrim(university),'')=''
 union all select 'Incomplete profile',count(*) from identity where coalesce(full_name,'') !~ '[^[:space:]]'
   or coalesce(course,'') !~ '[^[:space:]]'
 union all select 'Duplicate normalized student ID groups',count(*) from (
  select lower(btrim(student_id)) from identity where nullif(btrim(student_id),'') is not null
  group by lower(btrim(student_id)) having count(*)>1) d
 union all select 'Duplicate normalized profile email groups',count(*) from (
  select lower(btrim(email)) from identity where nullif(btrim(email),'') is not null
  group by lower(btrim(email)) having count(*)>1) d
 union all select 'Listing references missing seller profiles',count(*) from public.marketplace_listings l
  where not exists(select from public.profiles p where p.id=l.seller_id)
 union all select 'Invalid or cross-seller image references',count(*) from paths
  where path is null or split_part(path,'/',1)<>seller_id::text or length(path)>1024
    or path !~* '^[0-9a-f-]+(/[a-z0-9_-][a-z0-9_.-]*)*\.[a-z]+$' or path !~* '\.(jpe?g|png|webp)$'
    or strpos(path,'/')=0
 union all select 'Listings with repeated image paths',count(*) from (
   select id,path from paths group by id,path having count(*)>1) d
 union all select 'Missing current Marketplace object references',count(*) from distinct_paths p
  where not exists(select from storage.objects o where o.bucket_id='marketplace-images' and o.name=p.path
    and to_jsonb(o)->>'archived_at' is null and not coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false))
 union all select 'Unreferenced Marketplace object metadata',count(*) from storage.objects o
  where o.bucket_id='marketplace-images' and to_jsonb(o)->>'archived_at' is null
    and not coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false)
    and not exists(select from distinct_paths p where p.path=o.name)
)
select * from checks order by check_name;
rollback;
