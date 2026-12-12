import { databaseError, isResponse, parseBoolean, parseUuid, serverError } from '@/lib/server/http';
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
    const parkingId = parseUuid(values.parkingId, 'parkingId'); if (isResponse(parkingId)) return parkingId;
    const answer = parseBoolean(values.answer, 'answer'); if (isResponse(answer)) return answer;
    const { data: row, error } = await supabase.from('parking_events').select('id,confirmed,left_at').eq('id', parkingId).eq('user_id', auth.user.id).maybeSingle();
    if (error) return databaseError(error);
    if (!row) return Response.json({ error: 'Parking event not found' }, { status: 404 });
    if (!row.confirmed) {
      if (answer) {
        const result = await supabase.from('parking_events').update({ confirmed: true }).eq('id', parkingId).eq('user_id', auth.user.id);
        if (result.error) return databaseError(result.error);
      } else {
        const result = await supabase.from('parking_events').delete().eq('id', parkingId).eq('user_id', auth.user.id);
        if (result.error) return databaseError(result.error);
      }
    } else if (answer && !row.left_at) {
      const result = await supabase.from('parking_events').update({ left_at: new Date().toISOString() }).eq('id', parkingId).eq('user_id', auth.user.id);
      if (result.error) return databaseError(result.error);
    }
    return Response.json({ ok: true });
  } catch (error) { return serverError(error); }
}
