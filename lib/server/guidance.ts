import type { Guidance, Recommendation } from '../types';

export type GuidanceData = {
  live: number; peak: number; typical_at: number; arrival_hour: number; peak_hour: number | null;
  areas: { lat: number; lng: number; distance_m: number; events: number }[];
  free: { lat: number; lng: number; distance_m: number; age_minutes: number }[];
};

function walkMinutes(distanceM: number): number {
  return Math.max(1, Math.ceil(distanceM * 1.3 / 80));
}

function fmt(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h < 12 ? 'am' : 'pm';
  const display = h % 12 || 12;
  return `${display}${suffix}`;
}

function freeRecommendation(spot: GuidanceData['free'][number]): Recommendation {
  return {
    lat: spot.lat,
    lng: spot.lng,
    walkMinutes: walkMinutes(spot.distance_m),
    kind: 'free_spot',
    reason: spot.age_minutes === 0 ? 'Freed just now' : `Freed ${spot.age_minutes} min ago`,
  };
}

function areaRecommendation(area: GuidanceData['areas'][number], early: boolean): Recommendation {
  const walk = walkMinutes(area.distance_m);
  return {
    lat: area.lat,
    lng: area.lng,
    walkMinutes: walk,
    kind: 'parking_area',
    reason: `People often park here${early ? ` · ${walk} min walk keeps the close spots free` : ''}`,
  };
}

function nearest<T extends { distance_m: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.distance_m - b.distance_m);
}

export function decideGuidance(d: GuidanceData): Guidance {
  if (d.peak === 0 && d.areas.length === 0) {
    return {
      mode: 'normal',
      message: 'No parking history here yet. Showing spots people just left.',
      recommendations: nearest(d.free).slice(0, 3).map(freeRecommendation),
    };
  }

  const ratio = Math.max(d.live, d.typical_at) / Math.max(d.peak, 1);
  if (ratio < 0.4) {
    const areas = nearest(d.areas.filter((area) => area.distance_m >= 400 && area.distance_m <= 800));
    const free = nearest(d.free.filter((spot) => spot.distance_m >= 400 && spot.distance_m <= 800));
    let selections: ({ type: 'area'; item: GuidanceData['areas'][number] } | { type: 'free'; item: GuidanceData['free'][number] })[] = [
      ...areas.map((item) => ({ type: 'area' as const, item })),
      ...free.map((item) => ({ type: 'free' as const, item })),
    ];
    if (!selections.length) {
      selections = nearest(d.areas.filter((area) => area.distance_m > 400))
        .map((item) => ({ type: 'area' as const, item }));
    }
    return {
      mode: 'early',
      message: d.peak_hour !== null && d.peak_hour > d.arrival_hour
        ? `You're early: park a few minutes out to keep the close streets free for the ${fmt(d.peak_hour)} rush.`
        : "It's quiet now: park a few minutes out to keep the close streets free for later.",
      recommendations: selections.slice(0, 3).map(({ type, item }) => type === 'area'
        ? areaRecommendation(item, true)
        : freeRecommendation(item)),
    };
  }

  if (ratio <= 0.85) {
    const free = nearest(d.free.filter((spot) => spot.distance_m <= 500));
    const areas = nearest(d.areas.filter((area) => area.distance_m <= 500));
    return {
      mode: 'normal',
      message: free.length ? 'Spots are opening up near your destination.' : 'Parking near your destination is moderately busy.',
      recommendations: [
        ...free.map(freeRecommendation),
        ...areas.map((area) => areaRecommendation(area, false)),
      ].slice(0, 3),
    };
  }

  const luckyFree = nearest(d.free.filter((spot) => spot.distance_m <= 300));
  const areas = nearest(d.areas.filter((area) => area.distance_m >= 500 && area.distance_m <= 1200));
  return {
    mode: 'busy',
    message: 'Streets near your destination are full. Park further out and walk.',
    recommendations: [
      ...luckyFree.map(freeRecommendation),
      ...areas.map((area) => areaRecommendation(area, false)),
    ].slice(0, 3),
  };
}
