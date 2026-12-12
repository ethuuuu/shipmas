create extension if not exists postgis with schema extensions;

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  origin extensions.geography(point, 4326) not null,
  destination extensions.geography(point, 4326) not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table public.parking_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  trip_id uuid references public.trips on delete set null,
  location extensions.geography(point, 4326) not null,
  accuracy_m real,
  parked_at timestamptz not null default now(),
  left_at timestamptz,
  confirmed boolean not null default false,
  source text not null check (source in ('arrival', 'confirm_card', 'shortcut'))
);

create index trips_origin_gist on public.trips using gist (origin);
create index trips_destination_gist on public.trips using gist (destination);
create index parking_events_location_gist on public.parking_events using gist (location);
create index parking_events_active_user on public.parking_events (user_id) where left_at is null;
create index parking_events_left_at on public.parking_events (left_at);

alter table public.trips enable row level security;
alter table public.parking_events enable row level security;

create policy trips_select_own on public.trips for select to authenticated using (user_id = (select auth.uid()));
create policy trips_insert_own on public.trips for insert to authenticated with check (user_id = (select auth.uid()));
create policy trips_update_own on public.trips for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy trips_delete_own on public.trips for delete to authenticated using (user_id = (select auth.uid()));

create policy parking_events_select_own on public.parking_events for select to authenticated using (user_id = (select auth.uid()));
create policy parking_events_insert_own on public.parking_events for insert to authenticated with check (user_id = (select auth.uid()));
create policy parking_events_update_own on public.parking_events for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy parking_events_delete_own on public.parking_events for delete to authenticated using (user_id = (select auth.uid()));

create function public.my_active_parking()
returns table (id uuid, lat float8, lng float8, parked_at timestamptz, confirmed boolean)
language sql stable security invoker set search_path = ''
as $$
  select p.id,
         extensions.st_y(p.location::extensions.geometry)::float8,
         extensions.st_x(p.location::extensions.geometry)::float8,
         p.parked_at,
         p.confirmed
  from public.parking_events as p
  where p.user_id = (select auth.uid()) and p.left_at is null
  order by p.parked_at desc
  limit 1
$$;

create function public.active_parking_distance(p_lat float8, p_lng float8)
returns float8
language sql stable security invoker set search_path = ''
as $$
  select extensions.st_distance(
    p.location,
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
  )::float8
  from public.parking_events as p
  where p.user_id = (select auth.uid()) and p.left_at is null
  order by p.parked_at desc
  limit 1
$$;

create function public.free_spots(p_lat float8, p_lng float8, p_radius_m float8)
returns table (id uuid, lat float8, lng float8, freed_at timestamptz, age_minutes int)
language sql stable security definer set search_path = ''
as $$
  with center as (
    select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as point
  ), candidates as (
    select p.id, p.location, p.left_at
    from public.parking_events as p
    cross join center as c
    where p.left_at >= pg_catalog.now() - pg_catalog.interval '20 minutes'
      and p.left_at <= pg_catalog.now()
      and (p.accuracy_m is null or p.accuracy_m <= 30)
      and extensions.st_dwithin(p.location, c.point, case when p_radius_m > 2000 then 2000 else p_radius_m end)
      and not exists (
        select 1
        from public.parking_events as newer
        where newer.parked_at > p.left_at
          and extensions.st_dwithin(newer.location, p.location, 15)
      )
  )
  select cnd.id,
         extensions.st_y(cnd.location::extensions.geometry)::float8,
         extensions.st_x(cnd.location::extensions.geometry)::float8,
         cnd.left_at,
         pg_catalog.floor(extract(epoch from (pg_catalog.now() - cnd.left_at)) / 60)::int
  from candidates as cnd
  order by cnd.left_at desc
$$;

revoke execute on function public.free_spots(float8, float8, float8) from public, anon;
grant execute on function public.free_spots(float8, float8, float8) to authenticated;
revoke execute on function public.my_active_parking() from public, anon;
grant execute on function public.my_active_parking() to authenticated;
revoke execute on function public.active_parking_distance(float8, float8) from public, anon;
grant execute on function public.active_parking_distance(float8, float8) to authenticated;
