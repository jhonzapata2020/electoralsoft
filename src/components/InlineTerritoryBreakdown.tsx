'use client';

import React, { useState, useMemo } from 'react';
import {
  Users,
  UserCheck,
  Phone,
  MapPin,
  ChevronDown,
  ChevronUp,
  Search,
  Building2
} from 'lucide-react';
import { Votante, UsuarioSistema, Barrio, JuntaDirectiva } from '../types';
import { formatTitleCase } from '../lib/formatters';

interface Props {
  chartFilter: 'juntas' | 'equipos' | 'top_barrios' | 'reforzar';
  juntas: JuntaDirectiva[];
  barrios: Barrio[];
  voters: Votante[];
  systemUsers: UsuarioSistema[];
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

export default function InlineTerritoryBreakdown({
  chartFilter,
  juntas,
  barrios,
  voters,
  systemUsers,
  onSelectVoter,
}: Props) {
  const [selectedJuntaFilter, setSelectedJuntaFilter] = useState<number | 'todas'>('todas');
  const [expandedSectorId, setExpandedSectorId] = useState<number | null>(null);
  const [toggledJuntas, setToggledJuntas] = useState<Record<number, boolean>>({});
  const [barrioSearch, setBarrioSearch] = useState('');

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
      return barriosById.get(Number(v.barrio_id))?.nombre || `Barrio ${v.barrio_id}`;
    }
    return 'Turbo';
  };

  const resolveRegistrarName = (v: Votante): string => {
    if (v.registrado_por && usersById.has(v.registrado_por)) {
      return formatTitleCase(usersById.get(v.registrado_por)!.nombre_completo);
    }
    return v.registrador_nombre ? formatTitleCase(v.registrador_nombre) : 'Sin asignar';
  };

  // =========================================================================
  // MODO 1 y 2: JUNTAS DIRECTIVAS (11) o EQUIPOS OPERATIVOS (11)
  // =========================================================================
  if (chartFilter === 'juntas' || chartFilter === 'equipos') {
    const isEquipo = chartFilter === 'equipos';
    const baseJuntas = juntas.slice(0, 11);
    const visibleJuntas =
      selectedJuntaFilter === 'todas'
        ? baseJuntas
        : baseJuntas.filter((j) => Number(j.id) === Number(selectedJuntaFilter));

    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div>
            <h4 className="text-sm font-black text-[#001E72] flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-[#0080FF]" />
              <span>
                {isEquipo
                  ? 'Equipos Operativos: Líderes y Votantes'
                  : 'Juntas Directivas: Líderes y Votantes'}
              </span>
            </h4>
            <p className="text-[11px] text-slate-500">
              {isEquipo
                ? 'Listado de los 11 Equipos Operativos con sus líderes (JD + Operativos + Barriales) y sus votantes.'
                : 'Listado de las 11 Juntas Directivas con sus líderes directivos y los votantes de cada junta.'}
            </p>
          </div>

          <select
            value={selectedJuntaFilter}
            onChange={(e) =>
              setSelectedJuntaFilter(e.target.value === 'todas' ? 'todas' : Number(e.target.value))
            }
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 focus:border-[#0080FF] focus:outline-none"
          >
            <option value="todas">
              {isEquipo ? 'Todos los 11 Equipos' : 'Todas las 11 Juntas'}
            </option>
            {baseJuntas.map((j) => (
              <option key={j.id} value={j.id}>
                {isEquipo ? `Equipo Operativo ${j.id}` : `Junta Directiva ${j.id}`}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-3">
          {visibleJuntas.map((j) => {
            const sectorLeaders = systemUsers.filter((u) => {
              if (Number(u.junta_directiva_id) !== Number(j.id)) return false;
              if (isEquipo) {
                return ['lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial'].includes(u.rol);
              }
              return u.rol === 'lider_junta_directiva';
            });

            const sectorVoters = voters.filter((v) => Number(v.junta_directiva_id) === Number(j.id));
            const hasActivity = sectorLeaders.length > 0 || sectorVoters.length > 0;
            const isExpanded =
              toggledJuntas[j.id] !== undefined
                ? toggledJuntas[j.id]
                : selectedJuntaFilter !== 'todas' || hasActivity;

            return (
              <div
                key={j.id}
                className={`rounded-2xl border overflow-hidden transition ${
                  hasActivity ? 'border-blue-200 bg-white' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    setToggledJuntas((prev) => ({ ...prev, [j.id]: !isExpanded }))
                  }
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[#001E72] text-white font-black text-xs flex items-center justify-center shrink-0">
                      {j.id}
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-sm font-black text-slate-900 block truncate">
                        {isEquipo ? `Equipo Operativo ${j.id}` : `Junta Directiva ${j.id}`}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        Meta: {isEquipo ? '60 líderes (20 JD + 40 Op.)' : '20 líderes directivos'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-blue-50 text-[#001E72] border border-blue-200">
                      👥 {sectorLeaders.length}/{isEquipo ? 60 : 20} líd.
                    </span>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-lg border ${
                        sectorVoters.length > 0
                          ? 'bg-emerald-50 text-[#166534] border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {sectorVoters.length} vot.
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100 space-y-3 bg-slate-50/40">
                    {/* Sub-bloque 1: Líderes de la Junta / Equipo */}
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1.5">
                        Líderes asignados ({sectorLeaders.length})
                      </span>
                      {sectorLeaders.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">
                          Sin líderes asignados todavía en este sector.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {sectorLeaders.map((l) => {
                            const lVoters = sectorVoters.filter((v) => v.registrado_por === l.id);
                            return (
                              <div
                                key={l.id}
                                className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-900 block truncate">
                                    {formatTitleCase(l.nombre_completo)}
                                  </span>
                                  <span className="text-[10px] text-slate-500 block">
                                    {getRolLabel(l.rol)} • {l.telefono}
                                  </span>
                                </div>
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-blue-50 text-[#0080FF] border border-blue-200 shrink-0">
                                  {lVoters.length} vot.
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Sub-bloque 2: Votantes de la Junta / Equipo */}
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1.5">
                        Votantes registrados ({sectorVoters.length})
                      </span>
                      {sectorVoters.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">
                          Aún no hay votantes registrados en este sector.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {sectorVoters.map((v, i) => (
                            <div
                              key={v.id || i}
                              onClick={() => onSelectVoter && onSelectVoter(v)}
                              className="p-2 rounded-xl bg-white border border-slate-200 hover:border-[#0080FF] flex flex-wrap items-center justify-between gap-2 text-xs cursor-pointer transition"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900">
                                  {i + 1}. {formatTitleCase(v.nombre_completo)}
                                </span>
                                <span className="text-[11px] text-slate-500 block">
                                  CC {v.documento} • {resolveBarrioName(v)} •{' '}
                                  <span className="text-[#001E72] font-semibold">
                                    Registró: {resolveRegistrarName(v)}
                                  </span>
                                </span>
                              </div>
                              <span className="font-mono font-bold text-[#0080FF] inline-flex items-center gap-1 shrink-0">
                                <Phone className="w-3 h-3" /> {v.telefono}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODO 3: TODOS LOS 40 BARRIOS Y SUS VOTANTES
  // =========================================================================
  const q = barrioSearch.trim().toLowerCase();
  const barriosWithData = barrios
    .map((b) => {
      const bVoters = voters.filter(
        (v) =>
          Number(v.barrio_id) === Number(b.id) ||
          (v.barrio_nombre && v.barrio_nombre.toLowerCase() === b.nombre.toLowerCase())
      );
      return {
        ...b,
        votos: bVoters.length,
        bVoters,
      };
    })
    .filter((b) => !q || b.nombre.toLowerCase().includes(q))
    .sort((a, b) =>
      chartFilter === 'reforzar' ? a.votos - b.votos : b.votos - a.votos
    );

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-sm space-y-3.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div>
          <h4 className="text-sm font-black text-[#001E72] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#3FBC24]" />
            <span>Todos los Barrios de Turbo ({barrios.length}) y sus Votantes</span>
          </h4>
          <p className="text-[11px] text-slate-500">
            Haz clic en cualquier barrio para desplegar la lista de sus votantes y quién los registró.
          </p>
        </div>

        <div className="relative w-full sm:w-60">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={barrioSearch}
            onChange={(e) => setBarrioSearch(e.target.value)}
            placeholder="Buscar barrio..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#0080FF] focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[520px] overflow-y-auto pr-1">
        {barriosWithData.map((b) => {
          const isExpanded = expandedSectorId === b.id;
          return (
            <div
              key={b.id}
              className={`rounded-2xl border transition overflow-hidden ${
                b.votos > 0 ? 'border-emerald-200 bg-white' : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <button
                type="button"
                onClick={() => setExpandedSectorId(isExpanded ? null : b.id)}
                className="w-full p-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
              >
                <div className="min-w-0">
                  <span className="text-xs font-black text-slate-900 block truncate">
                    {b.nombre}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Junta Directiva {b.junta_directiva_id}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`text-[11px] font-black px-2 py-0.5 rounded-lg border ${
                      b.votos > 0
                        ? 'bg-emerald-50 text-[#166534] border-emerald-200'
                        : 'bg-amber-50 text-[#997300] border-amber-200'
                    }`}
                  >
                    {b.votos} {b.votos === 1 ? 'vot.' : 'vot.'}
                  </span>
                  {b.votos > 0 &&
                    (isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    ))}
                </div>
              </button>

              {isExpanded && b.bVoters.length > 0 && (
                <div className="px-3 pb-3 pt-1.5 border-t border-slate-100 space-y-1.5 bg-slate-50/40">
                  {b.bVoters.map((v, i) => (
                    <div
                      key={v.id || i}
                      onClick={() => onSelectVoter && onSelectVoter(v)}
                      className="p-2 rounded-xl bg-white border border-slate-200 hover:border-[#0080FF] text-xs cursor-pointer transition"
                    >
                      <span className="font-bold text-slate-900 block truncate">
                        {i + 1}. {formatTitleCase(v.nombre_completo)}
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        CC {v.documento} • Tel: {v.telefono} •{' '}
                        <span className="text-[#001E72] font-semibold">
                          Registró: {resolveRegistrarName(v)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
