-- Metadata only. Run before applying the Batch 2 SQL in a fresh environment.
begin read only;
with checks(check_name,passed) as (
  values
    ('Verified student/profile helpers', to_regprocedure('campuslink_private.is_verified_student(uuid)') is not null
      and to_regprocedure('campuslink_private.student_profile_complete(uuid)') is not null),
    ('Club authorization helpers', to_regprocedure('campuslink_private.has_club_management_permission(uuid,uuid,text,timestamp with time zone)') is not null
      and to_regprocedure('campuslink_private.officer_membership_current(uuid,uuid,uuid,timestamp with time zone)') is not null
      and to_regprocedure('public.get_club_invitation_eligibility(uuid,uuid)') is not null
      and to_regprocedure('public.get_club_member_role_directory(uuid,text,boolean,integer,integer,uuid)') is not null),
    ('Club and administrator sources', to_regclass('public.club_membership_terms') is not null
      and to_regclass('public.club_membership_settings') is not null and to_regclass('public.club_officer_appointments') is not null
      and to_regclass('public.club_leadership_history') is not null and to_regclass('public.club_rejoin_restrictions') is not null
      and to_regclass('campuslink_private.platform_administrators') is not null),
    ('Marketplace shape', not exists(
      select 1 from (values ('id','uuid'),('seller_id','uuid'),('title','text'),('image_paths','text[]')) required(name,kind)
      where not exists(select from pg_catalog.pg_attribute a where a.attrelid=to_regclass('public.marketplace_listings')
        and not a.attisdropped and a.attname=required.name and format_type(a.atttypid,a.atttypmod)=required.kind))
      and (select count(*)=2 from pg_catalog.pg_attribute a where a.attrelid=to_regclass('public.marketplace_listings')
        and not a.attisdropped and a.attname in ('price','status'))),
    ('Batch 2 tables absent', to_regclass('campuslink_private.message_threads') is null
      and to_regclass('campuslink_private.university_announcements') is null)
)
select * from checks union all select 'Overall',bool_and(passed) from checks;
commit;
