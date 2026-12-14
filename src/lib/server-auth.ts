import { UsuarioSistema, Rol, Zona } from '../types';
import { getServerSession, sanitizeUser } from './auth-session';
import { OFFICIAL_BARRIOS, OFFICIAL_JUNTAS, OFFICIAL_VEREDAS } from './territory-data';

export interface SupabaseServerConfig {
  url: string;
  serviceKey: string;
}

/**
 * Obtiene la configuración obligatoria de Supabase en servidor.
 * Nunca hace fallback a NEXT_PUBLIC_SUPABASE_ANON_KEY ni a valores hardcodeados.
 */
export function getSupabaseServerConfig(): SupabaseServerConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error('Configuración de servidor incompleta (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  }

  return { url: url.replace(/\/$/, ''), serviceKey };
}

export function getServiceHeaders(serviceKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

/**
 * Obtiene TODAS las filas de una tabla de Supabase paginando en bloques de 1000
 * para evitar el truncamiento por defecto de PostgREST al superar 1.000 registros (hasta 33.000+).
 */
export async function fetchAllSupabaseRows<T>(
  baseEndpoint: string,
  serviceKey: string,
  pageSize = 1000,
  maxPages = 60
): Promise<T[]> {
  const allRows: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const start = page * pageSize;
    const end = start + pageSize - 1;

    const res = await fetch(baseEndpoint, {
      method: 'GET',
      headers: getServiceHeaders(serviceKey, {
        Range: `${start}-${end}`,
        'Range-Unit': 'items',
        Prefer: 'count=exact',
      }),
      cache: 'no-store',
    });

    if (res.status === 416) {
      // Range Not Satisfiable: no hay más filas
      break;
    }

    if (!res.ok) {
      throw new Error(`Error consultando Supabase (HTTP ${res.status})`);
    }

    const chunk = (await res.json()) as T[];
    if (!Array.isArray(chunk) || chunk.length === 0) {
      break;
    }

    allRows.push(...chunk);

    if (chunk.length < pageSize) {
      break;
    }
  }

  return allRows;
}

export type AuthCheckResult =
  | { ok: true; user: UsuarioSistema; config: SupabaseServerConfig }
  | { ok: false; status: number; error: string };

/**
 * Valida la sesión HttpOnly del servidor y verifica en Supabase que el usuario siga activo,
 * devolviendo su rol y territorio reales desde la base de datos (nunca del cliente).
 */
export async function requireAuthenticatedUser(req?: Request): Promise<AuthCheckResult> {
  let config: SupabaseServerConfig;
  try {
    config = getSupabaseServerConfig();
  } catch (err: any) {
    return { ok: false, status: 500, error: err?.message || 'Configuración de servidor incompleta.' };
  }

  const session = await getServerSession(req);
  if (!session) {
    return { ok: false, status: 401, error: 'Sesión no válida o expirada. Inicia sesión nuevamente.' };
  }

  const endpoint = `${config.url}/rest/v1/usuarios_sistema?id=eq.${encodeURIComponent(session.id)}&is_active=eq.true&select=*&limit=1`;
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: getServiceHeaders(config.serviceKey),
    cache: 'no-store',
  });

  if (!res.ok) {
    return { ok: false, status: 500, error: 'Error validando la sesión en base de datos.' };
  }

  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, status: 401, error: 'Usuario inactivo o no autorizado.' };
  }

  const user = sanitizeUser(rows[0]) as UsuarioSistema;
  return { ok: true, user, config };
}

// ============================================================================
// REGLAS DE AUTORIZACIÓN PURAS (TESTEABLES EN UNIDAD)
// ============================================================================

export const WAR_ROOM_ROLES: Rol[] = ['gerente_general', 'coordinador', 'secretaria_general'];
export const USER_MANAGEMENT_ROLES: Rol[] = ['gerente_general', 'coordinador', 'secretaria_general', 'secretaria'];

export function isWarRoomRole(rol: Rol): boolean {
  return WAR_ROOM_ROLES.includes(rol);
}

export function canViewAllVoters(rol: Rol): boolean {
  return WAR_ROOM_ROLES.includes(rol);
}

