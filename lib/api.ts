// The only way the frontend talks to the backend. See docs/PLAN.md section 4.
import type { Account, ActiveParking, FreeSpot, Guidance, LatLng, MustConfirm, WalkRoute, Zone } from './types';
import { getSupabase } from './supabase/client';
import { mockFreeSpots, mockGuidance, mockParking, mockWalk, mockZones } from './mocks';

const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCKS === '1';

// ---------- mock state: lets the UI exercise the blocking confirm card once ----------
let mockActive: ActiveParking | null = mockParking;
const wait = <T,>(value: T) => new Promise<T>((r) => setTimeout(() => r(structuredClone(value)), 300));

// ---------- real requests ----------
async function request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? 'GET',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}
const qs = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][],
  ).toString();

// ---------- the contract ----------

/** Signs the user in anonymously if needed. Call once on app load. */
export async function ensureSession(): Promise<void> {
  if (USE_MOCKS) return;
  const supabase = getSupabase();
  const { data } = await supabase.auth.getSession();
  if (data.session) return;
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw new Error(error.message);
}

/** Starts navigation. If mustConfirm is set, block the UI until confirmParking is called. */
export async function startTrip(
  origin: LatLng,
  destination: LatLng,
): Promise<{ tripId: string; mustConfirm: MustConfirm | null }> {
  if (USE_MOCKS) {
    const mustConfirm = mockActive && !mockActive.confirmed
      ? { parking: mockActive, question: 'parked_here' as const }
      : null;
    return wait({ tripId: `mock-trip-${Date.now()}`, mustConfirm });
  }
  return request('/api/trips', { method: 'POST', body: { origin, destination } });
}

/** Answers the blocking card. */
export async function confirmParking(parkingId: string, answer: boolean): Promise<void> {
  if (USE_MOCKS) {
    if (mockActive?.id === parkingId) mockActive = answer ? { ...mockActive, confirmed: true } : null;
    return wait(undefined);
  }
  await request('/api/parking/confirm', { method: 'POST', body: { parkingId, answer } });
}

/** Called when the detector emits `parked`. */
export async function park(
  at: LatLng,
  confidence: 'high' | 'low',
  tripId?: string,
): Promise<ActiveParking> {
  if (USE_MOCKS) {
    mockActive = {
      id: `mock-parking-${Date.now()}`,
      ...at,
      parkedAt: new Date().toISOString(),
      confirmed: confidence === 'high',
    };
    return wait(mockActive);
  }
  return request('/api/parking/park', { method: 'POST', body: { ...at, confidence, tripId } });
}

/** "Where's my car?" */
export async function getMyParking(): Promise<ActiveParking | null> {
  if (USE_MOCKS) return wait(mockActive);
  return request('/api/parking/me');
}

/** Recently freed spots near a point. */
export async function getFreeSpots(center: LatLng, radiusM: number): Promise<FreeSpot[]> {
  if (USE_MOCKS) return wait(mockFreeSpots());
  return request(`/api/spots/free?${qs({ lat: center.lat, lng: center.lng, radius: radiusM })}`);
}

/** Where this driver should park. In mock mode the mode follows arrival hour: before 9 early, 9-16 normal, later busy. */
export async function getGuidance(destination: LatLng, arriveAt?: Date): Promise<Guidance> {
  if (USE_MOCKS) {
    const h = (arriveAt ?? new Date()).getHours();
    return wait(mockGuidance[h < 9 ? 'early' : h < 17 ? 'normal' : 'busy']);
  }
  return request(
    `/api/guidance?${qs({ lat: destination.lat, lng: destination.lng, arriveAt: arriveAt?.toISOString() })}`,
  );
}

/** Colored parking zones (green free, yellow filling fast, red packed) near a point. */
export async function getZones(center: LatLng, radiusM: number): Promise<Zone[]> {
  if (USE_MOCKS) return wait(mockZones());
  return request(`/api/zones?${qs({ lat: center.lat, lng: center.lng, radius: radiusM })}`);
}

/** Walking route from where the car is (or will be) parked to the destination. */
export async function getWalkRoute(from: LatLng, to: LatLng): Promise<WalkRoute> {
  if (USE_MOCKS) return wait(mockWalk(from, to));
  return request(`/api/walk?${qs({ fromLat: from.lat, fromLng: from.lng, toLat: to.lat, toLng: to.lng })}`);
}

/** Who is using the app: the anonymous demo user, or a Google account. */
export async function getAccount(): Promise<Account> {
  if (USE_MOCKS) return { isDemo: true, name: null, email: null };
  const { data } = await getSupabase().auth.getUser();
  const user = data.user;
  if (!user || user.is_anonymous) return { isDemo: true, name: null, email: null };
  return { isDemo: false, name: (user.user_metadata?.full_name as string | undefined) ?? null, email: user.email ?? null };
}

/** Upgrades the demo user to a Google account, keeping their parking history. Redirects away to Google. */
export async function signInWithGoogle(): Promise<void> {
  if (USE_MOCKS) throw new Error('Google sign-in is off in mock mode');
  const supabase = getSupabase();
  const redirectTo = `${window.location.origin}/auth/callback`;
  const { data } = await supabase.auth.getUser();
  // Linking keeps the anonymous user's id (and history); a Google account already used elsewhere can't be linked, so sign into it instead.
  const linked = data.user?.is_anonymous ? await supabase.auth.linkIdentity({ provider: 'google', options: { redirectTo } }) : null;
  if (linked && !linked.error) return;
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
  if (error) throw new Error(error.message);
}

/** Signs out of Google and goes back to a fresh demo user. */
export async function signOut(): Promise<void> {
  if (USE_MOCKS) return;
  await getSupabase().auth.signOut();
  await ensureSession();
}
