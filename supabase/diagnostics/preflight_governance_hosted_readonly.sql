-- Aggregate and catalog-only preflight. Run with the CLI's --read-only flag
-- or in a read-only SQL Editor transaction. This script contains only SELECTs.
-- Empty governance markers support a pending classification. If any marker
-- is present, reconcile definitions and history before applying any migration.
with markers(phase, object_name, oid) as (
  values
    ('Phase 2', 'account identities', to_regclass('campuslink_private.account_identities')::oid),
    ('Phase 2', 'account context', to_regprocedure('public.campuslink_account_context()')::oid),
    ('Phase 3', 'administrator credentials', to_regclass('campuslink_private.administrator_credentials')::oid),
    ('Phase 3', 'approved student domains', to_regclass('campuslink_private.approved_student_domains')::oid),
    ('Phase 4', 'administrative decisions', to_regclass('campuslink_private.administrative_decisions')::oid),
    ('Phase 5', 'Marketplace selling state', to_regclass('campuslink_private.marketplace_selling_state')::oid),
    ('Phase 5', 'Marketplace inventory holds', to_regclass('campuslink_private.marketplace_inventory_holds')::oid),
    ('Phase 6', 'moderation cases', to_regclass('campuslink_private.moderation_cases')::oid),
    ('Phase 7', 'student discipline', to_regclass('campuslink_private.student_account_discipline')::oid),
    ('Phase 7', 'student notices', to_regclass('campuslink_private.student_notices')::oid),
    ('Phase 7', 'student appeals', to_regclass('campuslink_private.student_appeals')::oid),
    ('Phase 7', 'student request guard', to_regprocedure('public.campuslink_student_request_guard()')::oid)
), required_relations(object_name) as (
  values ('auth.users'), ('auth.sessions'), ('auth.mfa_factors'), ('public.profiles'),
    ('public.marketplace_listings'), ('public.clubs'), ('public.club_applications'),
    ('public.club_leadership_invitations'), ('public.club_membership_terms'), ('public.club_officer_appointments'),
    ('public.club_event_audit'), ('campuslink_private.platform_administrators'),
    ('campuslink_private.message_threads'), ('campuslink_private.messages'), ('campuslink_private.academic_questions'),
    ('campuslink_private.identity_photo_slots'), ('storage.buckets'), ('storage.objects')
)
select jsonb_build_object(
  'server_version', current_setting('server_version'),
  'read_only', current_setting('transaction_read_only'),
  'migration_ledger_present', to_regclass('supabase_migrations.schema_migrations') is not null,
  'governance_markers', (select jsonb_object_agg(object_name, oid is not null) from markers),
  'missing_prerequisite_relations', (select coalesce(jsonb_agg(object_name), '[]') from required_relations where to_regclass(object_name) is null),
  'private_schema_usage', (select jsonb_object_agg(role_name, has_schema_privilege(role_name,'campuslink_private','USAGE'))
    from unnest(array['anon','authenticated','service_role']) role_name),
  'database_api_settings', (select coalesce(jsonb_agg(jsonb_build_object('role', r.rolname, 'database', d.datname,
      'name', split_part(value,'=',1), 'setting', substring(value from strpos(value,'=')+1))), '[]')
    from pg_db_role_setting s left join pg_roles r on r.oid=s.setrole left join pg_database d on d.oid=s.setdatabase
    cross join lateral unnest(s.setconfig) value
    where (s.setdatabase=0 or d.datname=current_database()) and (s.setrole=0 or r.rolname='authenticator')
      and split_part(value,'=',1) in ('pgrst.db_pre_request','pgrst.db_schemas','pgrst.db_extra_search_path')),
  'postgres_role_options', (select jsonb_build_object('create_role', rolcreaterole, 'inherit', rolinherit,'superuser',rolsuper)
    from pg_roles where rolname='postgres'),
  'postgres_can_administer_authenticator', exists(select from pg_auth_members m join pg_roles member on member.oid=m.member
    join pg_roles target on target.oid=m.roleid where member.rolname='postgres' and target.rolname='authenticator' and m.admin_option),
  'realtime_publications', (select coalesce(jsonb_agg(jsonb_build_object('publication', pubname, 'schema', schemaname, 'table', tablename)), '[]')
    from pg_publication_tables where pubname like 'supabase_realtime%')
) as governance_catalog;

select jsonb_build_object(
  'auth_users', (select count(*) from auth.users),
  'profiles', (select count(*) from public.profiles),
  'legacy_administrator_assignments', (select count(*) from campuslink_private.platform_administrators),
  'clubs', (select count(*) from public.clubs),
  'club_membership_terms', (select count(*) from public.club_membership_terms),
  'pending_club_applications', (select count(*) from public.club_applications where status='pending'),
  'pending_club_leadership_invitations', (select count(*) from public.club_leadership_invitations where status='pending' and expires_at>now()),
  'marketplace_listings', (select count(*) from public.marketplace_listings),
  'official_message_threads', (select count(*) from campuslink_private.message_threads where kind='university'),
  'messages', (select count(*) from campuslink_private.messages),
  'forum_questions', (select count(*) from campuslink_private.academic_questions),
  'active_identity_photo_slots', (select count(*) from campuslink_private.identity_photo_slots where active_asset_id is not null)
) as continuity_counts;

