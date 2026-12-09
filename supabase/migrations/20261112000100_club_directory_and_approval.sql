-- Phase 1: Taylor's University club applications and approved directory.
-- Run the entire migration as postgres in the project owner's Supabase SQL Editor.
-- Leave campuslink_private out of the Data API's exposed schemas.
begin;

create schema campuslink_private;
revoke all on schema campuslink_private from public, anon, authenticated, service_role;
grant usage on schema campuslink_private to authenticated;

create table campuslink_private.platform_administrators (
  user_id uuid primary key references auth.users (id) on delete cascade,
  assigned_at timestamptz not null default now()
);

alter table campuslink_private.platform_administrators enable row level security;
revoke all on table campuslink_private.platform_administrators
  from public, anon, authenticated, service_role;

create table public.club_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid default auth.uid() references auth.users (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 3 and 120 and name ~ '[^[:space:]]'),
  description text not null check (char_length(btrim(description)) between 10 and 3000 and description ~ '[^[:space:]]'),
  status text not null default 'pending',
  submitted_at timestamptz not null default now(),
  -- Retain the reviewer UUID as audit history after an Auth account is deleted.
  reviewed_by uuid,
  reviewed_at timestamptz,
  rejection_reason text,
  constraint club_application_review_state check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null and rejection_reason is null)
    or
    (status = 'approved' and reviewed_by is not null and reviewed_at is not null and rejection_reason is null)
    or
    (status = 'rejected' and reviewed_by is not null and reviewed_at is not null
      and rejection_reason is not null and char_length(btrim(rejection_reason)) between 1 and 1000
      and rejection_reason ~ '[^[:space:]]')
  )
);

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.club_applications (id),
  leader_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 10 and 3000),
  created_at timestamptz not null default now()
);

create index club_applications_applicant_idx on public.club_applications (applicant_id);
create index club_applications_pending_idx on public.club_applications (submitted_at, id)
  where status = 'pending';

alter table public.club_applications enable row level security;
alter table public.clubs enable row level security;
revoke all on table public.club_applications, public.clubs
  from public, anon, authenticated, service_role;

grant select on table public.club_applications, public.clubs to authenticated;
grant insert (name, description) on table public.club_applications to authenticated;

-- Read current Auth records so authorization reflects confirmed email and domain changes.
-- The UUID-taking helper is internal to the migration owner and definer functions.
create function campuslink_private.is_verified_student(student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as student
    where student.id = student_id
      and student.email_confirmed_at is not null
      and student.email ~* '^[^[:space:]@]+@sd[.]taylors[.]edu[.]my$'
  );
$$;

create function campuslink_private.is_verified_student()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select campuslink_private.is_verified_student(auth.uid());
$$;

create function campuslink_private.is_platform_administrator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select campuslink_private.is_verified_student()
    and exists (
      select 1
      from campuslink_private.platform_administrators as administrator
      where administrator.user_id = auth.uid()
    );
$$;

revoke execute on function campuslink_private.is_verified_student(uuid),
  campuslink_private.is_verified_student(),
  campuslink_private.is_platform_administrator()
  from public, anon, authenticated, service_role;
grant execute on function campuslink_private.is_verified_student(),
  campuslink_private.is_platform_administrator() to authenticated;

create policy club_applications_submit_own
  on public.club_applications for insert to authenticated
  with check (
    (select campuslink_private.is_verified_student())
    and applicant_id = (select auth.uid())
    and status = 'pending'
  );

create policy club_applications_read_own
  on public.club_applications for select to authenticated
  using (
    (select campuslink_private.is_verified_student())
    and applicant_id = (select auth.uid())
  );

create policy club_applications_admin_read
  on public.club_applications for select to authenticated
  using ((select campuslink_private.is_platform_administrator()));

create policy clubs_student_directory
  on public.clubs for select to authenticated
  using ((select campuslink_private.is_verified_student()));

-- The only API write path for review decisions and approved clubs.
-- Check the caller before touching application data, and lock the pending row
-- so concurrent reviews cannot create duplicate clubs or overwrite decisions.
create function public.review_club_application(
  p_application_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  application public.club_applications%rowtype;
  reason text := nullif(btrim(p_rejection_reason), '');
  club_id uuid;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501',
      message = 'Only CampusLink platform administrators can review club applications.';
  end if;

  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception using errcode = '22023', message = 'Choose approved or rejected.';
  end if;

  if p_decision = 'rejected' and (reason is null or char_length(reason) > 1000 or reason !~ '[^[:space:]]') then
    raise exception using errcode = '22023', message = 'Provide a rejection reason of 1 to 1000 characters.';
  end if;

  if p_decision = 'approved' and reason is not null then
    raise exception using errcode = '22023', message = 'An approved application cannot have a rejection reason.';
  end if;

  select * into application
  from public.club_applications
  where id = p_application_id and status = 'pending'
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'No pending club application was found.';
  end if;

  if p_decision = 'approved' then
    if not campuslink_private.is_verified_student(application.applicant_id) then
      raise exception using errcode = '22023', message = 'The applicant no longer has a verified Taylor''s student account.';
    end if;

    insert into public.clubs (application_id, leader_id, name, description)
    values (application.id, application.applicant_id, btrim(application.name), btrim(application.description))
    returning id into club_id;
  end if;

  update public.club_applications
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = reason
  where id = application.id;

  return club_id;
end;
$$;

revoke execute on function public.review_club_application(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.review_club_application(uuid, text, text) to authenticated;

-- Bootstrap separately after approval. A project owner can assign the role
-- to the dedicated verified testing account by its Auth UUID in the SQL Editor:
-- insert into campuslink_private.platform_administrators (user_id)
-- values ('<verified-testing-admin-auth-uuid>'::uuid);
-- Remove that row to revoke the role. This migration assigns nobody.

-- Publish the new API objects to PostgREST's schema cache after commit.
notify pgrst, 'reload schema';

commit;
