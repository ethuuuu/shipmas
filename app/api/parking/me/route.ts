import type { ActiveParking } from '@/lib/types';
import { databaseError, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

export async function GET() {
  try {
    const supabase = await getServerSupabase();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const { data, error } = await supabase.rpc('my_active_parking');
    if (error) return databaseError(error);
    const row = data?.[0];
    const parking: ActiveParking | null = row ? { id: row.id, lat: row.lat, lng: row.lng, parkedAt: row.parked_at, confirmed: row.confirmed } : null;
    return Response.json(parking);
  } catch (error) { return serverError(error); }
}
