# Ethan's Half: Backend

Read [`PLAN.md`](PLAN.md) first. It has the contract (types, functions, endpoints) you must build to. Your files are listed in its section 3.

---

## Phase 0: Skeleton (do this first, Esther is waiting)

1. `npx create-next-app@latest . --ts --app --eslint --no-tailwind --src-dir=false --import-alias "@/*" --use-npm --yes`
   (Ask Esther before choosing a CSS approach. Tailwind is off by default here; she owns styling.)
2. Install: `@supabase/supabase-js`, `@supabase/ssr`, `maplibre-gl`.
   Add `maplibre-gl` now so Esther doesn't have to touch `package.json` on day one.
3. Create `lib/types.ts` exactly as in PLAN.md section 4.
4. Create `lib/mocks.ts`: fake `ActiveParking`, 5 `FreeSpot`s, and a `Guidance` for each mode, all around one demo point.
5. Create `lib/api.ts`: every function from PLAN.md, each returning mocks when `NEXT_PUBLIC_USE_MOCKS=1`. The real branches can `throw new Error('not built yet')` for now.
6. Create `.env.example` from PLAN.md, and `.env.local` with `NEXT_PUBLIC_USE_MOCKS=1`.
7. Stub every `app/api/**` route to return `501 { error: 'not built yet' }`.
8. Check `npm run build` passes, then merge to `main` and **tell Esther: "Skeleton is on main, pull and start."**

---

## Phase 1: Database + real endpoints

### Supabase setup
- Create the project (free plan). Turn on **Anonymous sign-ins** under Authentication.
- Enable the `postgis` extension.
- Keep every schema change as a migration in `supabase/migrations/`.

### Tables

**`trips`**: `id`, `user_id`, `origin geography(point)`, `destination geography(point)`, `started_at`, `ended_at`

**`parking_events`**: one row per time a car was parked
- `id`, `user_id`, `trip_id` (nullable)
- `location geography(point)`, `accuracy_m`
- `parked_at`, `left_at` (null = car still there)
- `confirmed boolean`
- `source`: `'arrival' | 'confirm_card' | 'shortcut'`

### Privacy and security (don't skip)
- Row-level security on both tables: users only ever read and write **their own** rows.
- Other users never see who parked where. Freed spots are exposed only through a `SECURITY DEFINER` SQL function that returns coordinates and times, with no `user_id`.
- Validate every API input: lat between -90 and 90, lng between -180 and 180, radius capped at 2000 m.

### Endpoint logic

| Endpoint | Logic |
|----------|-------|
| `POST /api/trips` | Look up the user's active parking (`left_at is null`). **Unconfirmed** → return `mustConfirm: parked_here`. **Confirmed and origin within 150 m** → set `left_at = now()` (spot is now free). **Confirmed but origin far away** → return `mustConfirm: moved_car`. Then insert the trip. |
| `POST /api/parking/confirm` | `parked_here` + yes → `confirmed = true`. `parked_here` + no → delete the row (bad guess). `moved_car` + yes → set `left_at = now()`. |
| `POST /api/parking/park` | Close any older active parking for this user, then insert. `confirmed = (confidence === 'high')`. |
| `GET /api/parking/me` | The user's active parking, or `null`. |
| `GET /api/spots/free` | Parking events where `left_at` is within the last **20 min**, within the radius, and **no newer parking within 15 m** (someone already took it). Ignore points with accuracy worse than 30 m. Newest first. |

**Checkpoint 1:** with mocks off, start trip → park → start trip from the same spot → the spot appears in `getFreeSpots` for a different anonymous user.

---

## Phase 2: Detector, guidance, demo data

### Detector (`lib/detection/detector.ts`)
A small state machine: `idle → driving → maybe_parked → parked`.
- Drop samples with accuracy worse than 50 m.
- If `speed` is null, work it out from the previous sample (distance / time).
- **Driving:** speed above 4.5 m/s (~16 km/h) for 30+ seconds → emit `driving_started`.
- **Parked:** after driving, speed below 1.5 m/s and staying within 40 m for 90+ seconds → emit `parked`.
  - `confidence: 'high'` if it's within 300 m of the trip destination, else `'low'` (the user gets the confirm card next trip).
- Write a test file with a few fake tracks: a normal drive, a red light (must **not** count as parked), and a GPS jump.

### Demo replay (`lib/detection/replay.ts`)
- `replayTrack(track, onSample, speedup)` feeds recorded samples on a timer.
- Record or hand-make one track in `lib/detection/demo-track.json` in the demo area: drive in, park, wait 2 minutes.

### Guidance (`lib/server/guidance.ts`, used by `GET /api/guidance`)
1. **Learned parking areas:** cluster past parking events with `ST_ClusterDBSCAN` (30 m, at least 3 points). Each cluster is a place where parking exists. That's how "everyone's saved spots" becomes a map of parking.
2. **How busy it is:** cars currently parked within 500 m of the destination, compared with the most ever parked there at once.
3. **Pick the mode:**
   - **early:** under 40% full → recommend areas **400–800 m away**, closest first. Message explains we're keeping close spots free for later.
   - **normal:** 40–85% → recommend the nearest free spots and areas.
   - **busy:** over 85% → recommend areas further out and say the close streets are full.
4. Walking time = straight-line distance × 1.3 ÷ 80 m/min. Good enough for a demo.

### Seed data (`supabase/seed.sql`)
A few hundred fake past parking events around the demo area at different times of day, so clusters and "how busy" have something to work with.

**Checkpoint 2:** the full demo in PLAN.md section 6 works on the Vercel URL.

---

## Phase 3: Stretch, hands-free detection

- Add a `shortcut_token` per user and `POST /api/shortcut/park?token=...` with `{ lat, lng }`.
- It saves a parking event with `source: 'shortcut'`, `confirmed: true`.
- Give Esther the exact steps for the iPhone Shortcut ("When CarPlay disconnects → Get current location → Get contents of URL") so she can build the setup screen.

---

## Things to tell Esther as you go
- When the skeleton is on `main` (Phase 0).
- Whenever `lib/types.ts` or `lib/api.ts` changes.
- When mocks can be turned off (Checkpoint 1).
- When the detector and replay are ready to wire up (Phase 2).
