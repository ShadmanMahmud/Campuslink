-- Run as postgres after the Phase 1 Clubs & Societies migrations.
begin;

set local lock_timeout = '5s';

-- The constant default supplies active for existing rows and future approvals.
alter table public.clubs
  add column status text not null default 'active',
  add constraint clubs_lifecycle_status_check
    check (status in ('active', 'suspended', 'archived'));

-- Replace the Phase 1 read predicate without changing table grants or writes.
alter policy clubs_student_directory on public.clubs
  using (
    (select campuslink_private.is_verified_student())
    and (
      status = 'active'
      or leader_id = (select auth.uid())
      or (select campuslink_private.is_platform_administrator())
    )
  );

notify pgrst, 'reload schema';

commit;
