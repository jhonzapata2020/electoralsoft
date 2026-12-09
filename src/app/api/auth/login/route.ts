import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
  sanitizeUser,
  getSessionCookieOptions,
} from '@/lib/auth-session';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ikklyhdpdyyewlcwkwjs.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export async function POST(req: Request) {
  try {
    const { documento, password } = await req.json();

    const docClean = (documento || '').toString().trim();
    const passClean = (password || '').toString().trim();

    if (!docClean || !passClean) {
      return NextResponse.json(
        { error: 'Por favor ingresa tu cédula y tu contraseña.' },
        { status: 400 }
      );
    }

    if (!SERVICE_KEY) {
      return NextResponse.json(
        { error: 'Configuración de servidor incompleta (SUPABASE_SERVICE_ROLE_KEY).' },
        { status: 500 }
      );
    }

    const endpoint = `${SUPABASE_URL}/rest/v1/usuarios_sistema?documento=eq.${encodeURIComponent(docClean)}&is_active=eq.true&select=*`;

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
      return NextResponse.json(
        { error: 'Error de conexión con la base de datos.' },
        { status: 500 }
      );
    }

    const data = await res.json();

    if (!Array.isArray(data) || data.length === 0) {
      return NextResponse.json(
        { error: 'Cédula no autorizada en el sistema. Contacta al coordinador.' },
        { status: 404 }
      );
    }

    const user = data[0];

    if (!user.password_hash || typeof user.password_hash !== 'string') {
      return NextResponse.json(
        { error: 'Usuario sin credencial encriptada. Ejecuta la migración de seguridad.' },
        { status: 401 }
      );
    }

    const isValid = await bcrypt.compare(passClean, user.password_hash);
    if (!isValid) {
      return NextResponse.json(
        { error: 'Contraseña incorrecta.' },
        { status: 401 }
      );
    }

    const token = signSessionToken({
      id: user.id,
      documento: user.documento,
      rol: user.rol,
      zona: user.zona,
    });

    const response = NextResponse.json({
      success: true,
      user: sanitizeUser(user),
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    return response;
  } catch (err: any) {
    console.error('Login API error', err);
    return NextResponse.json(
      { error: 'Error interno del servidor.' },
      { status: 500 }
    );
  }
}
