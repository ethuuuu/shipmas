export type LatLng = { lat: number; lng: number };

export type ActiveParking = {
  id: string;
  lat: number;
  lng: number;
  parkedAt: string;          // ISO time
  confirmed: boolean;        // false = we guessed, user must confirm
};

export type FreeSpot = {
  id: string;
  lat: number;
  lng: number;
  freedAt: string;           // ISO time
  ageMinutes: number;        // older = less likely still free
};

export type Recommendation = {
  lat: number;
  lng: number;
  walkMinutes: number;       // to the destination
  kind: 'free_spot' | 'parking_area';
  reason: string;            // shown to the user as-is
};

export type Guidance = {
  mode: 'early' | 'normal' | 'busy';
  message: string;           // one line, shown to the user as-is
  recommendations: Recommendation[];
};

export type MustConfirm = {
  parking: ActiveParking;
  question: 'parked_here' | 'moved_car';
};

export type PositionSample = {
  lat: number;
  lng: number;
  speed: number | null;      // m/s from the browser, may be null
  accuracy: number;          // metres
  timestamp: number;         // ms
};

export type DetectorEvent =
  | { type: 'driving_started' }
  | { type: 'parked'; at: LatLng; confidence: 'high' | 'low' };

export type ZoneLevel = 'free' | 'filling' | 'packed';   // green / yellow / red

export type Zone = {
  id: string;
  level: ZoneLevel;
  occupancy: number;         // 0..1, how full it is now (or typically at this hour)
  center: LatLng;
  outline: [number, number][][]; // GeoJSON Polygon coordinates, [lng, lat] pairs, following the street
};

export type WalkRoute = {
  coordinates: [number, number][]; // GeoJSON LineString, [lng, lat] pairs
  meters: number;
  minutes: number;
};

export type Account = {
  isDemo: boolean;           // true = anonymous demo user, false = signed in with Google
  name: string | null;
  email: string | null;
};
