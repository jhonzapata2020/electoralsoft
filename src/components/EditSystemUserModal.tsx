'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck
} from 'lucide-react';
import { UsuarioSistema, Rol, JuntaDirectiva, NivelEstudio } from '../types';
import { formatTitleCase } from '../lib/formatters';

interface Props {
  user: UsuarioSistema | null;
  isOpen: boolean;
  onClose: () => void;
  juntas: JuntaDirectiva[];
  actorRol?: Rol;
  onUserUpdated: (updated: UsuarioSistema) => void;
}

export default function EditSystemUserModal({
  user,
  isOpen,
  onClose,
  juntas,
  actorRol = 'gerente_general',
  onUserUpdated,
}: Props) {
  const isSuperAdmin = actorRol === 'gerente_general';
  const [documento, setDocumento] = useState('');
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [rol, setRol] = useState<Rol>('lider_junta_directiva');
  const [juntaId, setJuntaId] = useState<number>(1);
  const [fechaNacimiento, setFechaNacimiento] = useState('');
  const [estudio, setEstudio] = useState<NivelEstudio>('bachiller');
  const [profesion, setProfesion] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDocumento(user.documento || '');
      setNombre(user.nombre_completo || '');
      setTelefono(user.telefono || '');
      setRol(user.rol);
      setJuntaId(user.junta_directiva_id || 1);
      setFechaNacimiento(user.fecha_nacimiento || '');
      setEstudio((user.estudio_realizado as NivelEstudio) || 'bachiller');
      setProfesion(user.profesion || '');
      setNewPassword('');
      setErrorMsg(null);
      setSuccessMsg(null);
    }
  }, [user, isOpen]);

  if (!isOpen || !user) return null;

  const needsJunta = ['secretaria', 'lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial'].includes(rol);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!documento.trim() || !nombre.trim() || !telefono.trim()) {
      setErrorMsg('Documento, nombre completo y teléfono son obligatorios.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const payload: Record<string, unknown> = {
        id: user.id,
        nombre_completo: formatTitleCase(nombre),
        telefono: telefono.trim(),
        fecha_nacimiento: fechaNacimiento || null,
        estudio_realizado: estudio,
        profesion: profesion.trim() ? formatTitleCase(profesion) : null,
      };

      // Solo el Gerente General envía cambios de documento, rol, junta o contraseña
      if (isSuperAdmin) {
        payload.documento = documento.trim();
        payload.rol = rol;
        payload.junta_directiva_id = needsJunta ? Number(juntaId) : null;
        if (newPassword.trim()) {
          payload.password = newPassword.trim();
        }
      }

      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      setSaving(false);

      if (!res.ok) {
        setErrorMsg(data.error || 'No se pudo actualizar el usuario.');
        return;
      }

      setSuccessMsg('¡Usuario actualizado con éxito!');
      onUserUpdated({
        ...user,
        ...data,
        nombre_completo: formatTitleCase(data.nombre_completo || nombre),
      });
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err: any) {
      setSaving(false);
      setErrorMsg('Error de red al actualizar: ' + (err.message || 'Intenta de nuevo'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
      <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-slide-up">
        {/* Cabecera Institucional */}
        <div className="bg-[#001E72] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-white/10 text-[#F4BD21] shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black uppercase tracking-wider truncate">
                Editar Usuario de Estructura
              </h3>
              <p className="text-[11px] text-blue-200 font-medium truncate">
                {isSuperAdmin ? 'Modo Superadmin' : 'Edición de Contacto (Secretaría General)'} • {formatTitleCase(user.nombre_completo)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Formulario Uniforme */}
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-[#166534] rounded-xl text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
              Documento / Cédula *
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              disabled={!isSuperAdmin}
              value={documento}
              onChange={(e) => setDocumento(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 font-mono focus:bg-white focus:border-[#0080FF] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
              Nombre Completo *
            </label>
            <input
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
              Teléfono (WhatsApp) *
            </label>
            <input
              type="tel"
              inputMode="tel"
              required
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 font-mono focus:bg-white focus:border-[#0080FF] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
                Rol en Campaña
              </label>
              <select
                value={rol}
                onChange={(e) => setRol(e.target.value as Rol)}
                disabled={!isSuperAdmin || user.rol === 'gerente_general'}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none disabled:opacity-60"
              >
                {user.rol === 'gerente_general' && (
                  <option value="gerente_general">Gerente General</option>
                )}
                <option value="coordinador">Coordinador(a)</option>
                <option value="secretaria_general">Secretaria General</option>
                <option value="secretaria">Secretaria de Equipo</option>
                <option value="lider_junta_directiva">Líder Junta Directiva</option>
                <option value="lider_equipo_operativo">Líder Equipo Operativo</option>
                <option value="lider_barrial">Líder Barrial</option>
                <option value="lider_veredal">Líder Veredal</option>
              </select>
            </div>

            {needsJunta && (
              <div>
                <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
                  Junta / Equipo (1 a 11)
                </label>
                <select
                  value={juntaId}
                  onChange={(e) => setJuntaId(Number(e.target.value))}
                  disabled={!isSuperAdmin}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none disabled:opacity-60"
                >
                  {juntas.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
                Nivel de Estudios
              </label>
              <select
                value={estudio}
                onChange={(e) => setEstudio(e.target.value as NivelEstudio)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none"
              >
                <option value="primaria">Primaria</option>
                <option value="bachiller">Bachiller</option>
                <option value="tecnico">Técnico</option>
                <option value="tecnologo">Tecnólogo</option>
                <option value="profesional">Profesional</option>
                <option value="posgrado">Posgrado</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
                Profesión u Oficio
              </label>
              <input
                type="text"
                value={profesion}
                onChange={(e) => setProfesion(e.target.value)}
                placeholder="Ej. Secretaria, Abogado..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
              Fecha de Nacimiento (Cumpleaños)
            </label>
            <input
              type="date"
              value={fechaNacimiento}
              onChange={(e) => setFechaNacimiento(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none"
            />
          </div>

          {isSuperAdmin && (
            <div>
              <label className="text-xs font-black uppercase text-slate-700 tracking-wider block mb-1">
                Nueva Contraseña (Opcional)
              </label>
              <input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Dejar en blanco para mantener la actual"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-[#0080FF] focus:outline-none"
              />
            </div>
          )}

          <div className="pt-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 bg-[#001E72] hover:bg-[#001552] text-white font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition active:scale-95 shadow-sm disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition"
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
