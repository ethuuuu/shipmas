import type { Zone } from '@/lib/types';
import { databaseError, isResponse, parseLat, parseLng, parseNumber, requireUser, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    const supabase = await getServerSupabase();
    const user = await requireUser(supabase); if (isResponse(user)) return user;
    const params = new URL(request.url).searchParams;
    const lat = parseLat(params.get('lat')); if (isResponse(lat)) return lat;
    const lng = parseLng(params.get('lng')); if (isResponse(lng)) return lng;
    const radius = parseNumber(params.get('radius') ?? 1500, 'radius'); if (isResponse(radius)) return radius;
    if (radius < 0) return Response.json({ error: 'radius must be non-negative' }, { status: 400 });
    const { data, error } = await supabase.rpc('zones_near', { p_lat: lat, p_lng: lng, p_radius_m: Math.min(radius, 2000) });
    if (error) return databaseError(error);
    return Response.json((data ?? []) as Zone[]);
  } catch (error) { return serverError(error); }
}
