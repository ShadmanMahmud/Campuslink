-- PROPOSED administrator history read. Review and apply manually; not run hosted.
-- No existing tables, decisions, RPCs, RLS policies or profile grants are changed.
begin;
set local lock_timeout = '5s';

create index club_applications_reviewed_page
  on public.club_applications(reviewed_at desc,id desc)
  where status in ('approved','rejected');

create function public.get_admin_club_application_history(
  p_decision text default null, p_search text default '',
  p_limit integer default 20, p_offset integer default 0
) returns table(
  application_id uuid, name text, description text, applicant_name text,
  submitted_at timestamptz, decision text, administrator_name text,
  reviewed_at timestamptz, rejection_reason text, club_id uuid, club_name text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  -- Existing helper verifies both the student account and platform admin list.
  -- Club leadership/officer permissions provide no administrator authority.
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501', message='Administrator application history access required.';
  end if;
  if (p_decision is not null and p_decision not in ('approved','rejected'))
    or char_length(coalesce(p_search,''))>160
    or p_limit is null or p_limit not between 1 and 50
    or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023', message='Provide valid history filters and pagination.';
  end if;
  return query
  select a.id,a.name,a.description,
    coalesce(nullif(btrim(applicant.full_name),''),'Name unavailable'),
    a.submitted_at,a.status,
    coalesce(nullif(btrim(administrator.full_name),''),'Name unavailable'),
    a.reviewed_at,a.rejection_reason,c.id,c.name
  from public.club_applications a
    left join public.profiles applicant on applicant.id=a.applicant_id
    left join public.profiles administrator on administrator.id=a.reviewed_by
    left join public.clubs c on c.application_id=a.id
  where a.status in ('approved','rejected')
    and (p_decision is null or a.status=p_decision)
    and strpos(lower(concat_ws(' ',a.name,a.description,applicant.full_name,administrator.full_name)),
      lower(btrim(coalesce(p_search,''))))>0
  order by a.reviewed_at desc,a.id desc limit p_limit offset p_offset;
end;
$$;

revoke all on function public.get_admin_club_application_history(text,text,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.get_admin_club_application_history(text,text,integer,integer)
  to authenticated;
notify pgrst, 'reload schema';
commit;
