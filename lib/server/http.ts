import type { SupabaseClient, User } from '@supabase/supabase-js';

export async function requireUser(supabase: SupabaseClient): Promise<User | Response> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  return data.user;
}

export function badRequest(msg: string) {
  return Response.json({ error: msg }, { status: 400 });
}

export function parseNumber(value: unknown, name: string): number | Response {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(number)) return badRequest(`${name} must be a finite number`);
  return number;
}

export function parseLat(value: unknown): number | Response {
  const number = parseNumber(value, 'lat');
  if (number instanceof Response) return number;
  return number >= -90 && number <= 90 ? number : badRequest('lat must be between -90 and 90');
}

export function parseLng(value: unknown): number | Response {
  const number = parseNumber(value, 'lng');
  if (number instanceof Response) return number;
  return number >= -180 && number <= 180 ? number : badRequest('lng must be between -180 and 180');
}

export function parseBoolean(value: unknown, name: string): boolean | Response {
  return typeof value === 'boolean' ? value : badRequest(`${name} must be a boolean`);
}

export function parseUuid(value: unknown, name: string): string | Response {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : badRequest(`${name} must be a UUID`);
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export function databaseError(error: { message: string }) {
  return Response.json({ error: error.message }, { status: 500 });
}

export function serverError(error: unknown) {
  return Response.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
}
