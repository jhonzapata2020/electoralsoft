'use client';

import React, { useState, useMemo } from 'react';
import {
  X,
  Users,
  UserCheck,
  Phone,
  ChevronDown,
  ChevronUp,
  MapPin,
  Briefcase,
  Search
} from 'lucide-react';
import { Votante, UsuarioSistema, Barrio } from '../types';
import { formatTitleCase } from '../lib/formatters';

export type DrilldownTarget =
  | { kind: 'junta'; id: number; title: string }
  | { kind: 'equipo'; id: number; title: string }
  | { kind: 'barrio'; id: number; title: string; juntaId?: number }
  | { kind: 'lider'; userId: string; title: string };

interface Props {
  target: DrilldownTarget | null;
  onClose: () => void;
  voters: Votante[];
  systemUsers: UsuarioSistema[];
  barrios: Barrio[];
  onSelectVoter?: (voter: Votante) => void;
}

function getRolLabel(rol: string): string {
  const labels: Record<string, string> = {
    gerente_general: 'Gerente General',
    coordinador: 'Coordinador(a)',
    secretaria_general: 'Secretaria General',
    secretaria: 'Secretaria',
    lider_junta_directiva: 'Líder Junta Directiva',
    lider_equipo_operativo: 'Líder Equipo Operativo',
    lider_barrial: 'Líder Barrial',
    lider_veredal: 'Líder Veredal',
  };
  return labels[rol] || rol.replace(/_/g, ' ');
}

