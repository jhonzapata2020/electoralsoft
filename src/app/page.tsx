'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect } from 'react';
import { UsuarioSistema, Votante } from '../types';
import {
  getCurrentUser,
  setCurrentUser,
  syncTerritoryCache,
  getLocalVoters,
  clearSensitiveLocalData,
  getPendingSyncCount,
} from '../lib/offline-sync';
import AuthScreen from '../components/AuthScreen';
import LeaderDashboard from '../components/LeaderDashboard';
import SecretaryDashboard from '../components/SecretaryDashboard';
import WarRoomDashboard from '../components/WarRoomDashboard';

export default function HomePage() {
  const [currentUser, setLocalCurrentUser] = useState<UsuarioSistema | null>(null);
  const [voters, setVoters] = useState<Votante[]>([]);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    let active = true;

    // 1. Precargar catálogo de territorio (no contiene datos personales)
    syncTerritoryCache();

    // 2. Validar sesión autenticada desde la cookie del servidor (/api/auth/me)
    const initAuthAndData = async () => {
      let authenticatedUser: UsuarioSistema | null = null;

      try {
        const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
        if (meRes.ok) {
          const meData = await meRes.json();
          if (active && meData?.user) {
            authenticatedUser = meData.user as UsuarioSistema;
            setLocalCurrentUser(authenticatedUser);
            setCurrentUser(authenticatedUser);
          } else if (active) {
            clearSensitiveLocalData();
            setLocalCurrentUser(null);
            setVoters([]);
          }
        } else if (active) {
          // Si el servidor responde 401, exigir login y limpiar caché local de datos personales
          if (meRes.status === 401) {
            clearSensitiveLocalData();
            setLocalCurrentUser(null);
            setVoters([]);
          } else {
            const saved = getCurrentUser();
            if (saved) {
              authenticatedUser = saved;
              setLocalCurrentUser(saved);
            }
          }
        }
      } catch {
        // Sin conexión de red: mantener caché local solo si ya había sesión previa
        if (active) {
          const saved = getCurrentUser();
          if (saved) {
            authenticatedUser = saved;
            setLocalCurrentUser(saved);
          }
        }
      } finally {
        if (active) setIsMounted(true);
      }

      if (!authenticatedUser || !active) return;

      const isWarRoom = ['gerente_general', 'coordinador', 'secretaria_general'].includes(authenticatedUser.rol);

      // Para Sala de Mando no descargamos el censo completo en la carga inicial:
      // WarRoomDashboard usa /api/dashboard/summary y paginación real en /api/voters?paginated=true
      if (isWarRoom) {
        if (active) setVoters([]);
        return;
      }

      // Cargar caché local solo para el usuario autenticado (roles de campo / secretaría)
      const localList = getLocalVoters(authenticatedUser.id);
      if (active) setVoters(localList);

      // 3. Cargar votantes remotos autorizados del ámbito del usuario (sin Supabase Realtime directo)
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        try {
          const res = await fetch('/api/voters', { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            const remoteList = Array.isArray(data) ? (data as Votante[]) : [];
            const map = new Map<string, Votante>();
            remoteList.forEach((rv) => map.set(rv.documento, { ...rv, _synced: true }));
            localList.forEach((lv) => {
              if (!map.has(lv.documento)) {
                map.set(lv.documento, lv);
              }
            });
            if (active) setVoters(Array.from(map.values()));
          }
        } catch (err) {
          console.warn('API fetch background', err);
        }
      }
    };

    initAuthAndData();

    return () => {
      active = false;
    };
  }, []);

  const handleLogin = (user: UsuarioSistema) => {
    setLocalCurrentUser(user);
    setCurrentUser(user);
    const isWarRoom = ['gerente_general', 'coordinador', 'secretaria_general'].includes(user.rol);
    // Para War Room el tablero usa /api/dashboard/summary + paginación real bajo demanda
    if (isWarRoom) {
      setVoters([]);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      fetch('/api/voters', { cache: 'no-store' })
        .then((r) => r.json())
        .then((data) => {
          if (Array.isArray(data)) {
            setVoters(data as Votante[]);
          }
        })
        .catch((e) => console.warn(e));
    }
  };

  const handleLogout = async () => {
    const pendingCount = getPendingSyncCount();
    if (pendingCount > 0) {
      const proceed = confirm(
        `Hay ${pendingCount} registro(s) offline pendientes de sincronizar en este dispositivo. Al cerrar sesión se limpiará la caché local de datos personales, pero los pendientes quedarán en cola hasta reconectar. ¿Deseas cerrar sesión?`
      );
      if (!proceed) return;
    }

    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignorar error de red al cerrar sesión
    }
    clearSensitiveLocalData();
    setVoters([]);
    setLocalCurrentUser(null);
  };

  const handleVoterAdded = (newVoter: Votante) => {
    setVoters((prev) => {
      const filtered = prev.filter((v) => v.documento !== newVoter.documento);
      return [newVoter, ...filtered];
    });
  };

  if (!isMounted) {
    return (
      <div className="min-h-screen bg-[#050a17] flex items-center justify-center text-slate-500">
        <div className="w-6 h-6 border-2 border-[#0080FF] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // 1. Sin sesión -> Login directo e instantáneo
  if (!currentUser) {
    return <AuthScreen onLoginSuccess={handleLogin} />;
  }

  // 2. Rol Gerente General / Coordinador / Secretaria General -> War Room
  if (['gerente_general', 'coordinador', 'secretaria_general'].includes(currentUser.rol)) {
    return (
      <WarRoomDashboard
        currentUser={currentUser}
        allVoters={voters}
        onLogout={handleLogout}
        onVoterAdded={handleVoterAdded}
      />
    );
  }

  // 3. Rol Secretaria -> Panel de su Junta / Equipo Operativo
  if (currentUser.rol === 'secretaria') {
    return (
      <SecretaryDashboard
        currentUser={currentUser}
        onLogout={handleLogout}
        onVoterAdded={handleVoterAdded}
      />
    );
  }

  // 4. Roles de Campo (Líderes) -> Panel de Líder
  return (
    <LeaderDashboard
      currentUser={currentUser}
      voters={voters}
      onLogout={handleLogout}
      onVoterAdded={handleVoterAdded}
    />
  );
}
