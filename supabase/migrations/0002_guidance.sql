-- Everything the guidance logic (lib/server/guidance.ts) needs about a destination, as one jsonb.
-- Reads all users' parking, so it is SECURITY DEFINER and returns only aggregates and anonymous points:
-- a learned parking area is shown only if at least 3 different users parked there (no one's home or office leaks).
create function public.guidance_data(p_lat float8, p_lng float8, p_at timestamptz default now())
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with dest as (
    select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g
  ),
  near as (
    select p.parked_at, coalesce(p.left_at, now()) as until, p.left_at is null as active
    from public.parking_events as p, dest as d
    where extensions.st_dwithin(p.location, d.g, 500)
      and coalesce(p.left_at, now()) > now() - interval '14 days'
  ),
  occ as (
    select h, (select count(*) from near as n where n.parked_at <= h and n.until > h) as c
    from generate_series(date_trunc('hour', now() - interval '14 days'), date_trunc('hour', now()), interval '1 hour') as h
  ),
  by_hour as (
    select extract(hour from h at time zone 'Asia/Kolkata')::int as hr, avg(c)::float8 as avg_c
    from occ
    group by 1
  ),
  pts as (
    -- shortcut: eps is 30 m expressed in degrees (fine near the equator/Bengaluru); use a metric projection if we go global.
    select p.user_id, p.location,
           extensions.st_clusterdbscan(p.location::extensions.geometry, 0.00027, 3) over () as cid
    from public.parking_events as p, dest as d
    where extensions.st_dwithin(p.location, d.g, 1500)
      and p.parked_at > now() - interval '60 days'
  ),
  areas as (
    select extensions.st_centroid(extensions.st_collect(pts.location::extensions.geometry)) as c, count(*) as events
    from pts
    where cid is not null
    group by cid
    having count(distinct pts.user_id) >= 3
  )
  select jsonb_build_object(
    'live', (select count(*) from near where active),
    'peak', coalesce((select max(c) from occ), 0),
    'typical_at', coalesce((select avg_c from by_hour where hr = extract(hour from p_at at time zone 'Asia/Kolkata')::int), 0),
    'arrival_hour', extract(hour from p_at at time zone 'Asia/Kolkata')::int,
    'peak_hour', (select hr from by_hour where avg_c > 0 order by avg_c desc, hr limit 1),
    'areas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'lat', extensions.st_y(a.c),
               'lng', extensions.st_x(a.c),
               'distance_m', round(extensions.st_distance(a.c::extensions.geography, d.g))::int,
               'events', a.events)
             order by extensions.st_distance(a.c::extensions.geography, d.g))
      from areas as a, dest as d), '[]'::jsonb),
    'free', coalesce((
      select jsonb_agg(jsonb_build_object(
               'lat', f.lat,
               'lng', f.lng,
               'distance_m', round(extensions.st_distance(
                 extensions.st_setsrid(extensions.st_makepoint(f.lng, f.lat), 4326)::extensions.geography, d.g))::int,
               'age_minutes', f.age_minutes))
      from public.free_spots(p_lat, p_lng, 1500) as f, dest as d), '[]'::jsonb)
  )
$$;

revoke execute on function public.guidance_data(float8, float8, timestamptz) from public, anon;
grant execute on function public.guidance_data(float8, float8, timestamptz) to authenticated;
