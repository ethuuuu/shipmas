import { decideGuidance, type GuidanceData } from '@/lib/server/guidance';
import { databaseError, isResponse, parseLat, parseLng, serverError } from '@/lib/server/http';
import { getServerSupabase } from '@/lib/supabase/server';

export async function GET(request: Request) {
  try {
    const supabase = await getServerSupabase();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const params = new URL(request.url).searchParams;
    const lat = parseLat(params.get('lat')); if (isResponse(lat)) return lat;
    const lng = parseLng(params.get('lng')); if (isResponse(lng)) return lng;
    const arriveAt = params.get('arriveAt');
    const at = arriveAt === null ? new Date() : new Date(arriveAt);
    if (!Number.isFinite(at.getTime())) return Response.json({ error: 'arriveAt must be a valid ISO date' }, { status: 400 });
    const { data, error } = await supabase.rpc('guidance_data', {
      p_lat: lat,
      p_lng: lng,
      p_at: at.toISOString(),
    });
    if (error) return databaseError(error);
    return Response.json(decideGuidance(data as GuidanceData));
  } catch (error) { return serverError(error); }
}
