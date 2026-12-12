import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase/server';

// Google sends the user back here after sign-in; swap the one-time code for a session cookie, then go home.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const supabase = await getServerSupabase();
  const home = (error?: string) => NextResponse.redirect(new URL(error ? `/?auth_error=${encodeURIComponent(error)}` : '/', url.origin));

  const code = url.searchParams.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return home(error?.message);
  }

  // Linking the demo user to Google fails when that Google account already has its own user (e.g. signed in on another phone):
  // sign into that account instead.
  const failure = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (failure && /already|exists|linked/i.test(failure)) {
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${url.origin}/auth/callback` } });
    if (!error && data.url) return NextResponse.redirect(data.url);
    return home(error?.message ?? failure);
  }
  return home(failure ?? undefined);
}
