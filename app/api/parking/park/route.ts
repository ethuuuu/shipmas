import type { ActiveParking } from '@/lib/types';
import { databaseError, isResponse, parseLat, parseLng, parseUuid, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

export async function POST(request: Request) {
  try {
    const supabase = await getServerSupabase();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    let body: unknown;
    try { body = await request.json(); } catch { return Response.json({ error: 'Invalid JSON body' }, { status: 400 }); }
    if (!body || typeof body !== 'object') return Response.json({ error: 'Body must be an object' }, { status: 400 });
    const values = body as Record<string, unknown>;
    const lat = parseLat(values.lat); if (isResponse(lat)) return lat;
    const lng = parseLng(values.lng); if (isResponse(lng)) return lng;
    if (values.confidence !== 'high' && values.confidence !== 'low') return Response.json({ error: 'confidence must be high or low' }, { status: 400 });
    let tripId: string | undefined;
    if (values.tripId !== undefined) { const parsed = parseUuid(values.tripId, 'tripId'); if (isResponse(parsed)) return parsed; tripId = parsed; }

    if (tripId) {
      const { data: trip, error } = await supabase.from('trips').select('id').eq('id', tripId).eq('user_id', auth.user.id).maybeSingle();
      if (error) return databaseError(error);
      if (!trip) return Response.json({ error: 'Trip not found' }, { status: 404 });
    }
    const timestamp = new Date().toISOString();
    const { error: closeError } = await supabase.from('parking_events').update({ left_at: timestamp }).eq('user_id', auth.user.id).is('left_at', null);
    if (closeError) return databaseError(closeError);
    const { data: inserted, error: insertError } = await supabase.from('parking_events').insert({
      ...(tripId ? { trip_id: tripId } : {}),
      location: `SRID=4326;POINT(${lng} ${lat})`,
      confirmed: values.confidence === 'high',
      source: 'arrival',
    }).select('id').single();
    if (insertError) return databaseError(insertError);
    if (tripId) {
      const { error } = await supabase.from('trips').update({ ended_at: timestamp }).eq('id', tripId).eq('user_id', auth.user.id);
      if (error) return databaseError(error);
    }
    const parking: ActiveParking = { id: inserted.id, lat, lng, parkedAt: timestamp, confirmed: values.confidence === 'high' };
    return Response.json(parking);
  } catch (error) { return serverError(error); }
}
