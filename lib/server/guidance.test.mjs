import test from 'node:test';
import assert from 'node:assert/strict';
import { decideGuidance } from './guidance.ts';

const base = {
  live: 0, peak: 10, typical_at: 0, arrival_hour: 8, peak_hour: 9,
  areas: [], free: [],
};
const area = (distance_m, lat = distance_m) => ({ lat, lng: 2, distance_m, events: 4 });
const free = (distance_m, age_minutes = 0, lat = distance_m) => ({ lat, lng: 3, distance_m, age_minutes });

test('no history returns normal and up to three nearest free spots', () => {
  const result = decideGuidance({ ...base, peak: 0, areas: [], free: [free(300), free(100), free(200), free(50)] });
  assert.equal(result.mode, 'normal');
  assert.equal(result.message, 'No parking history here yet. Showing spots people just left.');
  assert.deepEqual(result.recommendations.map((r) => r.lat), [50, 100, 200]);
});

test('early mode filters to 400–800 m, sorts by distance and caps at three', () => {
  const result = decideGuidance({ ...base, areas: [area(900), area(700), area(450), area(500), area(600)], free: [free(400)] });
  assert.equal(result.mode, 'early');
  assert.deepEqual(result.recommendations.map((r) => r.lat), [450, 500, 600]);
  assert.match(result.message, /9am rush/);
  assert.equal(result.recommendations[0].walkMinutes, Math.ceil(450 * 1.3 / 80));
  assert.match(result.recommendations[0].reason, /keeps the close spots free/);
});

test('early fallback recommends areas beyond 400 m if band has none', () => {
  const result = decideGuidance({ ...base, areas: [area(300), area(900), area(6000)] });
  assert.deepEqual(result.recommendations.map((r) => r.lat), [900, 6000]);
});

test('normal mode prioritizes nearby free spots then nearby areas', () => {
  const result = decideGuidance({ ...base, live: 5, areas: [area(200), area(700)], free: [free(500, 5), free(100, 0)] });
  assert.equal(result.mode, 'normal');
  assert.deepEqual(result.recommendations.map((r) => r.kind), ['free_spot', 'free_spot', 'parking_area']);
  assert.equal(result.recommendations[0].reason, 'Freed just now');
  assert.equal(result.message, 'Spots are opening up near your destination.');
});

test('busy mode puts a nearby lucky free spot first and limits output', () => {
  const result = decideGuidance({ ...base, live: 9, areas: [area(700), area(550), area(1300), area(500)], free: [free(301), free(100)] });
  assert.equal(result.mode, 'busy');
  assert.deepEqual(result.recommendations.map((r) => r.lat), [100, 500, 550]);
});

test('formats rush hour labels for midnight, morning, noon and evening', () => {
  const messageAt = (hour) => decideGuidance({ ...base, arrival_hour: hour === 0 ? -1 : 8, peak_hour: hour }).message;
  assert.match(messageAt(0), /12am rush/);
  assert.match(messageAt(9), /9am rush/);
  assert.match(messageAt(12), /12pm rush/);
  assert.match(messageAt(18), /6pm rush/);
});
