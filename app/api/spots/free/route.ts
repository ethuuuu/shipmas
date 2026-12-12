import type { FreeSpot } from '@/lib/types';
import { databaseError, isResponse, parseLat, parseLng, parseNumber, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    const supabase = await getServerSupabase();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const params = new URL(request.url).searchParams;
    const lat = parseLat(params.get('lat')); if (isResponse(lat)) return lat;
    const lng = parseLng(params.get('lng')); if (isResponse(lng)) return lng;
    const radius = parseNumber(params.get('radius'), 'radius'); if (isResponse(radius)) return radius;
    if (radius < 0) return Response.json({ error: 'radius must be non-negative' }, { status: 400 });
    const { data, error } = await supabase.rpc('free_spots', { p_lat: lat, p_lng: lng, p_radius_m: Math.min(radius, 2000) });
    if (error) return databaseError(error);
    const spots: FreeSpot[] = ((data ?? []) as { id: string; lat: number; lng: number; freed_at: string; age_minutes: number }[]).map((row) => ({ id: row.id, lat: row.lat, lng: row.lng, freedAt: row.freed_at, ageMinutes: row.age_minutes }));
    return Response.json(spots);
  } catch (error) { return serverError(error); }
}