export function canViewVoter(actor: Pick<UsuarioSistema, 'id' | 'rol' | 'junta_directiva_id'>, voter: { registrado_por?: string; junta_directiva_id?: number | null }): boolean {
  if (canViewAllVoters(actor.rol)) return true;
  if (actor.rol === 'secretaria') {
    return Boolean(actor.junta_directiva_id && Number(voter.junta_directiva_id) === Number(actor.junta_directiva_id));
  }
  return voter.registrado_por === actor.id;
}

export function canEditVoter(actor: Pick<UsuarioSistema, 'id' | 'rol'>, voter: { registrado_por?: string }): boolean {
  if (actor.rol === 'gerente_general') return true;
  // Un líder solo puede editar a los votantes que él mismo registró
  if (['lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial', 'lider_veredal'].includes(actor.rol)) {
    return voter.registrado_por === actor.id;
  }
  return false;
}

export function canDeleteVoter(actor: Pick<UsuarioSistema, 'rol'>): boolean {
  return actor.rol === 'gerente_general';
}

export interface VoterTerritoryInput {
  zona?: Zona | string | null;
  junta_directiva_id?: number | string | null;
  barrio_id?: number | string | null;
  vereda_id?: number | string | null;
}

/**
 * Valida que zona, junta, barrio y vereda existan en el catálogo oficial de Turbo
 * y correspondan estrictamente al territorio permitido para el rol autenticado.
 * Impide que un usuario cree o reasigne registros fuera de su territorio aunque sea el autor.
 */
