import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/auth-session';
import { requireAuthenticatedUser } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) {
    const resp = NextResponse.json({ user: null, error: auth.error }, { status: auth.status });
    if (auth.status === 401) {
      resp.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
    }
    return resp;
  }

  return NextResponse.json({ user: auth.user });
}
