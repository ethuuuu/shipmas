import type { DetectorEvent, LatLng, PositionSample } from '../types';

export const MAX_ACCURACY_M = 50;
export const DRIVING_SPEED = 4.5;
export const DRIVING_MIN_MS = 30_000;
export const STOP_SPEED = 1.5;
export const STOP_RADIUS_M = 40;
export const PARK_MIN_MS = 90_000;

const EARTH_RADIUS_M = 6_371_000;

function distance(a: LatLng, b: LatLng): number {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRadians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function createDetector(opts: { destination?: LatLng } = {}): {
  push(sample: PositionSample): DetectorEvent | null;
  readonly state: 'idle' | 'driving' | 'maybe_parked' | 'parked';
} {
  let state: 'idle' | 'driving' | 'maybe_parked' | 'parked' = 'idle';
  let previous: PositionSample | null = null;
  let driveStartedAt: number | null = null;
  let stopAnchor: PositionSample | null = null;
  let slowSamples: PositionSample[] = [];

  function accept(sample: PositionSample): { sample: PositionSample; speed: number } | null {
    if (sample.accuracy > MAX_ACCURACY_M) return null;
    let speed = sample.speed;
    if (speed === null || speed < 0) {
      if (!previous) {
        if (sample.accuracy <= MAX_ACCURACY_M) previous = sample;
        return null;
      }
      const dt = sample.timestamp - previous.timestamp;
      if (dt <= 0) return null;
      speed = distance(previous, sample) / (dt / 1000);
    }
    previous = sample;
    return { sample, speed };
  }

  function setDriveFrom(sample: PositionSample, speed: number): void {
    state = 'driving';
    driveStartedAt = speed > DRIVING_SPEED ? sample.timestamp : null;
    stopAnchor = null;
    slowSamples = [];
  }

  function finishParking(): DetectorEvent {
    const at = slowSamples.reduce((mean, sample, index) => ({
      lat: mean.lat + (sample.lat - mean.lat) / (index + 1),
      lng: mean.lng + (sample.lng - mean.lng) / (index + 1),
    }), { lat: 0, lng: 0 });
    state = 'parked';
    driveStartedAt = null;
    stopAnchor = null;
    slowSamples = [];
    return {
      type: 'parked',
      at,
      confidence: opts.destination && distance(opts.destination, at) <= 300 ? 'high' : 'low',
    };
  }

  return {
    get state() { return state; },
    push(input) {
      const accepted = accept(input);
      if (!accepted) return null;
      const { sample, speed } = accepted;

      if (state === 'parked') {
        if (speed > DRIVING_SPEED) {
          driveStartedAt ??= sample.timestamp;
          if (sample.timestamp - driveStartedAt >= DRIVING_MIN_MS) {
            state = 'driving';
            driveStartedAt = null;
            return { type: 'driving_started' };
          }
        } else {
          driveStartedAt = null;
        }
        return null;
      }

      if (state === 'idle') {
        if (speed > DRIVING_SPEED) {
          driveStartedAt ??= sample.timestamp;
          if (sample.timestamp - driveStartedAt >= DRIVING_MIN_MS) {
            state = 'driving';
            driveStartedAt = null;
            return { type: 'driving_started' };
          }
        } else {
          driveStartedAt = null;
        }
        return null;
      }

      if (state === 'driving') {
        if (speed < STOP_SPEED) {
          state = 'maybe_parked';
          stopAnchor = sample;
          slowSamples = [sample];
          return null;
        }
        return null;
      }

      if (!stopAnchor || distance(stopAnchor, sample) > STOP_RADIUS_M || speed > DRIVING_SPEED) {
        setDriveFrom(sample, speed);
        return null;
      }

      if (speed < STOP_SPEED) {
        slowSamples.push(sample);
        if (sample.timestamp - stopAnchor.timestamp >= PARK_MIN_MS) return finishParking();
      } else {
        setDriveFrom(sample, speed);
      }
      return null;
    },
  };
}
