import { Votante, UsuarioSistema, JuntaDirectiva, Barrio, Corregimiento, Vereda } from '../types';
import {
  OFFICIAL_JUNTAS,
  OFFICIAL_BARRIOS,
  OFFICIAL_CORREGIMIENTOS,
  OFFICIAL_VEREDAS,
} from './territory-data';

export type QueuedVoter = Votante & {
  _owner_user_id?: string;
};

export type QueuedUser = UsuarioSistema & {
  _owner_user_id?: string;
};

/**
 * Separa pendientes propios del usuario activo de pendientes pertenecientes a otra cuenta.
 * Nunca descarta ni reasigna registros de otro usuario.
 */
export function partitionPendingByOwner<T extends { _owner_user_id?: string; registrado_por?: string }>(
  items: T[],
  activeUserId: string | null | undefined
): { own: T[]; foreign: T[] } {
  if (!activeUserId) {
    return { own: [], foreign: [...items] };
  }
  const own: T[] = [];
  const foreign: T[] = [];
  for (const item of items) {
    const ownerId = item._owner_user_id || item.registrado_por || '';
    if (ownerId && ownerId === activeUserId) {
      own.push(item);
    } else {
      foreign.push(item);
    }
  }
  return { own, foreign };
}

const STORAGE_KEYS = {
  CURRENT_USER: 'psp_current_user',
  VOTERS_CACHE: 'psp_voters_cache',
  VOTERS_CACHE_META: 'psp_voters_cache_meta',
  PENDING_VOTERS: 'psp_pending_voters',
  PENDING_USERS: 'psp_pending_users',
  JUNTAS: 'psp_territory_juntas',
  BARRIOS: 'psp_territory_barrios',
  CORREGIMIENTOS: 'psp_territory_corregimientos',
  VEREDAS: 'psp_territory_veredas',
};

// Retención máxima de caché local de simpatizantes en dispositivos compartidos (24 horas)
const VOTERS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// --- Manejo Seguro de LocalStorage ---
function getStorage<T>(key: string, defaultValue: T): T {
  if (typeof window === 'undefined') return defaultValue;
  try {
    const item = window.localStorage.getItem(key);
    return item ? JSON.parse(item) : defaultValue;
  } catch (err) {
    console.error(`Error reading ${key} from localStorage`, err);
    return defaultValue;
  }
}

function setStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Error saving ${key} to localStorage`, err);
  }
}

// --- Usuario Actual (Sesión Offline-Friendly) ---
export function setCurrentUser(user: UsuarioSistema | null): void {
  setStorage(STORAGE_KEYS.CURRENT_USER, user);
}

export function getCurrentUser(): UsuarioSistema | null {
  return getStorage<UsuarioSistema | null>(STORAGE_KEYS.CURRENT_USER, null);
}

// --- Precarga y Cache Territorial (Catálogo Oficial sin acceso directo desde navegador a Supabase) ---
export async function syncTerritoryCache(): Promise<{
  juntas: JuntaDirectiva[];
  barrios: Barrio[];
  corregimientos: Corregimiento[];
  veredas: Vereda[];
}> {
  setStorage(STORAGE_KEYS.JUNTAS, OFFICIAL_JUNTAS);
  setStorage(STORAGE_KEYS.BARRIOS, OFFICIAL_BARRIOS);
  setStorage(STORAGE_KEYS.CORREGIMIENTOS, OFFICIAL_CORREGIMIENTOS);
  setStorage(STORAGE_KEYS.VEREDAS, OFFICIAL_VEREDAS);

  return {
    juntas: OFFICIAL_JUNTAS,
    barrios: OFFICIAL_BARRIOS,
    corregimientos: OFFICIAL_CORREGIMIENTOS,
    veredas: OFFICIAL_VEREDAS,
  };
}

// Fallback predeterminado de los 11 Equipos Operativos Oficiales
const DEFAULT_JUNTAS: JuntaDirectiva[] = Array.from({ length: 11 }, (_, i) => ({
  id: i + 1,
  nombre: `Equipo Operativo ${i + 1}`,
  numero: i + 1,
  meta_votantes: 1200,
  is_active: true,
}));

export function getCachedTerritory() {
  const localJuntas = getStorage<JuntaDirectiva[]>(STORAGE_KEYS.JUNTAS, []);
  const localBarrios = getStorage<Barrio[]>(STORAGE_KEYS.BARRIOS, []);
  const localCorregimientos = getStorage<Corregimiento[]>(STORAGE_KEYS.CORREGIMIENTOS, []);
  const localVeredas = getStorage<Vereda[]>(STORAGE_KEYS.VEREDAS, []);

  // Asegurar siempre las 11 Juntas Oficiales definidas por Janier Lloreda
  const juntas = localJuntas.length === 11 ? localJuntas : OFFICIAL_JUNTAS;
  const barrios = localBarrios.length === 40 ? localBarrios : OFFICIAL_BARRIOS;

  return {
    juntas,
    barrios,
    corregimientos: localCorregimientos.length > 0 ? localCorregimientos : OFFICIAL_CORREGIMIENTOS,
    veredas: localVeredas.length > 0 ? localVeredas : OFFICIAL_VEREDAS,
  };
}

// --- Limpieza segura de datos personales en dispositivos compartidos ---
export function clearSensitiveLocalData(options?: { forceClearPending?: boolean }): {
  remainingPendingCount: number;
} {
  if (typeof window === 'undefined') return { remainingPendingCount: 0 };

  try {
    window.localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    window.localStorage.removeItem(STORAGE_KEYS.VOTERS_CACHE);
    window.localStorage.removeItem(STORAGE_KEYS.VOTERS_CACHE_META);
    window.localStorage.removeItem(STORAGE_KEYS.PENDING_USERS);

    // Limpiar marcas locales de cumpleaños enviados
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('psp_cumple_enviados_')) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));

    const pendingVoters = getStorage<Votante[]>(STORAGE_KEYS.PENDING_VOTERS, []);
    if (options?.forceClearPending || pendingVoters.length === 0) {
      window.localStorage.removeItem(STORAGE_KEYS.PENDING_VOTERS);
      return { remainingPendingCount: 0 };
    }

    return { remainingPendingCount: pendingVoters.length };
  } catch {
    return { remainingPendingCount: 0 };
  }
}

// --- Votantes: Guardado Local y Cola de Sincronización ---
function saveVotersCache(voters: Votante[]): void {
  setStorage(STORAGE_KEYS.VOTERS_CACHE, voters);
  setStorage(STORAGE_KEYS.VOTERS_CACHE_META, { updatedAt: Date.now() });
}

export function getLocalVoters(registradoPorId?: string): Votante[] {
  const meta = getStorage<{ updatedAt?: number } | null>(STORAGE_KEYS.VOTERS_CACHE_META, null);
  const voters = getStorage<Votante[]>(STORAGE_KEYS.VOTERS_CACHE, []);

  // Expirar caché local antigua (> 24h) si no hay registros locales sin sincronizar
  if (meta?.updatedAt && Date.now() - meta.updatedAt > VOTERS_CACHE_TTL_MS) {
    const unsyncedOnly = voters.filter((v) => v._synced === false || v._is_local === true);
    if (unsyncedOnly.length === 0) {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(STORAGE_KEYS.VOTERS_CACHE);
        window.localStorage.removeItem(STORAGE_KEYS.VOTERS_CACHE_META);
      }
      return [];
    }
    saveVotersCache(unsyncedOnly);
    return registradoPorId
      ? unsyncedOnly.filter((v) => v.registrado_por === registradoPorId)
      : unsyncedOnly;
  }

  if (registradoPorId) {
    return voters.filter((v) => v.registrado_por === registradoPorId);
  }
  return voters;
}

export function getPendingSyncCount(ownerUserId?: string): number {
  const pendingVoters = getStorage<QueuedVoter[]>(STORAGE_KEYS.PENDING_VOTERS, []);
  const pendingUsers = getStorage<QueuedUser[]>(STORAGE_KEYS.PENDING_USERS, []);
  if (!ownerUserId) {
    return pendingVoters.length + pendingUsers.length;
  }
  const ownVoters = partitionPendingByOwner(pendingVoters, ownerUserId).own;
  const ownUsers = partitionPendingByOwner(pendingUsers, ownerUserId).own;
  return ownVoters.length + ownUsers.length;
}

export function getForeignPendingSyncCount(activeUserId: string): number {
  const pendingVoters = getStorage<QueuedVoter[]>(STORAGE_KEYS.PENDING_VOTERS, []);
  const pendingUsers = getStorage<QueuedUser[]>(STORAGE_KEYS.PENDING_USERS, []);
  return (
    partitionPendingByOwner(pendingVoters, activeUserId).foreign.length +
    partitionPendingByOwner(pendingUsers, activeUserId).foreign.length
  );
}

export async function registerVoter(voterData: Omit<Votante, 'id' | 'created_at'>): Promise<{
  success: boolean;
  voter: Votante;
  isOffline: boolean;
  message: string;
}> {
  const activeUser = getCurrentUser();
  const ownerUserId = activeUser?.id || voterData.registrado_por;
  const newId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'local_' + Date.now();
  const newVoter: QueuedVoter = {
    ...voterData,
    id: newId,
    created_at: new Date().toISOString(),
    _is_local: true,
    _synced: false,
    _owner_user_id: ownerUserId,
  };

  // 1. Guardar de inmediato en cache local
  const currentCache = getStorage<Votante[]>(STORAGE_KEYS.VOTERS_CACHE, []);
  saveVotersCache([newVoter, ...currentCache]);

  // 2. Si no hay conexión, agregar a cola de pendientes y avisar
  const isOnline = typeof navigator !== 'undefined' && navigator.onLine;
  if (!isOnline) {
    const pending = getStorage<Votante[]>(STORAGE_KEYS.PENDING_VOTERS, []);
    setStorage(STORAGE_KEYS.PENDING_VOTERS, [...pending, newVoter]);
    return {
      success: true,
      voter: newVoter,
      isOffline: true,
      message: 'Guardado localmente sin señal. Se enviará a Supabase automáticamente apenas haya conexión.',
    };
  }

  // 3. Si hay conexión, intentar enviar a Supabase inmediatamente por el API Route seguro
  try {
    const { _is_local, _synced, barrio_nombre, vereda_nombre, registrador_nombre, ...payload } = newVoter;
    const res = await fetch('/api/voters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      // Si falló por duplicidad de cédula
      if (res.status === 409 || errData.error?.includes('ya está registrada')) {
        // Remover de cache local
        setStorage(
          STORAGE_KEYS.VOTERS_CACHE,
          currentCache.filter((v) => v.id !== newId)
        );
        return {
          success: false,
          voter: newVoter,
          isOffline: false,
          message: `Error: La cédula ${newVoter.documento} ya está registrada en el sistema.`,
        };
      }
      // Otro error de red/servidor -> encolar para reintentar
      const pending = getStorage<Votante[]>(STORAGE_KEYS.PENDING_VOTERS, []);
      setStorage(STORAGE_KEYS.PENDING_VOTERS, [...pending, newVoter]);
      return {
        success: true,
        voter: newVoter,
        isOffline: true,
        message: 'Guardado localmente. Se reintentará sincronizar con la nube en breve.',
      };
    }

    // Éxito remoto: actualizar en cache local como sincronizado
    newVoter._synced = true;
    newVoter._is_local = false;
    const updatedCache = getStorage<Votante[]>(STORAGE_KEYS.VOTERS_CACHE, []).map((v) =>
      v.id === newId ? { ...v, _synced: true, _is_local: false } : v
    );
    setStorage(STORAGE_KEYS.VOTERS_CACHE, updatedCache);

    return {
      success: true,
      voter: newVoter,
      isOffline: false,
      message: '¡Votante registrado y sincronizado exitosamente en la base de datos!',
    };
  } catch (err: any) {
    // Error inesperado -> guardar en cola
    const pending = getStorage<Votante[]>(STORAGE_KEYS.PENDING_VOTERS, []);
    setStorage(STORAGE_KEYS.PENDING_VOTERS, [...pending, newVoter]);
    return {
      success: true,
      voter: newVoter,
      isOffline: true,
      message: 'Guardado localmente. Se sincronizará automáticamente cuando haya señal.',
    };
  }
}

// Actualizar datos de un votante existente (ej. corrección de teléfono, nombre o territorio)
export async function updateVoter(
  voterData: Partial<Votante> & { id?: string; documento?: string }
): Promise<{ success: boolean; voter?: Votante; error?: string }> {
  try {
    const res = await fetch('/api/voters', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(voterData),
    });

    const result = await res.json();
    if (!res.ok) {
      return { success: false, error: result.error || 'Error al actualizar votante' };
    }

    const updated = result.voter;
    // Actualizar cache local
    if (updated) {
      const cache = getStorage<Votante[]>(STORAGE_KEYS.VOTERS_CACHE, []);
      const newCache = cache.map((v) =>
        (voterData.id && v.id === voterData.id) || (voterData.documento && v.documento === voterData.documento)
          ? { ...v, ...updated }
          : v
      );
      setStorage(STORAGE_KEYS.VOTERS_CACHE, newCache);
    }

    return { success: true, voter: updated };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error de conexión' };
  }
}

// --- Proceso de Sincronización Automática de Registros Acumulados ---
let isSyncing = false;

export async function processSyncQueue(
  onSyncSuccess?: (syncedCount: number) => void,
  expectedUserId?: string
): Promise<{ syncedCount: number; errorsCount: number; blockedForeignCount: number }> {
  if (isSyncing) return { syncedCount: 0, errorsCount: 0, blockedForeignCount: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, errorsCount: 0, blockedForeignCount: 0 };
  }

  const activeUserId = expectedUserId || getCurrentUser()?.id || null;
  if (!activeUserId) {
    const totalPending = getPendingSyncCount();
    return { syncedCount: 0, errorsCount: 0, blockedForeignCount: totalPending };
  }

  isSyncing = true;
  let syncedCount = 0;
  let errorsCount = 0;
  let blockedForeignCount = 0;

  try {
    // 1. Sincronizar SOLO votantes pendientes del usuario autenticado actual; preservar los de otras cuentas
    const pendingVoters = getStorage<QueuedVoter[]>(STORAGE_KEYS.PENDING_VOTERS, []);
    if (pendingVoters.length > 0) {
      const { own, foreign } = partitionPendingByOwner(pendingVoters, activeUserId);
      blockedForeignCount += foreign.length;
      const remainingOwnVoters: QueuedVoter[] = [];

      for (const voter of own) {
        try {
          const {
            _is_local,
            _synced,
            _owner_user_id,
            barrio_nombre,
            vereda_nombre,
            registrador_nombre,
            ...payload
          } = voter;
          const res = await fetch('/api/voters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

          if (!res.ok) {
            console.error('[AutoSync] Error sincronizando un registro pendiente. HTTP', res.status);
            remainingOwnVoters.push(voter);
            errorsCount++;
          } else {
            syncedCount++;
            // Marcar como sincronizado en cache
            const cache = getStorage<Votante[]>(STORAGE_KEYS.VOTERS_CACHE, []);
            const updated = cache.map((c) => (c.id === voter.id ? { ...c, _synced: true, _is_local: false } : c));
            saveVotersCache(updated);
          }
        } catch {
          remainingOwnVoters.push(voter);
          errorsCount++;
        }
      }

      // Conservar pendientes de otras cuentas sin perderlos ni mezclarlos
      setStorage(STORAGE_KEYS.PENDING_VOTERS, [...foreign, ...remainingOwnVoters]);
    }

    // 2. Sincronizar SOLO usuarios pendientes del usuario autenticado actual
    const pendingUsers = getStorage<QueuedUser[]>(STORAGE_KEYS.PENDING_USERS, []);
    if (pendingUsers.length > 0) {
      const { own, foreign } = partitionPendingByOwner(pendingUsers, activeUserId);
      blockedForeignCount += foreign.length;
      const remainingOwnUsers: QueuedUser[] = [];
      for (const user of own) {
        try {
          const {
            _owner_user_id,
            junta_nombre,
            barrio_nombre,
            corregimiento_nombre,
            vereda_nombre,
            ...payload
          } = user;
          const res = await fetch('/api/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

          if (!res.ok) {
            remainingOwnUsers.push(user);
            errorsCount++;
          } else {
            syncedCount++;
          }
        } catch {
          remainingOwnUsers.push(user);
          errorsCount++;
        }
      }
      setStorage(STORAGE_KEYS.PENDING_USERS, [...foreign, ...remainingOwnUsers]);
    }

    if (syncedCount > 0 && onSyncSuccess) {
      onSyncSuccess(syncedCount);
    }
  } finally {
    isSyncing = false;
  }

  return { syncedCount, errorsCount, blockedForeignCount };
}

// Iniciar Listeners de red automáticos
export function setupAutoSync(onNotification?: (msg: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleOnline = async () => {
    console.log('[AutoSync] Conexión recuperada. Sincronizando datos...');
    const result = await processSyncQueue((count) => {
      if (onNotification) {
        onNotification(`📶 ¡Conexión restablecida! Se sincronizaron exitosamente ${count} registros a la base de datos.`);
      }
    });
  };

  window.addEventListener('online', handleOnline);

  // Intervalo periódico cada 12 segundos para enviar si hay pendientes y señal
  const intervalId = window.setInterval(async () => {
    if (navigator.onLine && getPendingSyncCount() > 0) {
      await processSyncQueue((count) => {
        if (onNotification) {
          onNotification(`✅ Se sincronizaron automáticamente ${count} registros pendientes con Supabase.`);
        }
      });
    }
  }, 12000);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.clearInterval(intervalId);
  };
}
