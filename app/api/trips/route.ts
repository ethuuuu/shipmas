import type { ActiveParking } from '@/lib/types';
import { databaseError, isResponse, parseLat, parseLng, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

type ParkingRow = { id: string; lat: number; lng: number; parked_at: string; confirmed: boolean };
const asParking = (row: ParkingRow): ActiveParking => ({ id: row.id, lat: row.lat, lng: row.lng, parkedAt: row.parked_at, confirmed: row.confirmed });

export async function POST(request: Request) {
  try {
    const supabase = await getServerSupabase();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    let body: unknown;
    try { body = await request.json(); } catch { return Response.json({ error: 'Invalid JSON body' }, { status: 400 }); }
    if (!body || typeof body !== 'object') return Response.json({ error: 'Body must be an object' }, { status: 400 });
    const { origin, destination } = body as Record<string, unknown>;
    if (!origin || typeof origin !== 'object' || !destination || typeof destination !== 'object') return Response.json({ error: 'origin and destination are required' }, { status: 400 });
    const o = origin as Record<string, unknown>;
    const d = destination as Record<string, unknown>;
    const originLat = parseLat(o.lat); if (isResponse(originLat)) return originLat;
    const originLng = parseLng(o.lng); if (isResponse(originLng)) return originLng;
    const destinationLat = parseLat(d.lat); if (isResponse(destinationLat)) return destinationLat;
    const destinationLng = parseLng(d.lng); if (isResponse(destinationLng)) return destinationLng;

    const { data: parkingRows, error: parkingError } = await supabase.rpc('my_active_parking');
    if (parkingError) return databaseError(parkingError);
    const active = (parkingRows as ParkingRow[] | null)?.[0];
    let mustConfirm = null as { parking: ActiveParking; question: 'parked_here' | 'moved_car' } | null;
    if (active && !active.confirmed) {
      mustConfirm = { parking: asParking(active), question: 'parked_here' };
    } else if (active?.confirmed) {
      const { data: distance, error: distanceError } = await supabase.rpc('active_parking_distance', { p_lat: originLat, p_lng: originLng });
      if (distanceError) return databaseError(distanceError);
      if (typeof distance === 'number' && distance <= 150) {
        const { error } = await supabase.from('parking_events').update({ left_at: new Date().toISOString() }).eq('id', active.id).eq('user_id', auth.user.id).is('left_at', null);
        if (error) return databaseError(error);
      } else {
        mustConfirm = { parking: asParking(active), question: 'moved_car' };
      }
    }

    const originEwkt = `SRID=4326;POINT(${originLng} ${originLat})`;
    const destinationEwkt = `SRID=4326;POINT(${destinationLng} ${destinationLat})`;
    const { data: trip, error: tripError } = await supabase.from('trips').insert({ origin: originEwkt, destination: destinationEwkt }).select('id').single();
    if (tripError) return databaseError(tripError);
    return Response.json({ tripId: trip.id, mustConfirm });
  } catch (error) { return serverError(error); }
}
