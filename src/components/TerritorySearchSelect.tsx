'use client';

import React, { useMemo, useState } from 'react';
import { MapPin, Search, Check, Building2, Trees, X } from 'lucide-react';
import { Barrio, Corregimiento, Vereda, Zona } from '../types';

export interface TerritorySelection {
  zona: Zona;
  barrioId: number | '';
  barrioNombre?: string;
  juntaDirectivaId: number | null;
  corregimientoId: number | '';
  veredaId: number | '';
  veredaNombre?: string;
}

interface Props {
  barrios: Barrio[];
  corregimientos: Corregimiento[];
  veredas: Vereda[];
  value: TerritorySelection;
  onChange: (next: TerritorySelection) => void;
  compact?: boolean;
}

/**
 * Selector buscable de territorio (todos los barrios urbanos de Turbo y todos los corregimientos/veredas)
 * sin restringir al líder a una sola Junta Directiva.
 */
export default function TerritorySearchSelect({
  barrios,
  corregimientos,
  veredas,
  value,
  onChange,
  compact = false,
}: Props) {
  const [search, setSearch] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  const sortedBarrios = useMemo(() => {
    return [...barrios].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [barrios]);

  const filteredBarrios = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sortedBarrios;
    return sortedBarrios.filter((b) => b.nombre.toLowerCase().includes(q));
  }, [sortedBarrios, search]);

  const veredasWithCorregimiento = useMemo(() => {
    return veredas
      .map((v) => {
        const corr = corregimientos.find((c) => Number(c.id) === Number(v.corregimiento_id));
        return {
          ...v,
          corregimientoNombre: corr?.nombre || 'Corregimiento',
        };
      })
      .sort((a, b) => {
        const byCorr = a.corregimientoNombre.localeCompare(b.corregimientoNombre, 'es');
        return byCorr !== 0 ? byCorr : a.nombre.localeCompare(b.nombre, 'es');
      });
  }, [veredas, corregimientos]);

  const filteredVeredas = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return veredasWithCorregimiento;
    return veredasWithCorregimiento.filter(
      (v) =>
        v.nombre.toLowerCase().includes(q) ||
        v.corregimientoNombre.toLowerCase().includes(q)
    );
  }, [veredasWithCorregimiento, search]);

  const selectedBarrio = barrios.find((b) => Number(b.id) === Number(value.barrioId));
  const selectedVereda = veredasWithCorregimiento.find((v) => Number(v.id) === Number(value.veredaId));

  const switchZona = (nextZona: Zona) => {
    setSearch('');
    setIsOpen(true);
    if (nextZona === 'urbano') {
      const fallback = sortedBarrios[0];
      onChange({
        ...value,
        zona: 'urbano',
        barrioId: value.barrioId || (fallback ? fallback.id : ''),
        barrioNombre: selectedBarrio?.nombre || fallback?.nombre,
        juntaDirectivaId: selectedBarrio?.junta_directiva_id || fallback?.junta_directiva_id || null,
      });
    } else {
      const fallbackV = veredasWithCorregimiento[0];
      onChange({
        ...value,
        zona: 'rural',
        corregimientoId: value.corregimientoId || (fallbackV ? fallbackV.corregimiento_id : 1),
        veredaId: value.veredaId || (fallbackV ? fallbackV.id : ''),
        veredaNombre: selectedVereda?.nombre || fallbackV?.nombre,
        juntaDirectivaId: null,
      });
    }
  };

  const handleSelectBarrio = (b: Barrio) => {
    onChange({
      ...value,
      zona: 'urbano',
      barrioId: b.id,
      barrioNombre: b.nombre,
      juntaDirectivaId: b.junta_directiva_id,
    });
    setSearch('');
    setIsOpen(false);
  };

  const handleSelectVereda = (v: Vereda & { corregimientoNombre: string }) => {
    onChange({
      ...value,
      zona: 'rural',
      corregimientoId: v.corregimiento_id,
      veredaId: v.id,
      veredaNombre: v.nombre,
      juntaDirectivaId: null,
    });
    setSearch('');
    setIsOpen(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
          {value.zona === 'urbano' ? 'Barrio (Todo Turbo) *' : 'Corregimiento / Vereda *'}
        </label>
        <span className="text-[10px] font-bold text-[#0080FF]">
          {value.zona === 'urbano' ? `${barrios.length} barrios` : `${corregimientos.length} corregimientos`}
        </span>
      </div>

      {/* Pestañas Urbano (Todos los barrios) / Rural (Corregimientos) */}
      <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
        <button
          type="button"
          onClick={() => switchZona('urbano')}
          className={`py-2 px-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition ${
            value.zona === 'urbano'
              ? 'bg-[#001E72] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Building2 className="w-3.5 h-3.5 shrink-0" />
          <span>Barrios Urbanos</span>
        </button>
        <button
          type="button"
          onClick={() => switchZona('rural')}
          className={`py-2 px-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition ${
            value.zona === 'rural'
              ? 'bg-[#3FBC24] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Trees className="w-3.5 h-3.5 shrink-0" />
          <span>Corregimientos</span>
        </button>
      </div>

      {/* Selección actual visible + Botón para abrir buscador */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full bg-slate-50 hover:bg-white border border-slate-200 rounded-2xl ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
        } text-left flex items-center justify-between gap-2 focus:outline-none focus:border-[#0080FF] transition`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className={`w-4 h-4 shrink-0 ${value.zona === 'urbano' ? 'text-[#0080FF]' : 'text-[#3FBC24]'}`} />
          <div className="truncate">
            {value.zona === 'urbano' ? (
              selectedBarrio ? (
                <span className="text-sm font-bold text-slate-900">
                  {selectedBarrio.nombre}{' '}
                  <span className="text-[11px] font-semibold text-slate-500">
                    (JD {selectedBarrio.junta_directiva_id})
                  </span>
                </span>
              ) : (
                <span className="text-sm text-slate-400 font-semibold">Toca aquí para buscar barrio...</span>
              )
            ) : selectedVereda ? (
              <span className="text-sm font-bold text-slate-900">
                {selectedVereda.nombre}{' '}
                <span className="text-[11px] font-semibold text-slate-500">
                  ({selectedVereda.corregimientoNombre})
                </span>
              </span>
            ) : (
              <span className="text-sm text-slate-400 font-semibold">Toca aquí para buscar corregimiento o vereda...</span>
            )}
          </div>
        </div>
        <span className="text-[11px] font-black text-[#0080FF] shrink-0">
          {isOpen ? 'Cerrar ▲' : 'Buscar ▼'}
        </span>
      </button>

      {/* Panel Buscador Desplegable */}
      {isOpen && (
        <div className="bg-white border-2 border-[#0080FF] rounded-2xl p-2.5 shadow-md space-y-2 animate-fade-in">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                value.zona === 'urbano'
                  ? 'Escribe el nombre del barrio (ej. Gaitán, Obrero...)'
                  : 'Escribe corregimiento o vereda (ej. Currulao, El Tres...)'
              }
              autoFocus
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-sm text-slate-900 font-semibold placeholder:text-slate-400 focus:bg-white focus:border-[#0080FF] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 pr-1">
            {value.zona === 'urbano' ? (
              filteredBarrios.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">
                  No se encontró ningún barrio con &ldquo;{search}&rdquo;.
                </p>
              ) : (
                filteredBarrios.map((b) => {
                  const active = Number(value.barrioId) === Number(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleSelectBarrio(b)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm transition ${
                        active
                          ? 'bg-blue-50 text-[#001E72] font-black'
                          : 'hover:bg-slate-50 text-slate-800 font-semibold'
                      }`}
                    >
                      <span>{b.nombre}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">
                          JD {b.junta_directiva_id}
                        </span>
                        {active && <Check className="w-4 h-4 text-[#0080FF]" />}
                      </span>
                    </button>
                  );
                })
              )
            ) : filteredVeredas.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                No se encontró ningún corregimiento o vereda con &ldquo;{search}&rdquo;.
              </p>
            ) : (
              filteredVeredas.map((v) => {
                const active = Number(value.veredaId) === Number(v.id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSelectVereda(v)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm transition ${
                      active
                        ? 'bg-emerald-50 text-[#166534] font-black'
                        : 'hover:bg-slate-50 text-slate-800 font-semibold'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="block truncate">{v.nombre}</span>
                      <span className="text-[10px] font-bold text-slate-400 block">
                        Corregimiento: {v.corregimientoNombre}
                      </span>
                    </div>
                    {active && <Check className="w-4 h-4 text-[#3FBC24] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
