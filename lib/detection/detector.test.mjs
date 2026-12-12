import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetector } from './detector.ts';

const origin = { lat: 37, lng: -122 };
const metersLng = (meters) => meters / (111_320 * Math.cos(origin.lat * Math.PI / 180));
const sample = (t, x, speed, accuracy = 5) => ({
  lat: origin.lat,
  lng: origin.lng + metersLng(x),
  speed,
  accuracy,
  timestamp: t * 1000,
});
function driveThenStop(detector, stopDuration = 120, speed = 8) {
  const events = [];
  for (let t = 0; t <= 40; t++) {
    const event = detector.push(sample(t, t * 6, speed));
    if (event) events.push(event);
  }
  for (let t = 41; t <= 40 + stopDuration; t++) {
    const event = detector.push(sample(t, 240, 0));
    if (event) events.push(event);
  }
  return events;
}

test('starts driving once and parks with high confidence near destination', () => {
  const destination = { lat: origin.lat, lng: origin.lng + metersLng(240) };
  const detector = createDetector({ destination });
  const events = driveThenStop(detector);
  assert.equal(events.filter((event) => event.type === 'driving_started').length, 1);
  assert.equal(events.filter((event) => event.type === 'parked').length, 1);
  assert.equal(events.at(-1).confidence, 'high');
  assert.equal(detector.state, 'parked');
});

test('a 60 second red light does not produce a parked event', () => {
  const detector = createDetector();
  const events = [];
  for (let t = 0; t <= 40; t++) events.push(detector.push(sample(t, t * 6, 8)));
  for (let t = 41; t <= 100; t++) events.push(detector.push(sample(t, 240, 0)));
  for (let t = 101; t <= 150; t++) events.push(detector.push(sample(t, 240 + (t - 100) * 6, 8)));
  assert.equal(events.filter((event) => event?.type === 'parked').length, 0);
  assert.equal(events.filter((event) => event?.type === 'driving_started').length, 1);
});

test('ignores a bad GPS jump while stopped', () => {
  const detector = createDetector();
  const events = [];
  for (let t = 0; t <= 40; t++) events.push(detector.push(sample(t, t * 6, 8)));
  for (let t = 41; t <= 160; t++) {
    const point = t === 90 ? sample(t, 10_000, 0, 200) : sample(t, 240, 0);
    events.push(detector.push(point));
  }
  assert.equal(events.filter((event) => event?.type === 'parked').length, 1);
});

test('reports low confidence when parked far from destination', () => {
  const detector = createDetector({ destination: { lat: origin.lat, lng: origin.lng } });
  const events = [];
  for (let t = 0; t <= 40; t++) {
    const event = detector.push(sample(t, t * 15, 8));
    if (event) events.push(event);
  }
  for (let t = 41; t <= 160; t++) {
    const event = detector.push(sample(t, 600, 0));
    if (event) events.push(event);
  }
  assert.equal(events.at(-1).confidence, 'low');
});

test('derives speed from positions when browser speed is null', () => {
  const detector = createDetector();
  const events = [];
  for (let t = 0; t <= 40; t++) events.push(detector.push(sample(t, t * 6, null)));
  for (let t = 41; t <= 160; t++) events.push(detector.push(sample(t, 240, null)));
  assert.equal(events.filter((event) => event?.type === 'driving_started').length, 1);
  assert.equal(events.filter((event) => event?.type === 'parked').length, 1);
});

test('walking speed alone never starts driving', () => {
  const detector = createDetector();
  const events = [];
  for (let t = 0; t <= 120; t++) events.push(detector.push(sample(t, t * 1.2, 1.2)));
  assert.equal(events.filter((event) => event?.type === 'driving_started').length, 0);
  assert.equal(detector.state, 'idle');
});
