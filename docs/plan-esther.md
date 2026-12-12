# Esther's Half: Frontend

Read [`PLAN.md`](PLAN.md) first. It has the contract (types, functions, endpoints) you build against. Your files are listed in its section 3.

**Golden rule:** only talk to the backend through functions in `lib/api.ts`. Keep `NEXT_PUBLIC_USE_MOCKS=1` in `.env.local` until Ethan says the real backend is ready. You never have to wait on him.

---

## Phase 0: While Ethan builds the skeleton

- Read PLAN.md and this file.
- Sketch the screens below and decide the styling approach (plain CSS, CSS modules, Tailwind…). Tell Ethan your choice before he scaffolds, since it affects setup.
- When Ethan says "skeleton is on main": `git pull`, then branch `esther/<feature>`.

---

## Phase 1: Screens (all on mocks)

### 1. Location permission
- On first load, explain why we need location in one line, then call `navigator.geolocation.getCurrentPosition` to trigger the browser prompt.
- Check `navigator.permissions.query({ name: 'geolocation' })` on every load:
  - `prompt` → show the explainer + button again.
  - `denied` → show a full-screen message with steps to turn it back on in browser settings. The app is useless without location, so don't let them past.
- Call `ensureSession()` once on load too.

### 2. Map screen (home)
- MapLibre map centred on the user, using OpenFreeMap tiles (style URL `https://tiles.openfreemap.org/styles/liberty`).
- Blue dot for the user.
- Free spots from `getFreeSpots(center, 800)` as markers. Fade older ones using `ageMinutes`. Refresh every 30 s.
- "Where's my car?" button → `getMyParking()` → fly to it.

### 3. Destination search
- Search box using Photon: `https://photon.komoot.io/api/?q=<text>&lat=<lat>&lon=<lng>&limit=5`.
- Wait ~300 ms after typing stops before searching.
- Picking a result → guidance screen.

### 4. Guidance screen
- `getGuidance(destination)` → show `message` at the top, then `recommendations` on the map and in a list (walk minutes + reason).
- Show the mode clearly: early / normal / busy.
- "Navigate" button on each recommendation → starts the trip to that spot.

### 5. Start trip + the blocking card
- `startTrip(origin, destination)`.
- **If `mustConfirm` comes back, show a full-screen card the user can't dismiss:**
  - `parked_here`: "Did you park here?" + small map of the spot + **Yes / No**
  - `moved_car`: "Did you move your car from here?" + **Yes / No**
- Answer → `confirmParking(id, answer)` → then continue to navigation. One tap, no typing.

### 6. Navigation screen
- Route line from OSRM: `https://router.project-osrm.org/route/v1/driving/<lng>,<lat>;<lng>,<lat>?overview=full&geometries=geojson`.
- Follow the user's position. Keep the screen on with the Wake Lock API (`navigator.wakeLock.request('screen')`) if the browser supports it.

**Checkpoint 1:** Ethan turns on the real backend; set `NEXT_PUBLIC_USE_MOCKS=0` and run the core loop together.

---

## Phase 2: Wire up the smart parts

### Detector
- During navigation, `navigator.geolocation.watchPosition` with `{ enableHighAccuracy: true }`.
- Turn each position into a `PositionSample` and call `detector.push(sample)`.
- On `parked` → call `park(event.at, event.confidence, tripId)` → show "Parked. We'll remember this." and drop a car icon.

### Demo mode
- If the URL has `?demo=1`, use `replayTrack(...)` from `lib/detection/replay.ts` instead of real GPS. Everything else stays the same.
- Show a small "DEMO" badge so judges know it's a replay.

**Checkpoint 2:** the demo in PLAN.md section 6 runs end to end on the Vercel URL.

---

## Phase 3: Polish + stretch

- Phone-sized layout first; big tap targets (drivers glance, they don't read).
- Loading and error states for every `lib/api.ts` call (it throws an `Error` with a message).
- **Stretch:** a "Hands-free mode" setup screen with step-by-step instructions for the iPhone Shortcut / Android routine. Ethan gives you the steps and the user's personal URL.

---

## Things to tell Ethan as you go
- Your styling choice (Phase 0).
- If you need a field or endpoint that isn't in PLAN.md. Ask, don't add a workaround.
- Any `lib/api.ts` function that behaves differently from PLAN.md.
