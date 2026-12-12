-- Demo seed: fake parking history for Bengaluru (Marathahalli – Indiranagar – Kammanahalli).
-- Re-runnable: replaces the seed users' events. Times are relative to now(), so the history is always "the last 14 days".
-- 20 fake anonymous users, so learned parking areas pass the 3-distinct-users privacy rule in guidance_data.
insert into auth.users (id, instance_id, aud, role, is_anonymous, created_at, updated_at)
select ('00000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true, now(), now()
from generate_series(1, 20) as i
on conflict (id) do nothing;

delete from public.parking_events
where user_id::text like '00000000-0000-4000-8000-0000000000%';

select setseed(0.42);

with areas(lat, lng, profile, n) as (values
  (12.956904, 77.7011, 'office', 25),
  (12.956832, 77.697894, 'office', 25),
  (12.956259, 77.694719, 'office', 25),
  (12.955721, 77.691538, 'office', 25),
  (12.955159, 77.688361, 'office', 25),
  (12.954792, 77.685154, 'office', 25),
  (12.954475, 77.68194, 'office', 25),
  (12.954991, 77.678845, 'office', 25),
  (12.956363, 77.675938, 'office', 25),
  (12.957666, 77.673, 'office', 25),
  (12.958024, 77.669796, 'office', 25),
  (12.958187, 77.666587, 'office', 25),
  (12.960914, 77.665726, 'office', 25),
  (12.963477, 77.663856, 'mixed', 25),
  (12.966089, 77.662053, 'mixed', 25),
  (12.967088, 77.659231, 'mixed', 25),
  (12.967482, 77.656027, 'mixed', 25),
  (12.967939, 77.652832, 'mixed', 25),
  (12.968597, 77.649677, 'evening', 60),
  (12.97007, 77.647512, 'evening', 60),
  (12.970351, 77.644598, 'evening', 60),
  (12.970208, 77.641387, 'evening', 60),
  (12.96961, 77.638801, 'evening', 60),
  (12.971902, 77.641245, 'evening', 60),
  (12.974699, 77.640999, 'evening', 60),
  (12.977843, 77.640846, 'evening', 60),
  (12.980987, 77.640684, 'evening', 60),
  (12.984125, 77.640527, 'evening', 60),
  (12.985938, 77.64265, 'evening', 60),
  (12.989051, 77.643124, 'evening', 60),
  (12.992128, 77.643752, 'evening', 60),
  (12.995052, 77.643694, 'evening', 60),
  (12.997343, 77.641642, 'evening', 60),
  (13.000066, 77.64003, 'evening_weekend', 25),
  (13.002735, 77.638454, 'evening_weekend', 25),
  (13.003392, 77.63572, 'evening_weekend', 25),
  (13.004537, 77.636913, 'evening_weekend', 25),
  (13.006432, 77.639457, 'evening_weekend', 25),
  (13.008351, 77.64201, 'evening_weekend', 25),
  (13.010789, 77.642951, 'evening_weekend', 25),
  (13.013881, 77.64241, 'evening_weekend', 25),
  (13.014089, 77.639309, 'evening_weekend', 25),
  (12.978341, 77.638, 'evening', 60),
  (12.968686, 77.641418, 'evening', 60),
  (12.966424, 77.642681, 'evening', 60),
  (12.964565, 77.643971, 'evening', 60),
  (12.975011, 77.632973, 'evening', 60),
  (12.97777, 77.632955, 'evening', 60),
  (12.978272, 77.635869, 'evening', 60),
  (12.978481, 77.642325, 'evening', 60),
  (12.978586, 77.645553, 'evening', 60),
  (12.976553, 77.646775, 'evening', 60),
  (12.97341, 77.646961, 'evening', 60),
  (13.015744, 77.637778, 'evening_weekend', 25),
  (13.01038, 77.644866, 'evening_weekend', 25),
  (13.012194, 77.647493, 'evening_weekend', 25),
  (13.012707, 77.649983, 'evening_weekend', 25),
  (12.968024, 77.647969, 'evening', 60),
  (12.965274, 77.649289, 'evening', 60),
  (12.962176, 77.649326, 'evening', 60),
  (12.959725, 77.649908, 'mixed', 25),
  (12.959504, 77.653129, 'mixed', 25)
),
ev as (
  select a.lat, a.lng, a.profile,
         floor(random() * 14)::int as day_ago,
         1 + floor(random() * 20)::int as who,
         random() as r1, random() as r2, random() as r3, random() as r4, random() as r5, random() as r6
  from areas as a
  cross join lateral generate_series(1, a.n)
),
timed as (
  select lat + (r4 - 0.5) * 0.00016 as lat,
         lng + (r5 - 0.5) * 0.00016 as lng,
         who, profile,
         ((date_trunc('day', now() at time zone 'Asia/Kolkata')
           - make_interval(days => day_ago)
           + make_interval(
               hours => (case
                 when profile in ('evening', 'evening_weekend') then case when r1 < 0.7 then 18 + floor(r2 * 4) else 8 + floor(r2 * 14) end
                 when profile = 'office' then case when r1 < 0.75 then 9 + floor(r2 * 3) else 8 + floor(r2 * 12) end
                 else 8 + floor(r2 * 14) end)::int,
               mins => floor(r3 * 60)::int)
          ) at time zone 'Asia/Kolkata') as parked_at,
         make_interval(mins => (case when profile = 'office' then 240 + floor(r6 * 240) else 30 + floor(r6 * 120) end)::int) as dur
  from ev
)
insert into public.parking_events (user_id, location, accuracy_m, parked_at, left_at, confirmed, source)
select ('00000000-0000-4000-8000-0000000000' || lpad(who::text, 2, '0'))::uuid,
       extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography,
       8, parked_at, parked_at + dur, true, 'arrival'
from timed
where parked_at + dur < now() - interval '30 minutes'
  and not (profile = 'office' and extract(isodow from parked_at at time zone 'Asia/Kolkata') > 5);
