import type { ActiveParking, FreeSpot, Guidance, LatLng } from './types';

// shortcut: placeholder city until the demo area is chosen (PLAN.md section 7), then move it there.
export const DEMO_CENTER: LatLng = { lat: 37.788, lng: -122.4075 };

const at = (dLat: number, dLng: number): LatLng => ({
  lat: DEMO_CENTER.lat + dLat,
  lng: DEMO_CENTER.lng + dLng,
});
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

export const mockParking: ActiveParking = {
  id: 'mock-parking-1',
  ...at(0.0012, -0.0018),
  parkedAt: minutesAgo(45),
  confirmed: false,
};

export const mockFreeSpots = (): FreeSpot[] =>
  [
    [0.0008, 0.0011, 1],
    [-0.0014, 0.0006, 4],
    [0.0021, -0.0009, 7],
    [-0.0006, -0.0023, 12],
    [0.0017, 0.0026, 18],
  ].map(([dLat, dLng, age], i) => ({
    id: `mock-spot-${i + 1}`,
    ...at(dLat, dLng),
    freedAt: minutesAgo(age),
    ageMinutes: age,
  }));

export const mockGuidance: Record<Guidance['mode'], Guidance> = {
  early: {
    mode: 'early',
    message: "You're early: park a few minutes out to keep the close streets free for the rush.",
    recommendations: [
      { ...at(0.005, 0.002), walkMinutes: 7, kind: 'parking_area', reason: 'Quiet street, usually empty until 10am' },
      { ...at(-0.004, 0.004), walkMinutes: 8, kind: 'parking_area', reason: 'Large area, rarely full' },
    ],
  },
  normal: {
    mode: 'normal',
    message: 'Spots are opening up near your destination.',
    recommendations: [
      { ...at(0.0008, 0.0011), walkMinutes: 2, kind: 'free_spot', reason: 'Freed 1 min ago' },
      { ...at(-0.0014, 0.0006), walkMinutes: 3, kind: 'free_spot', reason: 'Freed 4 min ago' },
      { ...at(0.002, 0.003), walkMinutes: 4, kind: 'parking_area', reason: 'People often park here' },
    ],
  },
  busy: {
    mode: 'busy',
    message: 'Streets near your destination are full. Park further out and walk.',
    recommendations: [
      { ...at(0.007, -0.003), walkMinutes: 10, kind: 'parking_area', reason: 'Usually has space at this time' },
    ],
  },
};
