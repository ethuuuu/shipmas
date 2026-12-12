# Game Plan: Parking Finder

The shared plan for Ethan and Esther. Each person's half is in its own file:
- **Ethan (backend):** [`plan-ethan.md`](plan-ethan.md)
- **Esther (frontend):** [`plan-esther.md`](plan-esther.md)

This file is the **contract** between the two halves. If you need to change anything in it, follow Rule 4 in `AGENTS.md` (shared file: small change, its own commit, merged fast, partner told).

---

## 1. What we're building

A mobile web app that:
1. **Remembers where you parked, without you typing anything.** You navigate with our app. When you arrive and stop driving, we save the spot. When you start your next trip from there, we mark it free.
2. **Shows incoming drivers where spots just opened up**, so they don't hunt through every alley.
3. **Guides early arrivals to park further out**, leaving the close spots for the rush later and keeping nearby streets from clogging.

### The one rule users can't skip

Nobody enters data voluntarily. So the app collects it automatically, and when it can't, it **blocks the next trip** with a one-tap card ("Did you park here?" / "Did you move your car?"). No typing, ever.

### What a web app can't do (and how we cope)

- **No CarPlay / Android Auto events, no background location.** Detection only runs while the app is open, which it is during navigation.
- **Stretch goal:** an iPhone Shortcuts automation ("When CarPlay disconnects → send my location to our API") or an Android Bluetooth-disconnect routine. This gives real hands-free detection even with the app closed.

---

## 2. Stack

| Piece | Choice | Why |
|-------|--------|-----|
| App | Next.js (App Router) + TypeScript | One repo for frontend and API routes |
| Package manager | npm | Already installed, no setup |
| Database | Supabase (Postgres + PostGIS) | "Spots near me" is one SQL query with PostGIS |
| Login | Supabase **anonymous** sign-in | Zero friction, no sign-up form |
| Map | MapLibre GL JS + OpenFreeMap tiles | Free, no API key |
| Place search | Photon (komoot) geocoder | Free, autocomplete-friendly |
| Route line | OSRM public demo server | Free; fine for a demo, rate-limited |
| Hosting | Vercel | Link for judges, preview per branch |

---

## 3. Who owns which files

| Path | Owner |
|------|-------|
| `supabase/` (migrations, seed) | Ethan |
| `app/api/**` | Ethan |
| `lib/server/**`, `lib/supabase/**` | Ethan |
| `lib/detection/**` (park detector + demo replay) | Ethan |
| `lib/api.ts` (typed client + mocks), `lib/mocks.ts` | Ethan |
| `app/**` except `app/api/` | Esther |
| `components/**`, `app/globals.css`, `public/**` | Esther |
| **Shared:** `lib/types.ts`, `package.json`, lockfile, `app/layout.tsx`, `.env.example`, `next.config.*`, `docs/PLAN.md` | Both, per Rule 4 |

**Esther never calls `fetch('/api/...')` directly.** She imports functions from `lib/api.ts`. That way, if an endpoint changes, only Ethan's file changes.

---

## 4. The contract

### Shared types (`lib/types.ts`)

```ts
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
```

### Client functions (`lib/api.ts`)

| Function | Endpoint | What it does |
|----------|----------|--------------|
| `ensureSession()` | Supabase | Signs the user in anonymously if needed. Call once on app load. |
| `startTrip(origin, destination)` → `{ tripId, mustConfirm: MustConfirm \| null }` | `POST /api/trips` | Starts navigation. Frees the user's old spot if they're leaving from it. **If `mustConfirm` is set, the UI must block until `confirmParking` is called.** |
| `confirmParking(parkingId, answer: boolean)` | `POST /api/parking/confirm` | Answers the blocking card. |
| `park(at, confidence, tripId?)` → `ActiveParking` | `POST /api/parking/park` | Called when the detector emits `parked`. |
| `getMyParking()` → `ActiveParking \| null` | `GET /api/parking/me` | "Where's my car?" |
| `getFreeSpots(center, radiusM)` → `FreeSpot[]` | `GET /api/spots/free` | Recently freed spots near a point. |
| `getGuidance(destination, arriveAt?)` → `Guidance` | `GET /api/guidance` | Where this driver should park. |

All endpoints return JSON. Errors return `{ error: string }` with a 4xx/5xx status, and `lib/api.ts` throws an `Error` with that message.

### Mock mode

With `NEXT_PUBLIC_USE_MOCKS=1` in `.env.local`, every `lib/api.ts` function returns fake data from `lib/mocks.ts` instead of calling the server. **Esther builds against mocks from minute one** and never waits on the backend.

### Detector (`lib/detection/`)

```ts
const detector = createDetector();
const event = detector.push(sample);   // PositionSample → DetectorEvent | null
```

Pure TypeScript, no browser APIs. Esther feeds it from `navigator.geolocation.watchPosition`. For the demo, `replayTrack(track, onSample, speedup)` plays a recorded drive so we don't need a real car on stage.

### Environment variables (`.env.example`)

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_USE_MOCKS=1
```

---

## 5. Phases

Work in this order. **Don't start a phase until both people have merged the previous one** (the checkpoint).

### Phase 0: Skeleton (Ethan first, ~1 hour)
Ethan scaffolds the app and merges it, so Esther has something to build on. Esther sketches screens and reads this plan meanwhile.

**Checkpoint 0:** `main` has the Next.js app, `lib/types.ts`, `lib/api.ts` with mocks, and `.env.example`. `npm run dev` works with mocks. Esther pulls and branches.

### Phase 1: Core loop
- **Ethan:** Supabase project, tables, PostGIS, security rules, real endpoints.
- **Esther:** location permission flow, map screen, destination search, navigation screen, blocking confirm card, free-spots layer, all on mocks.

**Checkpoint 1:** turn mocks off. Start trip → arrive → park → start next trip → spot shows as free for a second user.

### Phase 2: Smart parts
- **Ethan:** detector state machine with tests, guidance algorithm, demo seed data, demo replay track.
- **Esther:** wire the detector to live GPS, guidance screen, "Where's my car?", `?demo=1` replay mode.

**Checkpoint 2:** full demo runs end to end on the deployed Vercel URL with `?demo=1`.

### Phase 3: Polish + stretch
- **Both:** fix bugs found running the demo, rehearse.
- **Stretch:** iPhone Shortcut / Android routine endpoint (Ethan) + setup instructions screen (Esther).

---

## 6. Demo script (what judges see)

1. Open the link on a phone. Location permission prompt.
2. Search a destination. The app says "You're early: park at X, 6 min walk, to keep Main St free for the 9am rush."
3. Replay a drive (`?demo=1`). On arrival the car icon drops: "Parked. We'll remember this."
4. On the first phone, start the next trip from the parked spot. The spot is freed automatically, and appears as free on a second phone's map.

---

## 7. Open questions (ask the humans, then fill in)

- Hackathon deadline and demo time: _not set yet_
- Demo area (city/streets) for seed data and the replay track: _not set yet_