select b.id as bucket, b.public, b.file_size_limit, b.allowed_mime_types,
  to_jsonb(b)->>'versioning_status' as versioning_status,
  to_jsonb(b)->'lifecycle_configuration' is not null
    and to_jsonb(b)->'lifecycle_configuration'<>'null'::jsonb as lifecycle_configured,
  count(o.id) filter (where to_jsonb(o)->>'archived_at' is null and not coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false)) as current_objects,
  count(o.id) filter (where to_jsonb(o)->>'archived_at' is not null) as archived_objects,
  count(o.id) filter (where coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false)) as delete_markers,
  count(o.id) filter (where coalesce(o.owner_id,o.owner::text) is null) as objects_without_owner,
  count(o.id) filter (where not coalesce(o.metadata->>'size' ~ '^[0-9]+$',false)) as objects_without_size,
  coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::numeric end),0) as metadata_bytes
from storage.buckets b left join storage.objects o on o.bucket_id=b.id
group by b.id,b.public,b.file_size_limit,b.allowed_mime_types,to_jsonb(b)
order by b.id;

select n.nspname as schema_name,p.proname as routine_name,pg_get_function_identity_arguments(p.oid) as arguments,
  pg_get_userbyid(p.proowner) as owner,p.prosecdef as security_definer, md5(p.prosrc) as body_fingerprint,
  has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','campuslink_private','storage') and p.proname in (
  'campuslink_before_user_created','require_campuslink_signup_domain','is_verified_student','is_platform_administrator',
  'get_marketplace_sellers','get_identity_photo','get_my_identity_photo_validation_state','allow_any_operation',
  'allow_only_operation','write_academic_forum','get_club_leader_names','get_my_clubs_admin_status',
  'campuslink_message_history','campuslink_admin_students','campuslink_student_request_guard')
order by n.nspname,p.proname,p.oid;

select n.nspname as schema_name,c.relname as relation_name,c.relrowsecurity as row_security,
  (select coalesce(jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,
    'permissive',p.polpermissive, 'using_fingerprint',md5(pg_get_expr(p.polqual,p.polrelid)),
    'check_fingerprint',md5(pg_get_expr(p.polwithcheck,p.polrelid))) order by p.polname),'[]')
    from pg_policy p where p.polrelid=c.oid) as policies
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where (n.nspname='storage' and c.relname in ('objects','buckets'))
  or (n.nspname='public' and c.relname in ('profiles','clubs','marketplace_listings','club_applications'))
  or (n.nspname='realtime' and c.relname='messages')
order by n.nspname,c.relname;

select jsonb_build_object(
  'missing_active_photo_objects', (select count(*) from campuslink_private.identity_photo_slots s
    join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id
    where not exists (select from storage.objects o where o.bucket_id=a.bucket and o.name=a.canonical_path
      and to_jsonb(o)->>'archived_at' is null and not coalesce((to_jsonb(o)->>'is_delete_marker')::boolean,false))),
  'active_photo_validation_size_mismatches', (select count(*) from campuslink_private.identity_photo_slots s
    join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id
    join storage.objects o on o.bucket_id=a.bucket and o.name=a.canonical_path and to_jsonb(o)->>'archived_at' is null
    where o.metadata->>'size' is distinct from a.canonical_bytes::text),
  'identity_uploads_enabled', (select uploads_enabled from campuslink_private.identity_photo_rollout),
  'peer_avatar_consents', (select coalesce(jsonb_object_agg(feature, total), '{}') from (
    select feature,count(*) as total from campuslink_private.peer_avatar_consents group by feature) counts),
  'legacy_avatar_optins', (select count(*) from campuslink_private.identity_photo_preferences where allow_feature_display),
  'event_cancellations_without_recorded_outcome', (select count(*) from public.club_event_cancellation_requests r
    where not exists (select from public.club_event_cancellation_request_outcomes o where o.request_id=r.id)),
  'event_plan_states', (select coalesce(jsonb_object_agg(state, total), '{}') from (
    select status as state,count(*) as total from public.club_event_plans group by status) counts),
  'announcement_drafts', (select count(*) from campuslink_private.university_announcements where status='draft'),
  'prepared_transactions', (select count(*) from pg_prepared_xacts where database=current_database()),
  'multipart_uploads', (select count(*) from storage.s3_multipart_uploads),
  'database_bytes', pg_database_size(current_database()),
  'auth_hook_role_execute', has_function_privilege('supabase_auth_admin','public.campuslink_before_user_created(jsonb)','EXECUTE'),
  'public_relations_with_unexpected_acl', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]')
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p') and exists (select from unnest(array['anon','authenticated','service_role']) role_name
      where has_table_privilege(role_name,c.oid,'TRUNCATE,MAINTAIN,REFERENCES,TRIGGER'))),
  'api_readable_public_tables_without_rls', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]')
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity and exists (
      select from unnest(array['anon','authenticated']) role_name where has_any_column_privilege(role_name,c.oid,'SELECT'))),
  'cron_catalog_present', to_regclass('cron.job') is not null,
  'realtime_publication_names', (select coalesce(jsonb_agg(pubname order by pubname),'[]')
    from pg_publication where pubname like 'supabase_realtime%')
) as cutover_dependencies;
