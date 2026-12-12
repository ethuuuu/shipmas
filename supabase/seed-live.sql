-- Demo "live traffic": fake cars parked right now around Indiranagar 100 Feet Road, so the map shows
-- red (packed) and yellow (filling fast) zones. They leave by themselves within 2-3 hours: run this shortly before a demo.
-- Re-runnable: replaces earlier live demo cars. Uses the seed users from seed.sql (run that first).
delete from public.parking_events
where user_id::text like '00000000-0000-4000-8000-0000000000%' and left_at > now() - interval '5 minutes';

insert into public.parking_events (user_id, location, accuracy_m, parked_at, left_at, confirmed, source)
select ('00000000-0000-4000-8000-0000000000' || lpad((1 + floor(random() * 20))::int::text, 2, '0'))::uuid,
       extensions.st_setsrid(extensions.st_makepoint(z.lng + (random() - 0.5) * 0.00016, z.lat + (random() - 0.5) * 0.00016), 4326)::extensions.geography,
       8,
       now() - make_interval(mins => (5 + floor(random() * 55))::int),
       now() + make_interval(mins => (120 + floor(random() * 60))::int),
       true, 'arrival'
from (values
  (12.970208, 77.641387, 8),  -- packed: next to the demo destination
  (12.971902, 77.641245, 8),  -- packed
  (12.968686, 77.641418, 8),  -- packed
  (12.974699, 77.640999, 3),  -- filling fast
  (12.966424, 77.642681, 3),  -- filling fast
  (12.970351, 77.644598, 3)   -- filling fast
) as z(lat, lng, cars)
cross join lateral generate_series(1, z.cars);
