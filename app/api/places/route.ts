import { badRequest, isResponse, parseLat, parseLng, serverError } from '@/lib/server/http';

// Photon (komoot) refuses requests that carry our site as referrer, so the browser can't call it directly.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const q = params.get('q')?.trim() ?? '';
    if (q.length < 1 || q.length > 200) return badRequest('q must be 1-200 characters');
    const lat = parseLat(params.get('lat')); if (isResponse(lat)) return lat;
    const lng = parseLng(params.get('lon')); if (isResponse(lng)) return lng;
    const limit = Math.min(Math.max(Number(params.get('limit')) || 5, 1), 10);

    const upstream = new URLSearchParams({ q, lat: String(lat), lon: String(lng), limit: String(limit) });
    const res = await fetch(`https://photon.komoot.io/api/?${upstream}`, {
      headers: { 'User-Agent': 'right-there-parking/0.1 (hackathon demo)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return Response.json({ error: 'Place search is unavailable. Try again.' }, { status: 502 });
    return Response.json(await res.json());
  } catch (error) { return serverError(error); }
}
