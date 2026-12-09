import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  getServerSession,
  sanitizeUser,
} from '@/lib/auth-session';

export const dynamic = 'force-dynamic';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ikklyhdpdyyewlcwkwjs.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export async function GET() {
  try {
    const session = getServerSession();
    if (!session) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    if (!SERVICE_KEY) {
      return NextResponse.json({ user: null }, { status: 500 });
    }

    const endpoint = `${SUPABASE_URL}/rest/v1/usuarios_sistema?id=eq.${encodeURIComponent(session.id)}&is_active=eq.true&select=*&limit=1`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      return NextResponse.json({ user: null }, { status: 500 });
    }

    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      const resp = NextResponse.json({ user: null }, { status: 401 });
      resp.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
      return resp;
    }

    return NextResponse.json({ user: sanitizeUser(data[0]) });
  } catch {
    return NextResponse.json({ user: null }, { status: 500 });
  }
}
