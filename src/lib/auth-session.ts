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

/**
 * Obtiene el secreto de firma HMAC exclusivamente desde AUTH_SESSION_SECRET (>= 32 caracteres).
 * Falla de forma segura si falta o es débil (nunca usa secretos predecibles ni reutiliza SUPABASE_SERVICE_ROLE_KEY).
 */
export function getSigningSecret(): string {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new Error(
      'Falta configuración de seguridad obligatoria: AUTH_SESSION_SECRET debe tener al menos 32 caracteres.'
    );
  }
  return secret;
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

  let secret: string;
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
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

function extractCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(trimmed.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

/**
 * Lee y verifica la cookie de sesión actual en rutas del servidor (Next.js App Router).
 * Acepta opcionalmente el objeto Request para validar el header Cookie directamente.
 */
export async function getServerSession(req?: Request): Promise<SessionPayload | null> {
  const headerToken = extractCookieValue(req?.headers.get('cookie'), SESSION_COOKIE_NAME);
  if (headerToken) {
    return verifySessionToken(headerToken);
  }
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionToken(token);
  } catch {
    return null;
  }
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
