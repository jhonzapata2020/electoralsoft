'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Cake,
  Send,
  CheckCircle2,
  Calendar,
  Search,
  Pencil,
  Sparkles,
  Users
} from 'lucide-react';
import { Votante, UsuarioSistema } from '../types';
import { formatTitleCase } from '../lib/formatters';
import { getBirthdayStatus } from '../lib/voter-metadata';

interface Props {
  voters: Votante[];
  systemUsers?: UsuarioSistema[];
  onEditVoter: (voter: Votante) => void;
  onEditUser?: (user: UsuarioSistema) => void;
}

const DEFAULT_TEMPLATE =
  '¡Feliz cumpleaños {NOMBRE}! 🎂🎉 De parte de Janier Lloreda Valencia y todo el equipo de SOMOS Nuevas Acciones en Turbo, te deseamos un día lleno de bendiciones, salud y éxitos.';
const TEMPLATE_STORAGE_KEY = 'psp_birthday_template_v1';

export default function BirthdaysPanel({
  voters,
  systemUsers = [],
  onEditVoter,
  onEditUser,
}: Props) {
  const [filterMode, setFilterMode] = useState<'hoy' | 'mes' | 'todos' | 'sin_fecha'>('mes');
  const [search, setSearch] = useState('');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [templateSavedMsg, setTemplateSavedMsg] = useState(false);
  const [greetedToday, setGreetedToday] = useState<string[]>([]);

  const todayKey = `psp_cumple_enviados_${new Date().toISOString().slice(0, 10)}`;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(todayKey);
      if (saved) setGreetedToday(JSON.parse(saved));
      const savedTpl = localStorage.getItem(TEMPLATE_STORAGE_KEY);
      if (savedTpl && savedTpl.trim()) setTemplate(savedTpl);
    } catch {
      // ignorar si localStorage no está disponible
    }
  }, [todayKey]);

  const handleTemplateChange = (value: string) => {
    setTemplate(value);
    try {
      localStorage.setItem(TEMPLATE_STORAGE_KEY, value);
      setTemplateSavedMsg(true);
      window.setTimeout(() => setTemplateSavedMsg(false), 1800);
    } catch {
      // ignorar
    }
  };

  const resetTemplate = () => {
    handleTemplateChange(DEFAULT_TEMPLATE);
  };

  const markGreeted = (doc: string) => {
    setGreetedToday((prev) => {
      const next = prev.includes(doc) ? prev : [...prev, doc];
      try {
        localStorage.setItem(todayKey, JSON.stringify(next));
      } catch {
        // ignorar
      }
      return next;
    });
  };

  const enriched = useMemo(() => {
    const voterItems = voters.map((v) => ({
      kind: 'votante' as const,
      id: v.id || v.documento,
      documento: v.documento,
      nombre_completo: v.nombre_completo,
      telefono: v.telefono,
      fecha_nacimiento: v.fecha_nacimiento,
      rolLabel: 'Votante',
      voter: v,
      user: undefined as UsuarioSistema | undefined,
      status: getBirthdayStatus(v.fecha_nacimiento),
    }));

    const seenDocs = new Set(voterItems.map((x) => x.documento));
    const userItems = systemUsers
      .filter((u) => u.is_active && !seenDocs.has(u.documento))
      .map((u) => ({
        kind: 'usuario' as const,
        id: u.id || u.documento,
        documento: u.documento,
        nombre_completo: u.nombre_completo,
        telefono: u.telefono,
        fecha_nacimiento: u.fecha_nacimiento,
        rolLabel: u.rol.replace(/_/g, ' '),
        voter: undefined as Votante | undefined,
        user: u,
        status: getBirthdayStatus(u.fecha_nacimiento),
      }));

    return [...voterItems, ...userItems];
  }, [voters, systemUsers]);

  const todayCount = enriched.filter((x) => x.status.isToday).length;
  const monthCount = enriched.filter((x) => x.status.isThisMonth).length;
  const withDateCount = enriched.filter((x) => Boolean(x.fecha_nacimiento)).length;
  const withoutDateCount = enriched.length - withDateCount;

  // Si hay cumpleañeros hoy al abrir, mostrar "Hoy" por defecto si no se ha cambiado
  useEffect(() => {
    if (todayCount > 0) setFilterMode('hoy');
  }, [todayCount]);

  const q = search.trim().toLowerCase();

  const filteredList = useMemo(() => {
    return enriched
      .filter((item) => {
        if (filterMode === 'hoy' && !item.status.isToday) return false;
        if (filterMode === 'mes' && !item.status.isThisMonth) return false;
        if (filterMode === 'todos' && !item.fecha_nacimiento) return false;
        if (filterMode === 'sin_fecha' && item.fecha_nacimiento) return false;
        if (q) {
          return (
            item.nombre_completo.toLowerCase().includes(q) ||
            item.documento.includes(q) ||
            item.rolLabel.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status.isToday && !b.status.isToday) return -1;
        if (!a.status.isToday && b.status.isToday) return 1;
        const dobA = a.fecha_nacimiento || '9999-99-99';
        const dobB = b.fecha_nacimiento || '9999-99-99';
        return dobA.slice(5).localeCompare(dobB.slice(5));
      });
  }, [enriched, filterMode, q]);

  const buildWhatsAppUrl = (item: { telefono: string; nombre_completo: string }) => {
    const cleanTel = (item.telefono || '').replace(/\D/g, '');
    const telWithCode = cleanTel.startsWith('57') ? cleanTel : `57${cleanTel}`;
    const firstName = formatTitleCase(item.nombre_completo);
    const msg = template.replace(/\{NOMBRE\}/gi, firstName);
    return `https://api.whatsapp.com/send?phone=${telWithCode}&text=${encodeURIComponent(msg)}`;
  };

  return (
    <div className="space-y-4">
      {/* Encabezado y Tarjetas de Resumen */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setFilterMode('hoy')}
          className={`p-3.5 rounded-2xl border text-left transition ${
            filterMode === 'hoy'
              ? 'bg-[#3FBC24] text-white border-[#3FBC24] shadow-sm'
              : 'bg-white text-slate-900 border-slate-200 hover:border-[#3FBC24]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider opacity-85">Cumplen Hoy</span>
            <Cake className="w-4 h-4" />
          </div>
          <span className="text-2xl font-black block mt-1">{todayCount}</span>
          <span className="text-[10px] opacity-80">Listos para felicitar</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('mes')}
          className={`p-3.5 rounded-2xl border text-left transition ${
            filterMode === 'mes'
              ? 'bg-[#001E72] text-white border-[#001E72] shadow-sm'
              : 'bg-white text-slate-900 border-slate-200 hover:border-[#001E72]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider opacity-85">Este Mes</span>
            <Calendar className="w-4 h-4" />
          </div>
          <span className="text-2xl font-black block mt-1">{monthCount}</span>
          <span className="text-[10px] opacity-80">Cumpleañeros del mes</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('todos')}
          className={`p-3.5 rounded-2xl border text-left transition ${
            filterMode === 'todos'
              ? 'bg-[#0080FF] text-white border-[#0080FF] shadow-sm'
              : 'bg-white text-slate-900 border-slate-200 hover:border-[#0080FF]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider opacity-85">Con Fecha</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <span className="text-2xl font-black block mt-1">{withDateCount}</span>
          <span className="text-[10px] opacity-80">Votantes registrados</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('sin_fecha')}
          className={`p-3.5 rounded-2xl border text-left transition ${
            filterMode === 'sin_fecha'
              ? 'bg-[#F4BD21] text-[#001E72] border-[#F4BD21] shadow-sm'
              : 'bg-white text-slate-900 border-slate-200 hover:border-[#F4BD21]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider opacity-85">Sin Fecha</span>
            <Users className="w-4 h-4" />
          </div>
          <span className="text-2xl font-black block mt-1">{withoutDateCount}</span>
          <span className="text-[10px] opacity-80">Toca para completar</span>
        </button>
      </div>

      {/* Plantilla Editable de Mensaje Oficial */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-black uppercase tracking-wider text-[#001E72] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#F4BD21]" />
            <span>Mensaje Oficial de Cumpleaños (Editable)</span>
          </label>
          <div className="flex items-center gap-2">
            {templateSavedMsg && (
              <span className="text-[10px] font-bold text-[#166534] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                Guardado ✓
              </span>
            )}
            <button
              type="button"
              onClick={resetTemplate}
              className="text-[10px] font-bold text-slate-600 hover:text-[#001E72] bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded-lg transition"
            >
              Restaurar mensaje oficial
            </button>
          </div>
        </div>
        <textarea
          rows={3}
          value={template}
          onChange={(e) => handleTemplateChange(e.target.value)}
          placeholder="Escribe aquí tu mensaje personalizado de cumpleaños..."
          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-semibold focus:bg-white focus:border-[#0080FF] focus:outline-none"
        />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[10px] text-slate-500">
          <span>
            Usa <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-[#001E72]">{'{NOMBRE}'}</code> para insertar automáticamente el nombre de cada persona. Tu mensaje personalizado se guarda automáticamente.
          </span>
        </div>
      </div>

      {/* Buscador y Lista */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
          <h4 className="text-sm font-black text-slate-900">
            {filterMode === 'hoy'
              ? `Cumpleañeros de Hoy (${filteredList.length})`
              : filterMode === 'mes'
              ? `Cumpleañeros de Este Mes (${filteredList.length})`
              : filterMode === 'todos'
              ? `Todos los Votantes con Fecha (${filteredList.length})`
              : `Votantes Pendientes por Fecha de Nacimiento (${filteredList.length})`}
          </h4>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar persona o cédula..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs font-semibold text-slate-800 focus:bg-white focus:border-[#0080FF] focus:outline-none"
            />
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="text-center py-8 bg-slate-50 rounded-2xl border border-slate-200 text-slate-500 text-xs sm:text-sm space-y-2">
            <p className="font-semibold">
              {filterMode === 'hoy'
                ? 'Hoy no hay votantes registrados cumpliendo años.'
                : filterMode === 'mes'
                ? 'No hay votantes con cumpleaños registrado en este mes todavía.'
                : 'No hay registros en esta vista.'}
            </p>
            {withoutDateCount > 0 && filterMode !== 'sin_fecha' && (
              <button
                type="button"
                onClick={() => setFilterMode('sin_fecha')}
                className="px-3 py-1.5 bg-[#001E72] text-white text-xs font-bold rounded-xl hover:bg-[#001552] transition"
              >
                Completar fechas pendientes ({withoutDateCount})
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredList.map((item) => {
              const { status } = item;
              const isGreeted = greetedToday.includes(item.documento);
              const handleEdit = () => {
                if (item.kind === 'votante' && item.voter) {
                  onEditVoter(item.voter);
                } else if (item.kind === 'usuario' && item.user && onEditUser) {
                  onEditUser(item.user);
                }
              };
              const canEditThis = item.kind === 'votante' || Boolean(onEditUser);

              return (
                <div
                  key={`${item.kind}-${item.id}`}
                  className={`p-3 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition ${
                    status.isToday
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-sm text-slate-900 truncate">
                        {formatTitleCase(item.nombre_completo)}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${
                          item.kind === 'usuario'
                            ? 'bg-amber-50 text-[#854D0E] border border-amber-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.rolLabel}
                      </span>
                      {status.isToday && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#3FBC24] text-white">
                          🎂 ¡CUMPLE HOY!
                        </span>
                      )}
                      {item.fecha_nacimiento && !status.isToday && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#001E72] border border-blue-200">
                          📅 {status.dayMonthLabel}
                        </span>
                      )}
                      {status.ageTurning && (
                        <span className="text-[10px] font-semibold text-slate-500">
                          ({status.ageTurning} años)
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <span className="font-mono">CC: {item.documento}</span> • Tel: {item.telefono}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.fecha_nacimiento ? (
                      <>
                        <a
                          href={buildWhatsAppUrl(item)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => markGreeted(item.documento)}
                          className={`px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 transition active:scale-95 ${
                            isGreeted
                              ? 'bg-emerald-100 text-[#166534] border border-emerald-300'
                              : 'bg-[#3FBC24] hover:bg-[#349e1e] text-white shadow-xs'
                          }`}
                        >
                          {isGreeted ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Felicitado Hoy ✓</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-3.5 h-3.5" />
                              <span>Enviar Felicitación</span>
                            </>
                          )}
                        </a>
                        {canEditThis && (
                          <button
                            type="button"
                            onClick={handleEdit}
                            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                            title="Editar fecha de nacimiento"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    ) : canEditThis ? (
                      <button
                        type="button"
                        onClick={handleEdit}
                        className="px-3 py-2 rounded-xl bg-[#0080FF] hover:bg-[#0070e0] text-white text-xs font-black flex items-center gap-1.5 transition active:scale-95"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Agregar Cumpleaños</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
