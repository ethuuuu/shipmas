-- Demo "live traffic": fake cars parked right now around Indiranagar 100 Feet Road, so the map shows
-- red (packed) and yellow (filling fast) zones. They leave by themselves within 2-3 hours: run this shortly before a demo.
-- Re-runnable: replaces earlier live demo cars. Uses the seed users from seed.sql (run that first).
delete from public.parking_events
where user_id::text like '00000000-0000-4000-8000-0000000000%' and left_at > now() - interval '5 minutes';

insert into public.parking_events (user_id, location, accuracy_m, parked_at, left_at, confirmed, source)
select ('00000000-0000-4000-8000-0000000000' || lpad((1 + floor(random() * 20))::int::text, 2, '0'))::uuid,
       extensions.st_translate(extensions.st_lineinterpolatepoint(extensions.st_geomfromtext(z.curb, 4326), random()), (random() - 0.5) * 0.00001, (random() - 0.5) * 0.00001)::extensions.geography,
       8,
       now() - make_interval(mins => (5 + floor(random() * 55))::int),
       now() + make_interval(mins => (120 + floor(random() * 60))::int),
       true, 'arrival'
-- Packed (8 cars) in the alleys next to the demo destination off 100 Feet Road, filling fast (3 cars) a block away; same curbs as seed.sql.
from (values
  (8, 'LINESTRING(77.641903 12.971274, 77.641906 12.971229, 77.641908 12.971184, 77.641911 12.971139, 77.641913 12.971094, 77.641916 12.971049, 77.641918 12.971004, 77.64192 12.970959, 77.641923 12.970914, 77.641925 12.970869, 77.641928 12.970825, 77.641931 12.97078, 77.641933 12.970735)'),
  (8, 'LINESTRING(77.641844 12.972396, 77.641846 12.972351, 77.641849 12.972306, 77.641851 12.972261, 77.641853 12.972216, 77.641855 12.972172, 77.641858 12.972127, 77.64186 12.972082, 77.641862 12.972037, 77.641865 12.971992, 77.641867 12.971947, 77.64187 12.971902, 77.641872 12.971857)'),
  (8, 'LINESTRING(77.642063 12.969152, 77.642064 12.969107, 77.642066 12.969062, 77.642067 12.969016, 77.642067 12.968971, 77.642067 12.968926, 77.642068 12.968881, 77.642068 12.968836, 77.642068 12.968791, 77.642069 12.968746, 77.642069 12.968701, 77.642069 12.968656, 77.64207 12.968611)'),
  (3, 'LINESTRING(77.641753 12.974462, 77.641752 12.974507, 77.64175 12.974552, 77.641748 12.974597, 77.641747 12.974642, 77.641745 12.974687, 77.641743 12.974732, 77.641742 12.974777, 77.64174 12.974822, 77.641738 12.974867, 77.641737 12.974912, 77.641735 12.974957, 77.641733 12.975001)'),
  (3, 'LINESTRING(77.642579 12.966012, 77.642533 12.966016, 77.642487 12.966021, 77.642441 12.966025, 77.642395 12.966029, 77.64235 12.966034, 77.642304 12.966038, 77.642258 12.966043, 77.642212 12.966047, 77.642166 12.966052, 77.64212 12.966056, 77.642074 12.966061, 77.642028 12.966065)'),
  (3, 'LINESTRING(77.644299 12.97086, 77.644345 12.970861, 77.644392 12.970862, 77.644438 12.970863, 77.644484 12.970864, 77.64453 12.970866, 77.644576 12.970867, 77.644622 12.970868, 77.644668 12.970869, 77.644715 12.970871, 77.644761 12.970872, 77.644807 12.970873, 77.644853 12.970874)')
) as z(cars, curb)
cross join lateral generate_series(1, z.cars);