export default function TerritoryDrilldownModal({
  target,
  onClose,
  voters,
  systemUsers,
  barrios,
  onSelectVoter,
}: Props) {
  const [innerTab, setInnerTab] = useState<'lideres' | 'votantes'>('lideres');
  const [expandedLeaderId, setExpandedLeaderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const usersById = useMemo(() => {
    const map = new Map<string, UsuarioSistema>();
    for (const u of systemUsers) map.set(u.id, u);
    return map;
  }, [systemUsers]);

  const barriosById = useMemo(() => {
    const map = new Map<number, Barrio>();
    for (const b of barrios) map.set(Number(b.id), b);
    return map;
  }, [barrios]);

  const resolveBarrioName = (v: Votante): string => {
    if (v.barrio_nombre) return v.barrio_nombre;
    if (v.vereda_nombre) return v.vereda_nombre;
    if (v.barrio_id) {
      const b = barriosById.get(Number(v.barrio_id));
      if (b) return b.nombre;
      return `Barrio ${v.barrio_id}`;
    }
    return 'Turbo';
  };

  const resolveRegistrarName = (v: Votante): string => {
    if (v.registrado_por) {
      const u = usersById.get(v.registrado_por);
      if (u) return formatTitleCase(u.nombre_completo);
    }
    if (v.registrador_nombre) return formatTitleCase(v.registrador_nombre);
    return 'Sin asignar';
  };

  // Filtrar líderes y votantes correspondientes al objetivo seleccionado
  const { sectorLeaders, sectorVoters, metaLideres, subtitle } = useMemo(() => {
    if (!target) {
      return { sectorLeaders: [], sectorVoters: [], metaLideres: 0, subtitle: '' };
    }

    if (target.kind === 'junta') {
      const leaders = systemUsers.filter(
        (u) => Number(u.junta_directiva_id) === Number(target.id) && u.rol === 'lider_junta_directiva'
      );
      const secVoters = voters.filter((v) => Number(v.junta_directiva_id) === Number(target.id));
      return {
        sectorLeaders: leaders,
        sectorVoters: secVoters,
        metaLideres: 20,
        subtitle: `Meta de la Junta: 20 líderes directivos • ${secVoters.length} votantes registrados`,
      };
    }

    if (target.kind === 'equipo') {
      const leaders = systemUsers.filter(
        (u) =>
          Number(u.junta_directiva_id) === Number(target.id) &&
          ['lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial'].includes(u.rol)
      );
      const secVoters = voters.filter((v) => Number(v.junta_directiva_id) === Number(target.id));
      return {
        sectorLeaders: leaders,
        sectorVoters: secVoters,
        metaLideres: 60,
        subtitle: `Meta del Equipo: 60 líderes (20 JD + 40 Operativos) • ${secVoters.length} votantes registrados`,
      };
    }

    if (target.kind === 'barrio') {
      const bInfo = barriosById.get(Number(target.id));
      const secVoters = voters.filter(
        (v) =>
          Number(v.barrio_id) === Number(target.id) ||
          (bInfo && v.barrio_nombre && v.barrio_nombre.toLowerCase() === bInfo.nombre.toLowerCase())
      );
      // Líderes asignados a este barrio o que hayan registrado votantes aquí
      const registrarIds = new Set(secVoters.map((v) => v.registrado_por).filter(Boolean));
      const leaders = systemUsers.filter(
        (u) =>
          Number(u.barrio_id) === Number(target.id) ||
          registrarIds.has(u.id)
      );
      return {
        sectorLeaders: leaders,
        sectorVoters: secVoters,
        metaLideres: 0,
        subtitle: `${bInfo ? `Junta Directiva ${bInfo.junta_directiva_id}` : 'Barrio'} • ${secVoters.length} votantes registrados`,
      };
    }

    // target.kind === 'lider'
    const leaderUser = usersById.get(target.userId);
    const secVoters = voters.filter((v) => v.registrado_por === target.userId);
    return {
      sectorLeaders: leaderUser ? [leaderUser] : [],
      sectorVoters: secVoters,
      metaLideres: leaderUser?.meta_minima || 25,
      subtitle: `${leaderUser ? getRolLabel(leaderUser.rol) : 'Líder'} • ${secVoters.length} votantes registrados`,
    };
  }, [target, systemUsers, voters, barriosById, usersById]);

  if (!target) return null;

  const q = searchQuery.trim().toLowerCase();

  const filteredLeaders = sectorLeaders.filter(
    (u) =>
      !q ||
      u.nombre_completo.toLowerCase().includes(q) ||
      u.documento.includes(q) ||
      getRolLabel(u.rol).toLowerCase().includes(q)
  );

  const filteredVoters = sectorVoters.filter(
    (v) =>
      !q ||
      v.nombre_completo.toLowerCase().includes(q) ||
      v.documento.includes(q) ||
      resolveBarrioName(v).toLowerCase().includes(q) ||
      resolveRegistrarName(v).toLowerCase().includes(q)
  );

  const showOnlyVoters = target.kind === 'lider';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full sm:max-w-3xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden z-10 animate-slide-up">
        {/* Header sólido institucional */}
        <div className="bg-[#001E72] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black truncate">{target.title}</h3>
            <p className="text-xs text-blue-200 font-medium truncate">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition shrink-0"
            aria-label="Cerrar detalle"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pestañas internas + Buscador */}
        <div className="p-3 sm:p-4 bg-slate-50 border-b border-slate-200 space-y-2.5 shrink-0">
          {!showOnlyVoters && (
            <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setInnerTab('lideres')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition ${
                  innerTab === 'lideres'
                    ? 'bg-[#001E72] text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5 text-[#F4BD21]" />
                <span>
                  Líderes ({sectorLeaders.length}
                  {metaLideres > 0 ? `/${metaLideres}` : ''})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setInnerTab('votantes')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition ${
                  innerTab === 'votantes'
                    ? 'bg-[#001E72] text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-[#0080FF]" />
                <span>Votantes ({sectorVoters.length})</span>
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nombre, cédula, barrio o registrador..."
              className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:border-[#0080FF] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Cuerpo scrollable */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-2.5">
          {!showOnlyVoters && innerTab === 'lideres' ? (
            filteredLeaders.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-xs sm:text-sm bg-slate-50 rounded-2xl border border-slate-200">
                No hay líderes asignados todavía en este sector.
              </div>
            ) : (
              filteredLeaders.map((leader) => {
                const leaderVoters = voters.filter((v) => v.registrado_por === leader.id);
                const isExpanded = expandedLeaderId === leader.id;

                return (
                  <div
                    key={leader.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedLeaderId(isExpanded ? null : leader.id)}
                      className="w-full p-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-black text-sm text-slate-900 truncate">
                            {formatTitleCase(leader.nombre_completo)}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#001E72] border border-blue-200">
                            {getRolLabel(leader.rol)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                          <span className="font-mono">CC: {leader.documento}</span>
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-[#0080FF]" /> {leader.telefono}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-xl text-xs font-black ${
                            leaderVoters.length > 0
                              ? 'bg-emerald-50 text-[#166534] border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {leaderVoters.length} vot.
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-500" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-500" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="bg-slate-50 border-t border-slate-200 p-3 space-y-2">
                        {leaderVoters.length === 0 ? (
                          <p className="text-xs text-slate-500 italic text-center py-2">
                            Este líder aún no ha registrado votantes.
                          </p>
                        ) : (
                          leaderVoters.map((v, idx) => (
                            <div
                              key={v.id || idx}
                              onClick={() => onSelectVoter && onSelectVoter(v)}
                              className="bg-white p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs hover:border-[#0080FF] cursor-pointer transition"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 block truncate">
                                  {idx + 1}. {formatTitleCase(v.nombre_completo)}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  CC {v.documento} • {resolveBarrioName(v)}
                                </span>
                              </div>
                              <span className="font-mono font-bold text-[#0080FF] shrink-0">
                                {v.telefono}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : filteredVoters.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-xs sm:text-sm bg-slate-50 rounded-2xl border border-slate-200">
              No hay votantes registrados en este sector con el criterio actual.
            </div>
          ) : (
            filteredVoters.map((v, idx) => (
              <div
                key={v.id || idx}
                onClick={() => onSelectVoter && onSelectVoter(v)}
                className="bg-white border border-slate-200 hover:border-[#0080FF] rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition shadow-2xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-400">{idx + 1}.</span>
                    <span className="font-black text-sm text-slate-900 truncate">
                      {formatTitleCase(v.nombre_completo)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
                    <span className="font-mono font-semibold">CC: {v.documento}</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#3FBC24]" />
                      {resolveBarrioName(v)}
                    </span>
                    {v.profesion && (
                      <span className="inline-flex items-center gap-1 text-[#0080FF] font-bold">
                        <Briefcase className="w-3 h-3" />
                        {formatTitleCase(v.profesion)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <span className="text-[11px] font-bold text-[#001E72] bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200">
                    Registró: {resolveRegistrarName(v)}
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-700 inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-[#0080FF]" /> {v.telefono}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
