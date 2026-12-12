-- Catalog metadata only. Run as the hosted database owner before approved deployment.
begin read only;
with required(check_name, exists_now) as (
  values ('Event execution baseline',to_regprocedure('public.control_club_event_execution(uuid,bigint,text,boolean,boolean)') is not null
    and to_regclass('campuslink_private.event_execution_audit') is not null),
    ('University administrator scope',to_regprocedure('campuslink_private.is_platform_administrator()') is not null
      and to_regclass('campuslink_private.platform_administrators') is not null),
    ('Verified student and club scope',to_regprocedure('campuslink_private.is_verified_student(uuid)') is not null
      and to_regprocedure('campuslink_private.is_active_club_member(uuid)') is not null
      and to_regprocedure('campuslink_private.has_club_management_permission(uuid,uuid,text,timestamptz)') is not null),
    ('Venue and club-post audit records',to_regclass('public.club_event_venue_buffer_audit') is not null
      and to_regclass('public.club_event_venue_audit') is not null
      and to_regclass('public.club_post_moderation_history') is not null),
    ('Scoped club post readers',to_regprocedure('campuslink_private.read_club_posts(uuid,uuid,boolean,integer,integer)') is not null),
    ('Marketplace listing columns',not exists(select from unnest(array['id','seller_id','title','description','price','category',
        'item_condition','status','image_paths','created_at']) as expected(name)
      where not exists(select from pg_attribute a where a.attrelid=to_regclass('public.marketplace_listings')
        and a.attname=expected.name and a.attnum>0 and not a.attisdropped))),
    ('Student profile columns',not exists(select from unnest(array['id','full_name','student_id','course','university']) as expected(name)
      where not exists(select from pg_attribute a where a.attrelid=to_regclass('public.profiles')
        and a.attname=expected.name and a.attnum>0 and not a.attisdropped)))
)
select * from required union all select 'Overall',bool_and(exists_now) from required;

select n.nspname as schema_name,c.relname as table_name,c.relrowsecurity as row_security,
  r.role_name,
  array(select privilege from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p(privilege)
    where has_table_privilege(r.role_name,c.oid,p.privilege)) as effective_table_privileges
from pg_class c join pg_namespace n on n.oid=c.relnamespace
cross join (values ('anon'),('authenticated'),('service_role')) r(role_name)
where (n.nspname='campuslink_private' and c.relname in ('platform_administrators','message_threads','messages','message_reads',
  'message_reports','university_announcements','university_announcement_audit','academic_questions','academic_archives'))
  or (n.nspname='public' and c.relname in ('profiles','marketplace_listings'))
order by n.nspname,c.relname,r.role_name;

select n.nspname as schema_name,c.relname as table_name,a.attname as column_name,
  format_type(a.atttypid,a.atttypmod) as type
from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('profiles','marketplace_listings') and a.attnum>0 and not a.attisdropped
order by c.relname,a.attnum;

-- This setting is a hint only. Dashboard API settings are authoritative if NULL.
select nullif(current_setting('pgrst.db_schemas',true),'') as session_data_api_schema_hint;
commit;
