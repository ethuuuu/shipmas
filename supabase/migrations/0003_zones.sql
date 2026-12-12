-- Colored parking zones for the map: learned parking areas outlined along the street, scored free / filling / packed.
-- SECURITY DEFINER because it reads everyone's parking; returns only outlines and scores, and only for areas
-- at least 3 different users parked in (no one's home or office leaks).
create or replace function public.zones_near(p_lat float8, p_lng float8, p_radius_m float8)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with c as (
    select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g,
           least(greatest(p_radius_m, 0), 2000) as r
  ),
  pts as (
    -- shortcut: 30 m DBSCAN eps in degrees, fine near Bengaluru; use a metric projection if we go global.
    select p.id, p.user_id, p.location, p.parked_at, coalesce(p.left_at, now()) as until, p.left_at is null as active,
           extensions.st_clusterdbscan(p.location::extensions.geometry, 0.00027, 3) over () as cid
    from public.parking_events as p, c
    where extensions.st_dwithin(p.location, c.g, c.r + 100)
      and p.parked_at > now() - interval '60 days'
  ),
  zones as (
    select cid, extensions.st_collect(location::extensions.geometry) as geom
    from pts
    where cid is not null
    group by cid
    having count(distinct user_id) >= 3
  ),
  occ as (
    select z.cid, h, count(p.id) as n
    from zones as z
    cross join generate_series(date_trunc('hour', now() - interval '14 days'), date_trunc('hour', now()), interval '1 hour') as h
    left join pts as p on p.cid = z.cid and p.parked_at <= h and p.until > h
    group by z.cid, h
  ),
  stats as (
    select cid,
           max(n) as peak,
           avg(n) filter (where extract(hour from h at time zone 'Asia/Kolkata') = extract(hour from now() at time zone 'Asia/Kolkata')) as typical_now,
           avg(n) filter (where extract(hour from h at time zone 'Asia/Kolkata') = extract(hour from (now() + interval '1 hour') at time zone 'Asia/Kolkata')) as typical_next
    from occ
    group by cid
  ),
  live as (
    -- parked now: includes cars whose (planned) departure is still in the future
    select cid, count(*) filter (where parked_at <= now() and (active or until > now())) as n from pts where cid is not null group by cid
  ),
  scored as (
    select z.geom,
           extensions.st_centroid(z.geom) as centroid,
           least(1, greatest(coalesce(l.n, 0), coalesce(s.typical_now, 0)) / greatest(s.peak, 1))::float8 as occupancy,
           ((coalesce(s.typical_next, 0) - coalesce(s.typical_now, 0)) / greatest(s.peak, 1))::float8 as rise
    from zones as z
    join stats as s using (cid)
    left join live as l using (cid)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', md5(round(extensions.st_y(s.centroid)::numeric, 4)::text || ',' || round(extensions.st_x(s.centroid)::numeric, 4)::text),
           'level', case when s.occupancy > 0.85 then 'packed'
                         when s.occupancy >= 0.5 or s.rise >= 0.25 then 'filling'
                         else 'free' end,
           'occupancy', round(s.occupancy::numeric, 2),
           'center', jsonb_build_object('lat', extensions.st_y(s.centroid), 'lng', extensions.st_x(s.centroid)),
           'outline', (extensions.st_asgeojson(
                         extensions.st_buffer(extensions.st_convexhull(s.geom)::extensions.geography, 12)::extensions.geometry, 6
                       )::jsonb) -> 'coordinates'
         )), '[]'::jsonb)
  from scored as s, c
  where extensions.st_dwithin(s.centroid::extensions.geography, c.g, c.r)
$$;

revoke execute on function public.zones_near(float8, float8, float8) from public, anon;
grant execute on function public.zones_near(float8, float8, float8) to authenticated;