export function validateVoterTerritory(
  actor: Pick<UsuarioSistema, 'rol' | 'zona' | 'junta_directiva_id' | 'barrio_id' | 'vereda_id'>,
  input: VoterTerritoryInput
): { allowed: boolean; reason?: string } {
  const zona = input.zona === 'rural' ? 'rural' : input.zona === 'urbano' ? 'urbano' : null;
  if (!zona) {
    return { allowed: false, reason: 'La zona territorial debe ser "urbano" o "rural".' };
  }

  const juntaId =
    input.junta_directiva_id !== undefined && input.junta_directiva_id !== null && input.junta_directiva_id !== ''
      ? Number(input.junta_directiva_id)
      : null;
  const barrioId =
    input.barrio_id !== undefined && input.barrio_id !== null && input.barrio_id !== ''
      ? Number(input.barrio_id)
      : null;
  const veredaId =
    input.vereda_id !== undefined && input.vereda_id !== null && input.vereda_id !== ''
      ? Number(input.vereda_id)
      : null;

  // Validar existencia y coherencia en catálogos oficiales si se enviaron IDs
  if (juntaId !== null && !OFFICIAL_JUNTAS.some((j) => j.id === juntaId)) {
    return { allowed: false, reason: 'La Junta Directiva indicada no es válida.' };
  }
  const barrioObj = barrioId !== null ? OFFICIAL_BARRIOS.find((b) => b.id === barrioId) : undefined;
  if (barrioId !== null && !barrioObj) {
    return { allowed: false, reason: 'El barrio indicado no pertenece al catálogo oficial de Turbo.' };
  }
  if (veredaId !== null && !OFFICIAL_VEREDAS.some((v) => v.id === veredaId)) {
    return { allowed: false, reason: 'La vereda indicada no pertenece al catálogo oficial de Turbo.' };
  }
  if (barrioObj && juntaId !== null && Number(barrioObj.junta_directiva_id) !== juntaId) {
    return {
      allowed: false,
      reason: 'El barrio seleccionado no corresponde a la Junta Directiva indicada en el catálogo oficial.',
    };
  }

  // Coherencia básica urbano vs rural
  if (zona === 'rural' && (barrioId !== null || juntaId !== null)) {
    return { allowed: false, reason: 'Un registro rural no puede tener barrio urbano ni junta urbana asignada.' };
  }
  if (zona === 'urbano' && veredaId !== null) {
    return { allowed: false, reason: 'Un registro urbano no puede tener vereda rural asignada.' };
  }

  // Roles de Sala de Mando pueden operar en cualquier territorio válido de Turbo
  if (isWarRoomRole(actor.rol)) {
    return { allowed: true };
  }

  // Secretaria de Equipo: requiere junta válida asignada y solo opera en su junta urbana
  if (actor.rol === 'secretaria') {
    const actorJuntaId = actor.junta_directiva_id != null ? Number(actor.junta_directiva_id) : null;
    if (actorJuntaId === null || !OFFICIAL_JUNTAS.some((j) => j.id === actorJuntaId)) {
      return {
        allowed: false,
        reason: 'Tu cuenta de secretaría no tiene una Junta Directiva válida asignada.',
      };
    }
    if (zona !== 'urbano' || juntaId !== actorJuntaId) {
      return {
        allowed: false,
        reason: 'Permiso denegado: Solo puedes registrar o editar simpatizantes dentro de tu propia Junta / Equipo Operativo.',
      };
    }
    if (barrioObj && Number(barrioObj.junta_directiva_id) !== actorJuntaId) {
      return {
        allowed: false,
        reason: 'Permiso denegado: El barrio seleccionado no pertenece a tu Junta / Equipo Operativo.',
      };
    }
    return { allowed: true };
  }

  // Líderes urbanos (Junta Directiva, Equipo Operativo, Barrial): fail-closed si falta junta (y barrio en barrial)
  if (
    actor.rol === 'lider_junta_directiva' ||
    actor.rol === 'lider_equipo_operativo' ||
    actor.rol === 'lider_barrial'
  ) {
    const actorJuntaId = actor.junta_directiva_id != null ? Number(actor.junta_directiva_id) : null;
    if (actorJuntaId === null || !OFFICIAL_JUNTAS.some((j) => j.id === actorJuntaId)) {
      return {
        allowed: false,
        reason: 'Permiso denegado: Tu cuenta de líder urbano no tiene una Junta Directiva válida asignada.',
      };
    }
    if (zona !== 'urbano') {
      return {
        allowed: false,
        reason: 'Permiso denegado: Tu rol urbano no puede registrar ni reasignar simpatizantes a zona rural.',
      };
    }
    if (juntaId !== actorJuntaId) {
      return {
        allowed: false,
        reason: 'Permiso denegado: Solo puedes registrar o editar simpatizantes en tu Junta Directiva asignada.',
      };
    }
    if (barrioObj && Number(barrioObj.junta_directiva_id) !== actorJuntaId) {
      return {
        allowed: false,
        reason: 'Permiso denegado: El barrio seleccionado pertenece a otra Junta Directiva.',
      };
    }

    if (actor.rol === 'lider_barrial') {
      const actorBarrioId = actor.barrio_id != null ? Number(actor.barrio_id) : null;
      const actorBarrioObj =
        actorBarrioId !== null ? OFFICIAL_BARRIOS.find((b) => b.id === actorBarrioId) : undefined;
      if (!actorBarrioObj || Number(actorBarrioObj.junta_directiva_id) !== actorJuntaId) {
        return {
          allowed: false,
          reason: 'Permiso denegado: Tu cuenta de líder barrial no tiene un barrio válido asignado.',
        };
      }
      if (barrioId !== actorBarrioId) {
        return {
          allowed: false,
          reason: 'Permiso denegado: Como líder barrial solo puedes registrar o editar simpatizantes de tu barrio asignado.',
        };
      }
    }

    return { allowed: true };
  }

  // Líder Veredal (zona rural): fail-closed si falta vereda válida asignada
  if (actor.rol === 'lider_veredal') {
    const actorVeredaId = actor.vereda_id != null ? Number(actor.vereda_id) : null;
    if (actorVeredaId === null || !OFFICIAL_VEREDAS.some((v) => v.id === actorVeredaId)) {
      return {
        allowed: false,
        reason: 'Permiso denegado: Tu cuenta de líder veredal no tiene una vereda válida asignada.',
      };
    }
    if (zona !== 'rural') {
      return {
        allowed: false,
        reason: 'Permiso denegado: Un líder veredal solo puede registrar o editar simpatizantes en zona rural.',
      };
    }
    if (veredaId !== actorVeredaId) {
      return {
        allowed: false,
        reason: 'Permiso denegado: Solo puedes registrar o editar simpatizantes en tu vereda asignada.',
      };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'Rol no autorizado para registrar o editar territorio.' };
}

export function canCreateUserWithRole(actor: Pick<UsuarioSistema, 'rol' | 'junta_directiva_id'>, targetRol: Rol, targetJuntaId?: number | null): { allowed: boolean; reason?: string } {
  if (!USER_MANAGEMENT_ROLES.includes(actor.rol)) {
    return { allowed: false, reason: 'Tu rol no tiene permiso para crear usuarios del sistema.' };
  }
  // Restricción de negocio en servidor: ningún usuario (ni otro gerente_general) puede crear cuentas de Gerente General por API
  if (targetRol === 'gerente_general') {
    return {
      allowed: false,
      reason: 'Permiso denegado: La creación de cuentas de Gerente General está bloqueada en la API por política de seguridad.',
    };
  }
  if (actor.rol === 'secretaria') {
    const actorJuntaId = actor.junta_directiva_id != null ? Number(actor.junta_directiva_id) : null;
    if (actorJuntaId === null || !OFFICIAL_JUNTAS.some((j) => j.id === actorJuntaId)) {
      return {
        allowed: false,
        reason: 'Tu cuenta de secretaría no tiene una Junta Directiva válida asignada para crear líderes.',
      };
    }
    const allowedForSec: Rol[] = ['lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial'];
    if (!allowedForSec.includes(targetRol)) {
      return { allowed: false, reason: 'Una secretaria de equipo solo puede crear líderes de su junta/equipo.' };
    }
    if (targetJuntaId == null || Number(targetJuntaId) !== actorJuntaId) {
      return { allowed: false, reason: 'Solo puedes asignar líderes a tu propia Junta / Equipo Operativo.' };
    }
  }
  return { allowed: true };
}

export function canModifyUser(
  actor: Pick<UsuarioSistema, 'id' | 'rol' | 'junta_directiva_id'>,
  target: Pick<UsuarioSistema, 'id' | 'rol' | 'junta_directiva_id'>,
  changes: { is_active?: boolean; documento?: string; rol?: Rol; junta_directiva_id?: number | null; password?: string }
): { allowed: boolean; reason?: string } {
  if (!USER_MANAGEMENT_ROLES.includes(actor.rol)) {
    return { allowed: false, reason: 'No tienes permiso para modificar usuarios.' };
  }

  // Bloqueo absoluto de promoción a Gerente General por API (incluso por otro Gerente General)
  if (changes.rol === 'gerente_general' && target.rol !== 'gerente_general') {
    return {
      allowed: false,
      reason: 'Permiso denegado: No se permite promover cuentas al rol de Gerente General desde la API.',
    };
  }

  // Protección absoluta del Gerente General
  if (target.rol === 'gerente_general') {
    if (changes.is_active === false) {
      return { allowed: false, reason: 'Ningún usuario puede dar de baja al Gerente General.' };
    }
    if (actor.rol !== 'gerente_general') {
      return { allowed: false, reason: 'Solo el Gerente General puede modificar el perfil de un Gerente General.' };
    }
  }

  // Dar de baja o reactivar cuentas es exclusivo del Gerente General
  if (changes.is_active !== undefined && actor.rol !== 'gerente_general') {
    return {
      allowed: false,
      reason: 'Permiso denegado: Solo el Gerente General puede dar de baja o reactivar usuarios.',
    };
  }

  // Campos sensibles exclusivos del Gerente General
  const touchesSensitive =
    changes.documento !== undefined ||
    changes.rol !== undefined ||
    changes.junta_directiva_id !== undefined ||
    Boolean(changes.password);

  if (touchesSensitive && actor.rol !== 'gerente_general') {
    return { allowed: false, reason: 'Solo el Gerente General puede editar cédula, rol, junta o contraseña.' };
  }

  // Secretaria de junta no puede editar ni dar de baja a usuarios
  if (actor.rol === 'secretaria') {
    return {
      allowed: false,
      reason: 'Permiso denegado: Las secretarias de equipo no tienen permiso para editar usuarios.',
    };
  }

  // Secretaria General solo puede editar datos de contacto/perfil de secretarias de junta y líderes
  if (actor.rol === 'secretaria_general') {
    const editableBySecGen: Rol[] = [
      'secretaria',
      'lider_junta_directiva',
      'lider_equipo_operativo',
      'lider_barrial',
      'lider_veredal',
    ];
    if (!editableBySecGen.includes(target.rol)) {
      return {
        allowed: false,
        reason: 'Permiso denegado: Secretaría General solo puede editar datos de secretarias de equipo y líderes.',
      };
    }
  }

  return { allowed: true };
}
