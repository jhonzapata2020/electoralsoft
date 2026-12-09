import crypto from 'crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'psp_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 días

export interface SessionPayload {
  id: string;
  documento: string;
  rol: string;
  zona: string;
  exp: number;
}

function getSigningSecret(): string {
  return (
    process.env.AUTH_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'psp_electoral_fallback_dev_secret'
  );
}

/**
 * Firma un payload de sesión con HMAC-SHA256 para guardarlo en cookie HttpOnly.
 */
export function signSessionToken(user: {
  id: string;
  documento: string;
  rol: string;
  zona: string;
}): string {
  const payload: SessionPayload = {
    id: user.id,
    documento: user.documento,
    rol: user.rol,
    zona: user.zona,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verifica firma HMAC y expiración de un token de sesión.
 */
export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token || !token.includes('.')) return null;

  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed?.id || !parsed?.documento || !parsed?.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Lee y verifica la cookie de sesión actual en rutas del servidor (Next.js App Router).
 */
export function getServerSession(): SessionPayload | null {
  const cookieStore = cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

/**
 * Elimina campos sensibles antes de devolver el usuario al cliente.
 */
export function sanitizeUser<T extends Record<string, any>>(user: T): Omit<T, 'password_hash'> {
  if (!user) return user;
  const { password_hash: _removed, ...publicUser } = user;
  return publicUser;
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  };
}
