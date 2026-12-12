import type { WalkRoute } from '@/lib/types';
import { isResponse, parseLat, parseLng, requireUser, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

// FOSSGIS's public OSRM has a real walking profile (router.project-osrm.org only routes cars).
const FOOT_ROUTER = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const WALK_M_PER_MIN = 80;

export async function GET(request: Request) {
  try {
    const supabase = await getServerSupabase();
    const user = await requireUser(supabase); if (isResponse(user)) return user;
    const params = new URL(request.url).searchParams;
    const fromLat = parseLat(params.get('fromLat')); if (isResponse(fromLat)) return fromLat;
    const fromLng = parseLng(params.get('fromLng')); if (isResponse(fromLng)) return fromLng;
    const toLat = parseLat(params.get('toLat')); if (isResponse(toLat)) return toLat;
    const toLng = parseLng(params.get('toLng')); if (isResponse(toLng)) return toLng;

    const res = await fetch(`${FOOT_ROUTER}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`, {
      headers: { 'User-Agent': 'right-there-parking/0.1 (hackathon demo)' },
      signal: AbortSignal.timeout(8000),
    });
    const data = res.ok ? await res.json() as { routes?: { distance: number; geometry: { coordinates: [number, number][] } }[] } : null;
    const route = data?.routes?.[0];
    if (!route) return Response.json({ error: 'No walking route found. Try again.' }, { status: 502 });
    const walk: WalkRoute = {
      coordinates: route.geometry.coordinates,
      meters: Math.round(route.distance),
      minutes: Math.max(1, Math.ceil(route.distance / WALK_M_PER_MIN)),
    };
    return Response.json(walk);
  } catch (error) { return serverError(error); }
}
