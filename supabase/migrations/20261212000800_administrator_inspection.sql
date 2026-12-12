begin;
set local lock_timeout='5s';

create function public.campuslink_admin_students(p_search text default '',p_course text default null,
  p_sort text default 'name',p_offset integer default 0,p_id uuid default null)
returns table(id uuid,name text,student_id text,course text,university text,email text,account_state text,can_message boolean)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Student directory access denied.';
  end if;
  if char_length(term)>120 or p_sort is null or p_sort not in ('name','name_desc') then
    raise exception using errcode='22023',message='Invalid student directory filters.';
  end if;
  return query select u.id,nullif(btrim(p.full_name),''),p.student_id,p.course,p.university,
    case when p_id is not null then u.email::text end,
    case when not campuslink_private.is_verified_student(u.id) then 'unverified'
      when not campuslink_private.student_profile_complete(u.id) then 'incomplete' else 'verified' end,
    u.id<>auth.uid() and campuslink_private.student_profile_complete(auth.uid())
      and campuslink_private.student_profile_complete(u.id)
  from auth.users u left join public.profiles p on p.id=u.id
  where u.email ~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$'
    and (p_id is null or u.id=p_id)
    and (p_course is null or lower(btrim(p.course))=lower(btrim(p_course)))
    and (term='' or strpos(lower(p.full_name),term)>0 or lower(btrim(p.student_id))=term)
  order by case when p_sort='name' then lower(p.full_name) end asc nulls last,
    case when p_sort='name_desc' then lower(p.full_name) end desc nulls last,u.id
  limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;

create function public.campuslink_admin_programmes()
returns setof text language plpgsql stable security definer set search_path='' as $$
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Student directory access denied.';
  end if;
  return query select min(btrim(p.course))
  from public.profiles p join auth.users u on u.id=p.id
  where u.email ~* '^[^@[:space:]]+@sd[.]taylors[.]edu[.]my$' and nullif(btrim(p.course),'') is not null
  group by lower(btrim(p.course)) order by lower(btrim(p.course)) limit 50;
end;
$$;

create function public.campuslink_admin_marketplace(p_search text default '',p_category text default null,
  p_status text default null,p_sort text default 'recent',p_offset integer default 0,p_id uuid default null)
returns table(id uuid,seller_id uuid,seller_name text,title text,description text,price numeric,category text,
  item_condition text,status text,image_paths text[],created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Marketplace oversight access denied.';
  end if;
  if char_length(term)>120 or p_sort is null or p_sort not in ('recent','price_asc','price_desc') then
    raise exception using errcode='22023',message='Invalid Marketplace filters.';
  end if;
  return query select l.id,l.seller_id,p.full_name,l.title::text,
    case when p_id is not null then l.description::text end,
    l.price::numeric,l.category::text,l.item_condition::text,l.status::text,
    case when p_id is not null then l.image_paths[1:5] else l.image_paths[1:1] end,l.created_at
  from public.marketplace_listings l left join public.profiles p on p.id=l.seller_id
  where (p_id is null or l.id=p_id) and (p_category is null or l.category::text=p_category)
    and (p_status is null or l.status::text=p_status)
    and (term='' or strpos(lower(l.title),term)>0 or strpos(lower(p.full_name),term)>0)
  order by case when p_sort='price_asc' then l.price end asc,
    case when p_sort='price_desc' then l.price end desc,l.created_at desc,l.id
  limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;

revoke all on function public.campuslink_admin_students(text,text,text,integer,uuid),
  public.campuslink_admin_programmes(),public.campuslink_admin_marketplace(text,text,text,text,integer,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.campuslink_admin_students(text,text,text,integer,uuid),
  public.campuslink_admin_programmes(),public.campuslink_admin_marketplace(text,text,text,text,integer,uuid)
  to authenticated;
commit;
