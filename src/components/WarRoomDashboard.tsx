'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { UsuarioSistema, Votante, Rol, NivelEstudio } from '../types';
import { getCachedTerritory } from '../lib/offline-sync';
import {
  Flame,
  Award,
  Users,
  Download,
  Activity,
  LogOut,
  MapPin,
  TrendingUp,
  UserPlus,
  Search,
  Filter,
  CheckCircle2,
  AlertTriangle,
  Send,
  Lock,
  Phone,
  ShieldCheck,
  UserCheck,
  UserX,
  Sliders,
  BarChart3,
  Printer,
  RefreshCw,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  X,
  RotateCcw,
  Sparkles,
  SlidersHorizontal,
  Pencil,
  Trash2
} from 'lucide-react';
import VoterFilterTopBar from './VoterFilterTopBar';
import VoterFilterSidebar, {
  VoterFilterState,
  initialFilterState,
  countActiveFilters
} from './VoterFilterSidebar';
import VoterRegistrationModal from './VoterRegistrationModal';
import ReportPdfModal from './ReportPdfModal';
import ContactInspectorDrawer from './ContactInspectorDrawer';
import EditVoterModal from './EditVoterModal';
import TerritoryDrilldownModal, { DrilldownTarget } from './TerritoryDrilldownModal';
import InlineTerritoryBreakdown from './InlineTerritoryBreakdown';
import BirthdaysPanel from './BirthdaysPanel';
import EditSystemUserModal from './EditSystemUserModal';
import { formatTitleCase } from '../lib/formatters';
import { getBirthdayStatus } from '../lib/voter-metadata';
import {
  OFFICIAL_GENERAL_GOAL,
  computeDashboardSummary,
  DashboardSummary,
} from '../lib/dashboard-metrics';

interface Props {
  currentUser: UsuarioSistema;
  allVoters: Votante[];
  onLogout: () => void;
  onVoterAdded: (v: Votante) => void;
}

export default function WarRoomDashboard({ currentUser, allVoters, onLogout, onVoterAdded }: Props) {
  const [activeTab, setActiveTab] = useState<'resumen' | 'equipos' | 'usuarios' | 'censo' | 'cumpleanos'>('resumen');
  const [systemUsers, setSystemUsers] = useState<UsuarioSistema[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('todos');
  const [drilldownTarget, setDrilldownTarget] = useState<DrilldownTarget | null>(null);
  const [editingSystemUser, setEditingSystemUser] = useState<UsuarioSistema | null>(null);
  const [estudioFilter, setEstudioFilter] = useState<string>('todos');

  // Datos en vivo sincronizados bajo demanda (sin descargar el censo completo en cada carga inicial)
  const [liveVoters, setLiveVoters] = useState<Votante[]>(allVoters);
  const [fullVotersLoaded, setFullVotersLoaded] = useState(allVoters.length > 0);
  const [pagedVoters, setPagedVoters] = useState<Votante[]>([]);
  const [pagedTotal, setPagedTotal] = useState<number>(0);
  const [loadingPage, setLoadingPage] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modales
  const [voterModalOpen, setVoterModalOpen] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [editingVoter, setEditingVoter] = useState<Votante | null>(null);

  // Inspector Lateral de Simpatizante (Estilo Aristotle CRUD)
  const [selectedVoter, setSelectedVoter] = useState<Votante | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [voterViewMode, setVoterViewMode] = useState<'tabla' | 'tarjetas'>('tabla');

  // Filtros Avanzados y Paginación Estilo Aristóteles Campaign Manager
  const [filters, setFilters] = useState<VoterFilterState>(initialFilterState);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Profesiones detectadas en tiempo real para autocompletado y banco de hojas de vida
  const availableProfessions = useMemo<[string, number][]>(() => {
    const map: Record<string, number> = {};
    liveVoters.forEach((v) => {
      if (v.profesion && v.profesion.trim()) {
        const clean = formatTitleCase(v.profesion.trim());
        map[clean] = (map[clean] || 0) + 1;
      }
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [liveVoters]);

  // Formulario nuevo usuario
  const [newNombre, setNewNombre] = useState('');
  const [newDoc, setNewDoc] = useState('');
  const [newTel, setNewTel] = useState('');
  const [newRol, setNewRol] = useState<Rol>('secretaria');
  const [newJuntaId, setNewJuntaId] = useState<number>(1);
  const [newFechaNacimiento, setNewFechaNacimiento] = useState('');
  const [newEstudio, setNewEstudio] = useState<NivelEstudio>('bachiller');
  const [newProfesion, setNewProfesion] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [createdUserSuccess, setCreatedUserSuccess] = useState<{
    nombre: string;
    doc: string;
    tel: string;
    pass: string;
    rol: string;
  } | null>(null);

  // Meta Oficial General de Censo para Janier Lloreda en Turbo
  const metaMagica = OFFICIAL_GENERAL_GOAL;
  const territory = useMemo(() => getCachedTerritory(), []);
  const [serverSummary, setServerSummary] = useState<DashboardSummary | null>(null);

  // Vista del Tablero de los 11 Equipos (Gráfico o Tarjetas)
  const [viewMode, setViewMode] = useState<'grafico' | 'tarjetas'>('grafico');
  // Filtro de la Gráfica Central de Barrios (Estilo Aristotle)
  const [chartFilter, setChartFilter] = useState<'juntas' | 'equipos' | 'top_barrios' | 'reforzar'>('juntas');
  // Vista del Censo (Tabla o Tarjetas estilo Aristotle)


  const loadAllUsers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/users', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setSystemUsers(data as UsuarioSistema[]);
      }
    } catch (err) {
      console.error('Error cargando usuarios', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchSummaryOnly = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard/summary', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as DashboardSummary;
        setServerSummary(data);
      }
    } catch (err) {
      console.warn('Error cargando resumen del tablero', err);
    }
  }, []);

  const ensureFullVotersLoaded = useCallback(async (force = false): Promise<Votante[]> => {
    if (fullVotersLoaded && !force && liveVoters.length > 0) {
      return liveVoters;
    }
    try {
      const res = await fetch('/api/voters', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setLiveVoters(data as Votante[]);
          setFullVotersLoaded(true);
          return data as Votante[];
        }
      }
    } catch (err) {
      console.warn('Error cargando listado autorizado de votantes', err);
    }
    return liveVoters;
  }, [fullVotersLoaded, liveVoters]);

  const fetchPagedVoters = useCallback(async () => {
    setLoadingPage(true);
    try {
      const params = new URLSearchParams({
        paginated: 'true',
        page: String(currentPage),
        limit: String(pageSize),
      });
      if (filters.search.trim()) params.set('search', filters.search.trim());
      if (filters.zona !== 'todas') params.set('zona', filters.zona);
      if (filters.juntaId !== 'todas') params.set('junta_id', String(filters.juntaId));
      if (filters.estudio !== 'todos') params.set('estudio', filters.estudio);
      if (filters.profesion.trim()) params.set('profesion', filters.profesion.trim());
      if (filters.liderId !== 'todos') params.set('registrado_por', filters.liderId);

      const res = await fetch(`/api/voters?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.items)) {
          setPagedVoters(data.items as Votante[]);
          setPagedTotal(typeof data.total === 'number' ? data.total : data.items.length);
        }
      }
    } catch (err) {
      console.warn('Error cargando página del censo', err);
    } finally {
      setLoadingPage(false);
    }
  }, [currentPage, pageSize, filters]);

  const fetchLiveVoters = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        fetchSummaryOnly(),
        loadAllUsers(),
        activeTab === 'censo' ? fetchPagedVoters() : Promise.resolve(),
        fullVotersLoaded ? ensureFullVotersLoaded(true) : Promise.resolve(),
      ]);
    } catch (err) {
      console.warn('Error sincronizando tablero', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    // Carga inicial ligera: solo agregados de /api/dashboard/summary y estructura de /api/users (sin descargar el censo completo)
    loadAllUsers();
    fetchSummaryOnly();
  }, [fetchSummaryOnly]);

  // Paginación real en servidor cuando el usuario navega o filtra la pestaña Censo
  useEffect(() => {
    if (activeTab === 'censo') {
      fetchPagedVoters();
    }
  }, [activeTab, fetchPagedVoters]);

  // Cargar listado bajo demanda solo al abrir Cumpleaños, Reporte PDF, Drilldown o filtros territoriales locales
  useEffect(() => {
    const needsFullForLocalFilter =
      activeTab === 'censo' &&
      (filters.barrioId !== 'todos' ||
        filters.corregimientoId !== 'todos' ||
        filters.veredaId !== 'todas' ||
        filters.telefono !== 'todos');
    if (activeTab === 'cumpleanos' || pdfModalOpen || drilldownTarget || needsFullForLocalFilter) {
      ensureFullVotersLoaded();
    }
  }, [activeTab, pdfModalOpen, drilldownTarget, filters, ensureFullVotersLoaded]);

  useEffect(() => {
    if (allVoters && allVoters.length > 0) {
      setLiveVoters((prev) => {
        const map = new Map<string, Votante>();
        prev.forEach((v) => map.set(v.documento, v));
        allVoters.forEach((v) => map.set(v.documento, v));
        return Array.from(map.values());
      });
    }
  }, [allVoters]);

  const handleInternalVoterAdded = (v: Votante) => {
    setLiveVoters((prev) => [v, ...prev.filter((item) => item.documento !== v.documento)]);
    onVoterAdded(v);
    fetchSummaryOnly();
  };

  const handleDeleteVoter = async (voter: Votante) => {
    if (currentUser.rol !== 'gerente_general') return;
    const confirmed = confirm(
      `¿Seguro que deseas eliminar a ${formatTitleCase(voter.nombre_completo)} (CC ${voter.documento}) del censo?\n\nEsta acción es exclusiva del Gerente General y no se puede deshacer.`
    );
    if (!confirmed) return;

    try {
      const res = await fetch('/api/voters', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: voter.id,
          documento: voter.documento,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        alert(err.error || 'No se pudo eliminar el registro.');
        return;
      }
      setLiveVoters((prev) => prev.filter((item) => item.documento !== voter.documento));
      fetchSummaryOnly();
      if (selectedVoter?.documento === voter.documento) {
        setInspectorOpen(false);
        setSelectedVoter(null);
      }
    } catch (err: any) {
      alert('Error de red al eliminar: ' + (err.message || 'Intenta de nuevo'));
    }
  };

  // Motor único de métricas consistentes (tarjetas, gráficas, pestañas y exportaciones)
  const localSummary = useMemo(
    () => computeDashboardSummary(liveVoters, systemUsers, territory),
    [liveVoters, systemUsers, territory]
  );

  // Si aún no llega el censo completo pero el resumen del servidor ya respondió, usarlo para las tarjetas
  const summary = liveVoters.length > 0 || !serverSummary ? localSummary : serverSummary;

  const totalVotos = summary.totalVotantes;
  const porcentajeDisplay = summary.porcentajeMeta.display;
  const porcentajeBarra = summary.porcentajeMeta.barPercent;
  const votosUrbanos = summary.urbanos;
  const votosRurales = summary.rurales;
  const juntasStats = summary.juntas;
  const equiposStats = summary.equipos;
  const barrioStats = summary.barrios;

  // Top barrios con más votantes (Fuerza)
  const topBarrios = useMemo(
    () => [...barrioStats].sort((a, b) => b.votos - a.votos),
    [barrioStats]
  );

  // Barrios por reforzar (los que tienen menor votación)
  const barriosPorReforzar = useMemo(
    () => [...barrioStats].sort((a, b) => a.votos - b.votos),
    [barrioStats]
  );

  // Barrio líder actual (si no hay votos aún, mostrar aviso limpio)
  const barrioLider = summary.barrioLider.votos > 0
    ? summary.barrioLider
    : { nombre: 'En proceso de censo', votos: 0 };

  // Cantidad de barrios que ya tienen votantes reales
  const barriosConVotos = summary.barriosConVotos;

  // Datos para la gráfica central según el filtro seleccionado
  const chartItems = chartFilter === 'top_barrios'
    ? topBarrios.slice(0, 10).map((b: any) => ({
        id: b.id,
        nombre: b.nombre,
        nombreCompleto: b.nombre,
        votos: b.votos,
        tipo: 'barrio' as const,
      }))
    : chartFilter === 'reforzar'
    ? barriosPorReforzar.slice(0, 10).map((b: any) => ({
        id: b.id,
        nombre: b.nombre,
        nombreCompleto: b.nombre,
        votos: b.votos,
        tipo: 'barrio' as const,
      }))
    : chartFilter === 'equipos'
    ? equiposStats.map((eq: any) => ({
        id: eq.id,
        nombre: eq.nombreCorte,
        nombreCompleto: eq.nombreCompleto,
        votos: eq.votos,
        lideresJD: eq.lideresJD,
        lideresOp: eq.lideresOp,
        lideresTotal: eq.lideresTotal,
        metaLideres: eq.metaLideres,
        metaVotos: eq.metaVotos,
        tipo: 'equipo' as const,
      }))
    : juntasStats.map((js: any) => ({
        id: js.id,
        nombre: js.nombreCorte,
        nombreCompleto: js.nombreCompleto,
        votos: js.votos,
        lideresJD: js.lideresJD,
        lideresTotal: js.lideresTotal,
        metaLideres: js.metaLideres,
        metaVotos: js.metaVotos,
        tipo: 'junta' as const,
      }));

  const chartMaxVal = Math.max(
    ...chartItems.map((item: any) => item.votos || 0),
    chartFilter === 'juntas' ? 25 : chartFilter === 'equipos' ? 50 : 20
  );

  const handleCreateSystemUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const docTrimmed = newDoc.trim();
    if (!newNombre.trim() || !docTrimmed || !newTel.trim()) {
      alert('Completa los campos obligatorios');
      return;
    }

    // Validación rápida de unicidad de cédula en frontend (usuarios + votantes)
    const dupUser = systemUsers.find((u) => String(u.documento).trim() === docTrimmed);
    if (dupUser) {
      alert(
        `No se puede registrar: la cédula ${docTrimmed} ya pertenece a ${dupUser.nombre_completo} (${dupUser.rol.replace(/_/g, ' ')}). Solo se permite una vez por cédula.`
      );
      return;
    }
    const dupVoter = liveVoters.find((v) => String(v.documento).trim() === docTrimmed);
    if (dupVoter) {
      alert(
        `No se puede registrar: la cédula ${docTrimmed} ya está registrada en el censo de votantes (${dupVoter.nombre_completo}).`
      );
      return;
    }

    // BLINDAJE: Solo el Gerente General (Janier) puede crear otro Gerente General
    if (newRol === 'gerente_general' && currentUser.rol !== 'gerente_general') {
      alert('Permiso denegado: Solo el Gerente General puede asignar este rol de máxima autoridad.');
      return;
    }

    setSavingUser(true);
    const pass = newPassword.trim() || newDoc.trim();

    const payload = {
      documento: newDoc.trim(),
      nombre_completo: newNombre.trim(),
      telefono: newTel.trim(),
      password: pass,
      fecha_nacimiento: newFechaNacimiento || null,
      estudio_realizado: newEstudio,
      profesion: newProfesion.trim() ? formatTitleCase(newProfesion) : null,
      rol: newRol,
      zona: 'urbano',
      junta_directiva_id: ['secretaria', 'lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial'].includes(newRol) ? Number(newJuntaId) : null,
      lider_inmediato_id: currentUser.id,
      meta_minima: newRol === 'secretaria' ? 500 : 1000,
      is_active: true,
    };

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await res.json();
      setSavingUser(false);

      if (!res.ok) {
        alert(result.error || 'Error creando usuario en el sistema.');
      } else {
        const created = result as UsuarioSistema;
        setSystemUsers([created, ...systemUsers]);
        setCreatedUserSuccess({
          nombre: created.nombre_completo,
          doc: created.documento,
          tel: created.telefono,
          pass: pass,
          rol: created.rol.replace(/_/g, ' '),
        });
        setNewNombre('');
        setNewDoc('');
        setNewTel('');
        setNewFechaNacimiento('');
        setNewEstudio('bachiller');
        setNewProfesion('');
        setNewPassword('');
      }
    } catch (err: any) {
      setSavingUser(false);
      alert('Error de red al crear usuario: ' + (err.message || 'Intenta de nuevo'));
    }
  };

  const toggleUserStatus = async (user: UsuarioSistema) => {
    if (currentUser.rol !== 'gerente_general') {
      alert('Acción bloqueada: Solo el Gerente General puede dar de baja o reactivar usuarios.');
      return;
    }
    if (user.rol === 'gerente_general') {
      alert('Acción bloqueada: Ningún rol puede dar de baja al Gerente General.');
      return;
    }

    const newStatus = !user.is_active;
    const confirmMsg = newStatus
      ? `¿Deseas activar a ${user.nombre_completo}?`
      : `¿Deseas dar de baja a ${user.nombre_completo}? No podrá ingresar al software.`;

    if (!confirm(confirmMsg)) return;

    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: user.id,
          is_active: newStatus,
        }),
      });

      if (!res.ok) {
        const result = await res.json();
        alert('Error actualizando estado: ' + (result.error || 'Intenta de nuevo'));
      } else {
        setSystemUsers(systemUsers.map((u) => (u.id === user.id ? { ...u, is_active: newStatus } : u)));
      }
    } catch (err: any) {
      alert('Error de red: ' + err.message);
    }
  };

  const getWhatsAppLink = (tel: string, nombre: string, doc: string, pass: string, rolName: string) => {
    const cleanTel = tel.replace(/\D/g, '');
    const telWithCode = cleanTel.startsWith('57') ? cleanTel : `57${cleanTel}`;
    const text = `Hola ${nombre}, te damos la bienvenida a la plataforma oficial de la Campaña de Janier Lloreda (SOMOS NUEVAS ACCIONES).

Tus credenciales de acceso para tu rol de ${rolName} son:
👤 Usuario (Cédula): ${doc}
🔑 Contraseña: ${pass}

Ingresa aquí:
${typeof window !== 'undefined' ? window.location.origin : 'https://electoralsoft.vercel.app'}`;

    return `https://api.whatsapp.com/send?phone=${telWithCode}&text=${encodeURIComponent(text)}`;
  };

  const exportToExcel = async () => {
    const votersToExport = await ensureFullVotersLoaded();
    const usersMap = new Map(systemUsers.map((u) => [u.id, u]));
    const barriosMap = new Map(territory.barrios.map((b: any) => [Number(b.id), b.nombre]));
    const veredasMap = new Map(territory.veredas.map((ver: any) => [Number(ver.id), ver.nombre]));

    const headers = [
      '#',
      'Tipo / Rol en Campaña',
      'Cédula',
      'Nombre Completo',
      'Teléfono',
      'Nivel Estudio',
      'Profesión / Oficio',
      'Fecha Nacimiento',
      'Zona',
      'Barrio / Vereda',
      'Junta / Equipo Operativo',
      'Registrado Por',
      'Rol Registrador',
      'Fecha Registro',
    ];

    const escapeCsvCell = (val: unknown) => {
      const str = String(val ?? '');
      // Prevenir inyección de fórmulas en Excel (CSV formula injection)
      const safeStr = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safeStr.replace(/"/g, '""')}"`;
    };

    const seenDocs = new Set<string>();
    const allRowsData: unknown[][] = [];

    // 1. Todos los simpatizantes del censo de votantes
    for (const v of votersToExport) {
      const docKey = String(v.documento || '').trim();
      if (docKey) {
        if (seenDocs.has(docKey)) continue;
        seenDocs.add(docKey);
      }
      const regUser = v.registrado_por ? usersMap.get(v.registrado_por) : undefined;
      const barrioReal =
        v.barrio_nombre ||
        v.vereda_nombre ||
        (v.barrio_id ? barriosMap.get(Number(v.barrio_id)) || `Barrio ${v.barrio_id}` : '') ||
        (v.vereda_id ? veredasMap.get(Number(v.vereda_id)) || `Vereda ${v.vereda_id}` : '') ||
        'N/A';

      allRowsData.push([
        allRowsData.length + 1,
        'Simpatizante (Votante)',
        v.documento,
        formatTitleCase(v.nombre_completo),
        v.telefono,
        v.estudio_realizado || 'N/A',
        v.profesion ? formatTitleCase(v.profesion) : 'N/A',
        v.fecha_nacimiento || 'N/A',
        v.zona,
        barrioReal,
        v.junta_directiva_id ? `Junta / Equipo #${v.junta_directiva_id}` : 'Rural / General',
        regUser ? formatTitleCase(regUser.nombre_completo) : v.registrador_nombre || 'N/A',
        regUser ? regUser.rol.replace(/_/g, ' ') : 'N/A',
        v.created_at ? new Date(v.created_at).toLocaleString('es-CO') : 'N/A',
      ]);
    }

    // 2. Todos los usuarios activos de la estructura (sin duplicar cédulas)
    for (const u of systemUsers) {
      if (!u.is_active) continue;
      const docKey = String(u.documento || '').trim();
      if (docKey) {
        if (seenDocs.has(docKey)) continue;
        seenDocs.add(docKey);
      }
      const barrioReal =
        (u.barrio_id ? barriosMap.get(Number(u.barrio_id)) || `Barrio ${u.barrio_id}` : '') ||
        (u.vereda_id ? veredasMap.get(Number(u.vereda_id)) || `Vereda ${u.vereda_id}` : '') ||
        'Turbo';

      allRowsData.push([
        allRowsData.length + 1,
        `Estructura: ${formatTitleCase(u.rol.replace(/_/g, ' '))}`,
        u.documento,
        formatTitleCase(u.nombre_completo),
        u.telefono,
        u.estudio_realizado || 'N/A',
        u.profesion ? formatTitleCase(u.profesion) : 'N/A',
        u.fecha_nacimiento || 'N/A',
        u.zona || 'urbano',
        barrioReal,
        u.junta_directiva_id ? `Junta / Equipo #${u.junta_directiva_id}` : 'Comando General',
        'Estructura Oficial',
        u.rol.replace(/_/g, ' '),
        u.created_at ? new Date(u.created_at).toLocaleString('es-CO') : 'N/A',
      ]);
    }

    const rows = allRowsData.map((cols) => cols.map(escapeCsvCell).join(','));

    // UTF-8 BOM para que Excel abra acentos y ñ correctamente sin dependencias vulnerables
    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Censo_Completo_Janier_Lloreda_Turbo_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 pb-20 font-sans">
      {/* Cinta Tricolor Bandera de Turbo */}
      <div className="w-full h-1.5 flex">
        <div className="h-full w-1/3 bg-[#F4BD21]" />
        <div className="h-full w-1/3 bg-[#3FBC24]" />
        <div className="h-full w-1/3 bg-[#0080FF]" />
      </div>

      {/* Barra Superior de Alerta / Contexto */}
      <div className="bg-[#001E72] text-white px-3 sm:px-4 py-1.5 text-xs border-b border-white/10">
        <div className="flex items-center justify-between max-w-7xl mx-auto w-full text-[10px] sm:text-[11px]">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-[#3FBC24] animate-pulse" />
            <span className="font-bold uppercase tracking-wider text-[#00CFFF]">SISTEMA ELECTORAL</span>
            <span className="hidden sm:inline text-slate-300">• Turbo 2026</span>
          </div>
          <div className="text-slate-300">
            <span className="hidden sm:inline">Comando: </span>
            <strong className="text-white font-bold">{currentUser.nombre_completo}</strong>
          </div>
        </div>
      </div>

      {/* Header Institucional Responsive Adaptado a Móvil y Desktop */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4">
          
          {/* Branding Oficial */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 bg-slate-50 border border-slate-200/80 px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-xl sm:rounded-2xl shadow-xs">
              <img
                src="/logo-janier.png"
                alt="Janier Lloreda Valencia"
                className="h-8 sm:h-12 w-auto object-contain"
              />
              <div className="h-6 sm:h-8 w-px bg-slate-300 hidden sm:block" />
              <img
                src="/logo-somos.png"
                alt="SOMOS Nuevas Acciones"
                className="h-6 sm:h-9 w-auto object-contain hidden sm:block"
              />
            </div>
            <div className="hidden lg:block pl-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-[#001E72] bg-[#F4BD21] px-2 py-0.5 rounded">
                  TURBO 2026
                </span>
                <span className="text-[10px] font-black uppercase tracking-widest text-[#3FBC24]">
                  SALA DE COMANDO
                </span>
              </div>
              <span className="text-xs font-black text-slate-800 tracking-tight block">
                Control Territorial • 11 Equipos
              </span>
            </div>
          </div>

          {/* Botones de Acción: En Desktop completos, en Móvil compactos */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            
            {/* Botón Desktop 1: Alta Usuario (Amarillo Turbo #F4BD21) */}
            <button
              onClick={() => {
                setCreatedUserSuccess(null);
                setUserModalOpen(true);
              }}
              className="hidden sm:flex px-3.5 py-2 bg-[#F4BD21] hover:bg-[#e0ac1a] text-[#001E72] rounded-xl text-xs font-black uppercase tracking-wider items-center gap-1.5 shadow-xs transition active:scale-95"
            >
              <UserPlus className="w-4 h-4 text-[#001E72]" />
              <span>Crear Usuario</span>
            </button>

            {/* Botón Desktop 2: Nuevo Votante (Verde Turbo #3FBC24) */}
            <button
              onClick={() => setVoterModalOpen(true)}
              className="hidden sm:flex px-3.5 py-2 bg-[#3FBC24] hover:bg-[#349e1e] text-white rounded-xl text-xs font-black uppercase tracking-wider items-center gap-1.5 shadow-xs transition active:scale-95"
            >
              <UserCheck className="w-4 h-4" />
              <span>Nuevo Votante</span>
            </button>

            {/* Botón Reporte PDF */}
            <button
              onClick={() => setPdfModalOpen(true)}
              className="p-2 sm:px-3 sm:py-2 bg-blue-50 hover:bg-blue-100 text-[#001E72] rounded-xl text-xs font-bold flex items-center gap-1.5 transition border border-blue-200 shadow-xs active:scale-95"
              title="Ver Reporte Oficial en PDF / Imprimir"
            >
              <Printer className="w-4 h-4 text-[#0080FF]" />
              <span className="hidden md:inline">Reporte PDF</span>
            </button>

            {/* Botón Excel */}
            <button
              onClick={exportToExcel}
              className="p-2 sm:px-3 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition border border-slate-200"
              title="Descargar censo en Excel"
            >
              <Download className="w-4 h-4 text-[#001E72]" />
              <span className="hidden md:inline">Excel</span>
            </button>

            {/* Botón Salir */}
            <button
              onClick={onLogout}
              className="p-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl transition border border-red-200"
              title="Cerrar Sesión"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-3 sm:pt-5 space-y-4 sm:space-y-5">
        
        {/* BOTONERA MÓVIL PRINCIPAL (Para que la secretaria cree usuarios y registre votantes de inmediato) */}
        <div className="sm:hidden space-y-2 pt-1">
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                setCreatedUserSuccess(null);
                setUserModalOpen(true);
              }}
              className="w-full py-2.5 px-3 bg-[#F4BD21] active:bg-[#e0ac1a] text-[#001E72] rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition"
            >
              <UserPlus className="w-4 h-4 text-[#001E72]" />
              <span>Crear Usuario</span>
            </button>

            <button
              onClick={() => setVoterModalOpen(true)}
              className="w-full py-2.5 px-3 bg-[#3FBC24] active:bg-[#349e1e] text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition"
            >
              <UserCheck className="w-4 h-4" />
              <span>Nuevo Votante</span>
            </button>
          </div>

          {/* Botón Móvil: Ver Reporte Oficial en PDF */}
          <button
            onClick={() => setPdfModalOpen(true)}
            className="w-full py-2 px-3 bg-white border border-[#0080FF]/30 hover:bg-blue-50 text-[#001E72] rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-xs active:scale-95 transition"
          >
            <Printer className="w-4 h-4 text-[#0080FF]" />
            <span>Ver Reporte Oficial en PDF (Voltear Celular)</span>
          </button>
        </div>

        {/* ========================================================================= */}
        {/* ENCABEZADO Y FILA SUPERIOR: MÉTRICAS ESTILO ARISTÓTELES (FULL-WIDTH EN MÓVIL) */}
        {/* ========================================================================= */}
        <div className="space-y-3.5">
          {/* Saludo Ejecutivo estilo Aristóteles con Botón En Vivo */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                ¡Hola, {currentUser.nombre_completo.split(' ')[0]}! 👋
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Sala de Mando y Control Electoral • Distrito de Turbo 2026
              </p>
            </div>
            
            <button
              onClick={fetchLiveVoters}
              disabled={isRefreshing}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 active:scale-95 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition border border-slate-200 shadow-xs shrink-0"
              title="Sincronizar datos en vivo de la base de datos"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#0080FF] ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="text-xs font-bold text-slate-800">{isRefreshing ? 'Actualizando...' : 'En Vivo'}</span>
              <span className="w-2 h-2 rounded-full bg-[#3FBC24] animate-pulse" />
            </button>
          </div>

          {/* TARJETAS ESTILO ARISTÓTELES: 1 COLUMNA EN MÓVIL (ESPACIOSAS Y LEGIBLES), 4 EN COMPUTADOR */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
            
            {/* Tarjeta 1: Censo Registrado (Celeste Aristóteles #E0F2FE con borde #38BDF8) */}
            <div className="bg-[#E0F2FE] border-2 border-[#38BDF8] rounded-2xl p-4 shadow-sm flex flex-col justify-between transition hover:shadow-md">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-[#0369A1] tracking-wider uppercase">
                    Censo Registrado
                  </span>
                  <span className="text-[10px] font-black bg-[#0284C7] text-white px-2 py-0.5 rounded-md shadow-xs">
                    META {metaMagica.toLocaleString('es-CO')}
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black text-slate-950 mt-1">
                  {summary.totalCensoGeneral.toLocaleString('es-CO')}{' '}
                  <span className="text-xs font-bold text-[#0369A1]">
                    simpatizantes ({porcentajeDisplay})
                  </span>
                </div>
                <div className="text-[11px] font-bold text-[#0369A1] mt-0.5">
                  Votantes: <strong>{totalVotos.toLocaleString('es-CO')}</strong> + Estructura activa:{' '}
                  <strong>{summary.usuariosActivosEnCenso.toLocaleString('es-CO')}</strong>
                </div>
                <div className="w-full h-1.5 bg-white/80 rounded-full overflow-hidden mt-2 border border-[#38BDF8]/40">
                  <div
                    className="h-full bg-[#0284C7] transition-all duration-300"
                    style={{ width: `${porcentajeBarra}%` }}
                  />
                </div>
              </div>
              <div className="text-xs text-[#0369A1] font-bold pt-2 border-t border-[#38BDF8]/40 mt-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span>Urbana: <strong>{votosUrbanos.toLocaleString('es-CO')}</strong></span>
                  <span>•</span>
                  <span>Corregimientos: <strong>{votosRurales.toLocaleString('es-CO')}</strong></span>
                </div>
                {(summary.sinBarrioAsignado > 0 || summary.sinJuntaUrbanaAsignada > 0) && (
                  <div className="text-[10px] text-amber-800 bg-amber-100/80 border border-amber-300/70 rounded-md px-2 py-0.5 flex items-center justify-between">
                    <span>Sin barrio/vereda: <strong>{summary.sinBarrioAsignado}</strong></span>
                    {summary.sinJuntaUrbanaAsignada > 0 && (
                      <span>Sin junta: <strong>{summary.sinJuntaUrbanaAsignada}</strong></span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Tarjeta 2: Barrio Líder (Durazno / Peach Aristóteles #FFEDD5 con borde #FB923C) */}
            <div className="bg-[#FFEDD5] border-2 border-[#FB923C] rounded-2xl p-4 shadow-sm flex flex-col justify-between transition hover:shadow-md">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-[#9A3412] tracking-wider uppercase">
                    Barrio Líder
                  </span>
                  <span className="text-[10px] font-black bg-[#EA580C] text-white px-2 py-0.5 rounded-md shadow-xs">
                    FUERZA #1
                  </span>
                </div>
                <div className="text-xl sm:text-2xl font-black text-slate-950 mt-1 truncate" title={barrioLider.nombre}>
                  {barrioLider.nombre}
                </div>
              </div>
              <div className="text-xs text-[#9A3412] font-bold pt-2 border-t border-[#FB923C]/40 mt-2.5">
                {barrioLider.votos} simpatizantes confirmados
              </div>
            </div>

            {/* Tarjeta 3: Cobertura de Barrios (Amarillo Oro Aristóteles #FEF9C3 con borde #FACC15) */}
            <div className="bg-[#FEF9C3] border-2 border-[#EAB308] rounded-2xl p-4 shadow-sm flex flex-col justify-between transition hover:shadow-md">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-[#854D0E] tracking-wider uppercase">
                    Cobertura de Barrios
                  </span>
                  <span className="text-[10px] font-black bg-[#CA8A04] text-white px-2 py-0.5 rounded-md shadow-xs">
                    40 BARRIOS
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black text-slate-950 mt-1">
                  {barriosConVotos}{' '}
                  <span className="text-xs font-bold text-[#854D0E]">
                    con presencia de 40
                  </span>
                </div>
              </div>
              <div className="text-xs text-[#854D0E] font-bold pt-2 border-t border-[#EAB308]/40 mt-2.5 flex items-center justify-between">
                <span>Por reforzar: <strong className="text-slate-950 font-black">{40 - barriosConVotos} barrios</strong></span>
                <span className="text-[11px] text-[#A16207]">Turbo Urbano</span>
              </div>
            </div>

            {/* Tarjeta 4: Comando Activo & Estructura (Verde Menta Aristóteles #DCFCE7 con borde #4ADE80) */}
            <div className="bg-[#DCFCE7] border-2 border-[#4ADE80] rounded-2xl p-4 shadow-sm flex flex-col justify-between transition hover:shadow-md">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-black text-[#166534] tracking-wider uppercase">
                    Comando Activo
                  </span>
                  <button
                    onClick={() => setUserModalOpen(true)}
                    className="px-2.5 py-0.5 bg-[#F4BD21] hover:bg-[#e0ac1a] text-[#001E72] text-[11px] font-black rounded-lg shadow-xs transition"
                  >
                    Admin
                  </button>
                </div>
                <div className="text-lg sm:text-xl font-black text-slate-950 mt-1 truncate">
                  {currentUser.nombre_completo}
                </div>
                <div className="text-xs text-[#166534] font-bold capitalize">
                  {currentUser.rol.replace(/_/g, ' ')}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[#166534] font-bold pt-2 border-t border-[#4ADE80]/40 mt-2.5">
                <span><strong>{systemUsers.length}</strong> mandos en estructura</span>
                <span className="text-[#15803D] font-black flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#16A34A] animate-pulse"></span> En línea
                </span>
              </div>
            </div>

          </div>
        </div>

        {/* Pestañas de Navegación con Scroll Horizontal Suave en Móvil */}
        <div className="flex border-b border-slate-200 text-xs font-bold text-slate-500 gap-4 sm:gap-6 overflow-x-auto whitespace-nowrap pb-1">
          <button
            onClick={() => setActiveTab('resumen')}
            className={`pb-2 transition border-b-2 shrink-0 ${
              activeTab === 'resumen'
                ? 'border-[#0080FF] text-[#0080FF]'
                : 'border-transparent hover:text-slate-800'
            }`}
          >
            Análisis de Juntas, Equipos y Barrios
          </button>
          <button
            onClick={() => setActiveTab('usuarios')}
            className={`pb-2 transition border-b-2 shrink-0 ${
              activeTab === 'usuarios'
                ? 'border-[#0080FF] text-[#0080FF]'
                : 'border-transparent hover:text-slate-800'
            }`}
          >
            Estructura de Usuarios ({systemUsers.length})
          </button>
          <button
            onClick={() => setActiveTab('censo')}
            className={`pb-2 transition border-b-2 shrink-0 ${
              activeTab === 'censo'
                ? 'border-[#0080FF] text-[#0080FF]'
                : 'border-transparent hover:text-slate-800'
            }`}
          >
            Censo de Votantes ({totalVotos.toLocaleString('es-CO')})
          </button>
          <button
            onClick={() => setActiveTab('cumpleanos')}
            className={`pb-2 transition border-b-2 shrink-0 flex items-center gap-1.5 ${
              activeTab === 'cumpleanos'
                ? 'border-[#3FBC24] text-[#2f961a]'
                : 'border-transparent hover:text-slate-800'
            }`}
          >
            <span>🎂 Cumpleaños</span>
            {(() => {
              const totalToday =
                liveVoters.filter((v) => getBirthdayStatus(v.fecha_nacimiento).isToday).length +
                systemUsers.filter((u) => u.is_active && getBirthdayStatus(u.fecha_nacimiento).isToday).length;
              return totalToday > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-[#3FBC24] text-white text-[10px] font-black">
                  {totalToday} hoy
                </span>
              ) : null;
            })()}
          </button>
        </div>

        {/* TAB 4: MÓDULO DE CUMPLEAÑOS DE VOTANTES Y ESTRUCTURA */}
        {activeTab === 'cumpleanos' && (
          <BirthdaysPanel
            voters={liveVoters}
            systemUsers={systemUsers}
            onEditVoter={(voter) => setEditingVoter(voter)}
            onEditUser={currentUser.rol === 'gerente_general' ? (user) => setEditingSystemUser(user) : undefined}
          />
        )}

        {/* TAB 1: GRÁFICO CENTRAL Y COLUMNA LATERAL EXACTAMENTE COMO ARISTOTLE */}
        {activeTab === 'resumen' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            
            {/* ================================================================= */}
            {/* COLUMNA CENTRAL (8/12): GRÁFICA + DESGLOSE DIRECTO ABAJO          */}
            {/* ================================================================= */}
            <div className="lg:col-span-8 min-w-0 max-w-full space-y-4">
              <div className="bg-white border border-slate-200/90 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-sm space-y-3.5 overflow-hidden">
              
              {/* Header del Gráfico con Título y Filtros Compactos */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    {chartFilter === 'juntas'
                      ? 'Comparativa de las 11 Juntas Directivas'
                      : chartFilter === 'equipos'
                      ? 'Comparativa de los 11 Equipos Operativos'
                      : chartFilter === 'top_barrios'
                      ? 'Barrios con Mayor Cantidad de Votantes'
                      : 'Barrios Críticos por Reforzar'}
                  </h3>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {chartFilter === 'juntas'
                      ? '11 Juntas Directivas • Meta: 20 Líderes directivos (500 votantes c/u)'
                      : chartFilter === 'equipos'
                      ? '11 Equipos Operativos • Meta: 60 Líderes (20 JD + 40 Operativos) — 1.500 votantes c/u'
                      : 'Cifras consolidadas del censo territorial en tiempo real'}
                  </span>
                </div>

                {/* Filtros estilo pestañitas sutiles sin recorte en 1280px */}
                <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-xs max-w-full select-none shrink-0">
                  <button
                    onClick={() => setChartFilter('juntas')}
                    className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-semibold transition shrink-0 whitespace-nowrap ${
                      chartFilter === 'juntas'
                        ? 'bg-white text-slate-800 shadow-sm font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    11 Juntas
                  </button>
                  <button
                    onClick={() => setChartFilter('equipos')}
                    className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-semibold transition shrink-0 whitespace-nowrap ${
                      chartFilter === 'equipos'
                        ? 'bg-white text-slate-800 shadow-sm font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    11 Equipos
                  </button>
                  <button
                    onClick={() => setChartFilter('top_barrios')}
                    className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-semibold transition shrink-0 whitespace-nowrap ${
                      chartFilter === 'top_barrios'
                        ? 'bg-white text-slate-800 shadow-sm font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Más Votantes
                  </button>
                  <button
                    onClick={() => setChartFilter('reforzar')}
                    className={`px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-semibold transition shrink-0 whitespace-nowrap ${
                      chartFilter === 'reforzar'
                        ? 'bg-white text-slate-800 shadow-sm font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Por Reforzar
                  </button>
                </div>
              </div>

              {/* Mensaje Informativo Estructura Janier Lloreda */}
              {chartFilter === 'equipos' && (
                <div className="bg-blue-50/90 border border-blue-200 rounded-xl px-3 py-2 text-xs text-[#001E72] flex items-center gap-2 animate-fade-in">
                  <span className="text-base">📌</span>
                  <span className="leading-tight">
                    <strong>Estructura Oficial Janier Lloreda:</strong> Los 20 líderes de la Junta Directiva se incorporan automáticamente como líderes principales del Equipo Operativo + 40 líderes operativos (Meta: <strong>60 líderes</strong> y <strong>1.500 votantes</strong> por equipo).
                  </span>
                </div>
              )}
              {chartFilter === 'juntas' && (
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-[#166534] flex items-center gap-2 animate-fade-in">
                  <span className="text-base">🏛️</span>
                  <span className="leading-tight">
                    <strong>11 Juntas Directivas Oficiales:</strong> Cada Junta Directiva cuenta con una meta de <strong>20 líderes</strong> y <strong>500 simpatizantes</strong> registrados (25 por líder).
                  </span>
                </div>
              )}

              {/* Área del Gráfico con Barras Finas y Escala Estilo Aristotle (Ajuste Perfecto en Desktop y Touch en Móvil) */}
              <div className="pt-2 w-full min-w-0 overflow-hidden">
                {/* Indicador táctil en celular para que sepan que pueden deslizar suavemente */}
                <div className="flex sm:hidden items-center justify-between text-[11px] text-slate-500 font-semibold mb-2 px-1 bg-slate-50 border border-slate-200/60 rounded-lg py-1">
                  <span className="flex items-center gap-1.5 text-[#0080FF]">
                    <span className="text-xs">↔</span> Desliza con el dedo para ver las {chartItems.length} {chartFilter === 'juntas' ? 'Juntas' : chartFilter === 'equipos' ? 'Equipos' : 'Sectores'}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">1-{chartItems.length}</span>
                </div>

                {/* Contenedor deslizable suave en pantallas pequeñas y full responsive en PC */}
                <div className="w-full max-w-full overflow-x-auto pb-3 pt-1 scrollbar-thin touch-pan-x">
                  <div
                    className="h-56 sm:h-64 flex items-end justify-between relative border-b border-slate-200 px-1 sm:px-2 w-full min-w-[560px] lg:min-w-0"
                  >
                    {/* Líneas horizontales de guía ultra-sutiles estilo Aristotle */}
                    <div className="absolute inset-x-0 top-1/4 border-b border-slate-100 pointer-events-none" />
                    <div className="absolute inset-x-0 top-2/4 border-b border-slate-100 pointer-events-none" />
                    <div className="absolute inset-x-0 top-3/4 border-b border-slate-100 pointer-events-none" />

                    {/* Barras Elegantes con ancho controlado */}
                    {chartItems.map((item: any, idx: number) => {
                      const barPercent = Math.min(100, Math.max(6, Math.round(((item.votos || 0) / chartMaxVal) * 100)));
                      const isHigh = chartFilter === 'top_barrios' && idx < 2;
                      const isWarning = chartFilter === 'reforzar' && (item.votos || 0) === 0;

                      return (
                        <button
                          type="button"
                          key={item.id || idx}
                          onClick={() => {
                            if (item.tipo === 'junta') {
                              setDrilldownTarget({ kind: 'junta', id: item.id, title: item.nombreCompleto || `Junta Directiva ${item.id}` });
                            } else if (item.tipo === 'equipo') {
                              setDrilldownTarget({ kind: 'equipo', id: item.id, title: item.nombreCompleto || `Equipo Operativo ${item.id}` });
                            } else {
                              setDrilldownTarget({ kind: 'barrio', id: item.id, title: `Barrio ${item.nombre}` });
                            }
                          }}
                          title="Toca para ver líderes y votantes de este sector"
                          className="flex flex-col items-center h-full justify-end group relative flex-1 min-w-[28px] max-w-[48px] mx-auto cursor-pointer hover:bg-blue-50/70 rounded-lg px-0.5 transition focus:outline-none"
                        >
                          {/* Número sobre la barra */}
                          <div className="mb-1 transition text-center">
                            <span className="text-[10px] sm:text-[11px] font-black text-slate-800 group-hover:text-[#001E72] font-mono block">
                              {item.votos || 0}
                            </span>
                            <span className="text-[8px] font-semibold text-slate-400 block -mt-0.5">
                              votos
                            </span>
                          </div>

                          {/* La Barra Pulida y Fina con Paleta Oficial (Verde éxito, Amarillo alerta, Azul Somos) */}
                          <div
                            className={`w-4 sm:w-6 rounded-t-md transition-all duration-300 shadow-2xs group-hover:scale-x-110 ${
                              isWarning
                                ? 'bg-[#F4BD21]'
                                : isHigh
                                ? 'bg-[#3FBC24]'
                                : 'bg-[#0080FF]'
                            }`}
                            style={{ height: `${barPercent}%` }}
                          />

                          {/* Etiqueta del Eje X limpia sin montarse */}
                          <div className="mt-2 text-center w-full px-0.5">
                            <span 
                              className="text-[9px] sm:text-[10px] font-black text-slate-700 group-hover:text-[#0080FF] block truncate"
                              title={item.nombreCompleto || item.nombre}
                            >
                              {item.nombre}
                            </span>
                            {/* Progreso de líderes */}
                            {item.metaLideres && (
                              <span 
                                className={`text-[8px] sm:text-[9px] font-bold block mt-0.5 px-1 py-0.5 rounded ${
                                  item.lideresTotal >= item.metaLideres 
                                    ? 'text-emerald-700 bg-emerald-50' 
                                    : 'text-[#001E72] bg-blue-50'
                                }`}
                                title={item.tipo === 'equipo' 
                                  ? `${item.lideresJD} líderes JD (automáticos) + ${item.lideresOp || 0} operativos = ${item.lideresTotal} / 60 meta`
                                  : `${item.lideresTotal} de 20 líderes directivos`}
                              >
                                👥 {item.lideresTotal}/{item.metaLideres}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Leyenda al pie con Paleta Oficial organizada y responsive */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                <span className="font-semibold text-slate-700">
                  Total: {chartItems.length} {chartFilter === 'juntas' ? 'Juntas Directivas' : chartFilter === 'equipos' ? 'Equipos Operativos' : 'Sectores'} • <span className="text-[#0080FF] font-bold">Toca cualquier barra para ver líderes y votantes</span>
                </span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#3FBC24]" /> Destacados
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0080FF]" /> Censo Activo
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#F4BD21]" /> Por Reforzar
                  </span>
                </div>
              </div>
              </div>

              {/* DESGLOSE DIRECTO DEBAJO DEL GRÁFICO: JUNTAS / EQUIPOS / TODOS LOS 40 BARRIOS */}
              <InlineTerritoryBreakdown
                chartFilter={chartFilter}
                juntas={territory.juntas}
                barrios={territory.barrios}
                voters={liveVoters}
                systemUsers={systemUsers}
                onSelectVoter={(voter) => {
                  setSelectedVoter(voter);
                  setInspectorOpen(true);
                }}
              />
            </div>

            {/* ================================================================= */}
            {/* COLUMNA LATERAL (4/12): LISTA DETALLADA ESTILO ARISTOTLE          */}
            {/* ================================================================= */}
            <div className="lg:col-span-4 min-w-0 max-w-full space-y-3">
              
              {/* Caja 1: Estructura de Usuarios por Rol (Separada del Censo de Simpatizantes) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">
                      Estructura de Usuarios por Rol
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">
                      Activos sumados al Censo Registrado (sin duplicar cédulas)
                    </span>
                  </div>
                  <span className="text-[10px] font-black text-[#001E72] bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    {summary.usuariosActivos}/{summary.totalUsuariosEstructura} activos
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {summary.estructuraPorRol.map((item) => (
                    <div
                      key={item.rol}
                      className="flex items-center justify-between bg-slate-50 border border-slate-200/70 rounded-lg px-2 py-1.5"
                    >
                      <span className="text-[10px] font-semibold text-slate-700 truncate pr-1" title={item.label}>
                        {item.label}
                      </span>
                      <span className="text-[11px] font-black text-[#001E72] font-mono shrink-0">
                        {item.total}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="text-[10px] text-slate-600 bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-2 leading-snug">
                  <strong className="text-amber-900">Conciliación de Metas:</strong> Meta general:{' '}
                  <strong>{summary.reconciliacionMetas.metaGeneral.toLocaleString('es-CO')}</strong>.
                  Las 11 Juntas suman <strong>{summary.reconciliacionMetas.metaJuntasTotal.toLocaleString('es-CO')}</strong> y los 11 Equipos Operativos (que incluyen JD) suman{' '}
                  <strong>{summary.reconciliacionMetas.metaEquiposTotal.toLocaleString('es-CO')}</strong>.
                  Quedan <strong>{summary.reconciliacionMetas.brechaSinDistribuir.toLocaleString('es-CO')}</strong> pendientes de regla de distribución por grupo/corregimientos.
                </div>
              </div>

              {/* Caja 2: Top Barrios con Más Votantes (Verde #3FBC24) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-bold text-slate-800">
                    Barrios Más Fuertes
                  </span>
                  <span className="text-[10px] font-bold text-[#2f961a] bg-[#3FBC24]/10 px-2 py-0.5 rounded border border-[#3FBC24]/30">
                    Mayor Censo
                  </span>
                </div>

                <div className="space-y-2">
                  {topBarrios.slice(0, 4).map((b: any, index: number) => (
                    <button
                      type="button"
                      key={b.id}
                      onClick={() => setDrilldownTarget({ kind: 'barrio', id: b.id, title: `Barrio ${b.nombre}`, juntaId: b.junta_directiva_id })}
                      className="w-full text-left flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-blue-50/70 transition border border-transparent hover:border-blue-200 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {/* Mini cuadro con Verde #3FBC24 */}
                        <div className="w-7 h-7 rounded bg-[#3FBC24]/10 border border-[#3FBC24]/30 flex items-center justify-center font-bold text-xs text-[#2f961a] shrink-0">
                          {index + 1}
                        </div>
                        <div className="truncate">
                          <span className="text-xs font-medium text-slate-800 block truncate">
                            {b.nombre}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {b.juntaNombre}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#001E72] font-mono shrink-0">
                        {b.votos} Votos →
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Caja 2: Rendimiento por Líder / Coordinador (Clicable para ver sus votantes) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-bold text-slate-800">
                    Líderes y Coordinadores
                  </span>
                  <span className="text-[10px] font-bold text-[#001E72] bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    Ver Votantes
                  </span>
                </div>

                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {[...systemUsers]
                    .map((u) => ({
                      ...u,
                      votosCount: liveVoters.filter((v) => v.registrado_por === u.id).length,
                    }))
                    .sort((a, b) => b.votosCount - a.votosCount)
                    .slice(0, 8)
                    .map((u) => (
                      <button
                        type="button"
                        key={u.id}
                        onClick={() =>
                          setDrilldownTarget({
                            kind: 'lider',
                            userId: u.id,
                            title: formatTitleCase(u.nombre_completo),
                          })
                        }
                        className="w-full text-left flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-blue-50/70 transition text-xs cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <span className="font-bold text-slate-800 block truncate">
                            {formatTitleCase(u.nombre_completo)}
                          </span>
                          <span className="text-[10px] text-slate-400 capitalize block truncate">
                            {u.rol.replace(/_/g, ' ')} {u.junta_directiva_id ? `• JD ${u.junta_directiva_id}` : ''}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded shrink-0 ${
                            u.votosCount > 0
                              ? 'bg-emerald-50 text-[#166534] border border-emerald-200'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {u.votosCount} vot. →
                        </span>
                      </button>
                    ))}
                </div>
              </div>

              {/* Caja 3: Barrios por Reforzar (Amarillo #F4BD21 y Azul Oscuro #001E72) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-bold text-slate-800">
                    Barrios por Reforzar
                  </span>
                  <span className="text-[10px] font-bold text-[#997300] bg-[#F4BD21]/15 px-2 py-0.5 rounded border border-[#F4BD21]/30">
                    Atención
                  </span>
                </div>

                <div className="space-y-1.5">
                  {barriosPorReforzar.slice(0, 4).map((b: any) => (
                    <button
                      type="button"
                      key={b.id}
                      onClick={() => setDrilldownTarget({ kind: 'barrio', id: b.id, title: `Barrio ${b.nombre}`, juntaId: b.junta_directiva_id })}
                      className="w-full text-left flex items-center justify-between py-1 px-2 rounded-lg text-xs hover:bg-amber-50/60 transition cursor-pointer"
                    >
                      <span className="text-slate-600 truncate max-w-[160px] font-medium">
                        {b.nombre}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        b.votos === 0
                          ? 'bg-[#F4BD21]/15 text-[#997300] border border-[#F4BD21]/30'
                          : 'bg-slate-100 text-[#001E72]'
                      }`}>
                        {b.votos} Votos
                      </span>
                    </button>
                  ))}
                </div>
              </div>

            </div>

          </div>
        )}

        {/* TAB 2: Estructura y Administración de Usuarios (Solo Janier Lloreda) */}
        {activeTab === 'usuarios' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  Consola Maestra de Usuarios de Campaña
                </h3>
                <p className="text-xs text-slate-500">
                  Crea usuarios, asigna contraseñas y envía credenciales por WhatsApp con un solo clic.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700 font-bold focus:outline-none"
                >
                  <option value="todos">Todos los Roles</option>
                  <option value="coordinador">Coordinadores</option>
                  <option value="secretaria_general">Secretaria General</option>
                  <option value="secretaria">Secretarias de Equipo</option>
                  <option value="lider_junta_directiva">Líderes de Equipo</option>
                  <option value="lider_barrial">Líderes Barriales</option>
                  <option value="lider_veredal">Líderes Veredales</option>
                </select>

                <button
                  onClick={() => {
                    setCreatedUserSuccess(null);
                    setUserModalOpen(true);
                  }}
                  className="px-4 py-2 bg-[#F4BD21] hover:bg-[#e0ac1a] text-[#001E72] rounded-xl text-xs font-black uppercase flex items-center gap-1.5 shadow-sm active:scale-95 transition"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Crear Usuario</span>
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-700 uppercase font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3.5">Nombre / Cédula</th>
                      <th className="p-3.5">Rol en Campaña</th>
                      <th className="p-3.5">Ámbito Asignado</th>
                      <th className="p-3.5">Teléfono (WhatsApp)</th>
                      <th className="p-3.5 text-center">Votos</th>
                      <th className="p-3.5 text-center">Estado</th>
                      <th className="p-3.5 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {systemUsers
                      .filter((u) => roleFilter === 'todos' || u.rol === roleFilter)
                      .map((u) => {
                        const count = liveVoters.filter((v) => v.registrado_por === u.id).length;
                        const canEditUserRow =
                          currentUser.rol === 'gerente_general' ||
                          (currentUser.rol === 'secretaria_general' &&
                            ['secretaria', 'lider_junta_directiva', 'lider_equipo_operativo', 'lider_barrial', 'lider_veredal'].includes(u.rol));
                        return (
                          <tr key={u.id} className="hover:bg-slate-50/80 transition">
                            <td className="p-3.5">
                              <strong className="text-slate-900 block font-bold">{u.nombre_completo}</strong>
                              <span className="text-slate-500 text-[11px] font-mono">CC: {u.documento}</span>
                            </td>
                            <td className="p-3.5 font-bold text-[#0080FF] capitalize">
                              {u.rol.replace(/_/g, ' ')}
                            </td>
                            <td className="p-3.5 text-slate-600 font-medium">
                              {u.junta_directiva_id ? `Equipo Operativo #${u.junta_directiva_id}` : u.zona}
                            </td>
                            <td className="p-3.5 text-slate-800 font-mono font-semibold">{u.telefono}</td>
                            <td className="p-3.5 text-center">
                              <span className="px-2.5 py-1 rounded-full bg-slate-100 font-black text-slate-800 border border-slate-200">
                                {count}
                              </span>
                            </td>
                            <td className="p-3.5 text-center">
                              {u.is_active ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2f961a] bg-[#3FBC24]/10 px-2.5 py-0.5 rounded-full border border-[#3FBC24]/30">
                                  <UserCheck className="w-3 h-3" /> Activo
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-600 bg-red-50 px-2.5 py-0.5 rounded-full border border-red-200">
                                  <UserX className="w-3 h-3" /> Inactivo
                                </span>
                              )}
                            </td>
                            <td className="p-3.5 text-center">
                              <div className="flex items-center justify-center gap-2">
                                {canEditUserRow && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingSystemUser(u)}
                                    className="px-2.5 py-1 bg-[#0080FF] hover:bg-[#0070e0] text-white rounded-lg text-[11px] font-black flex items-center gap-1 transition active:scale-95"
                                    title={
                                      currentUser.rol === 'gerente_general'
                                        ? 'Editar documento, nombre, teléfono o rol (Superadmin)'
                                        : 'Editar nombre, teléfono o datos de contacto (Secretaría General)'
                                    }
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Editar</span>
                                  </button>
                                )}
                                <a
                                  href={getWhatsAppLink(
                                    u.telefono,
                                    u.nombre_completo,
                                    u.documento,
                                    u.correo ? (u.correo.startsWith('pwd:') ? u.correo.replace('pwd:', '') : u.documento) : u.documento,
                                    u.rol.replace(/_/g, ' ')
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 bg-[#3FBC24]/15 hover:bg-[#3FBC24]/25 text-[#2f961a] rounded-lg transition"
                                  title="Enviar datos por WhatsApp"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </a>
                                {currentUser.rol === 'gerente_general' && u.id !== currentUser.id && u.rol !== 'gerente_general' && (
                                  <button
                                    onClick={() => toggleUserStatus(u)}
                                    className={`p-1.5 rounded-lg text-xs font-bold transition ${
                                      u.is_active
                                        ? 'bg-red-50 hover:bg-red-100 text-red-600'
                                        : 'bg-[#3FBC24]/10 hover:bg-[#3FBC24]/20 text-[#2f961a]'
                                    }`}
                                    title={u.is_active ? 'Dar de baja (Solo Admin)' : 'Reactivar (Solo Admin)'}
                                  >
                                    {u.is_active ? 'Baja' : 'Alta'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Censo General de Votantes y Banco de Hojas de Vida (Estilo Aristóteles con Sidebar de Filtros) */}
        {activeTab === 'censo' && (() => {
          const profCount = liveVoters.filter((v) => v.estudio_realizado === 'profesional' || v.estudio_realizado === 'posgrado').length;
          const tecnCount = liveVoters.filter((v) => v.estudio_realizado === 'tecnico' || v.estudio_realizado === 'tecnologo').length;
          const activeFiltersCount = countActiveFilters(filters);

          const filteredVoters = liveVoters.filter((v) => {
            // 1. Buscador global (search)
            if (filters.search.trim()) {
              const q = filters.search.toLowerCase().trim();
              const matchName = v.nombre_completo.toLowerCase().includes(q);
              const matchDoc = v.documento.includes(q);
              const matchProf = v.profesion ? v.profesion.toLowerCase().includes(q) : false;
              const matchBarrio = v.barrio_nombre ? v.barrio_nombre.toLowerCase().includes(q) : false;
              const matchVereda = v.vereda_nombre ? v.vereda_nombre.toLowerCase().includes(q) : false;
              if (!matchName && !matchDoc && !matchProf && !matchBarrio && !matchVereda) return false;
            }

            // 2. Estudio
            if (filters.estudio !== 'todos') {
              if (filters.estudio === 'profesional') {
                if (v.estudio_realizado !== 'profesional' && v.estudio_realizado !== 'posgrado') return false;
              } else if (filters.estudio === 'tecnico') {
                if (v.estudio_realizado !== 'tecnico' && v.estudio_realizado !== 'tecnologo') return false;
              } else if (filters.estudio === 'bachiller') {
                if (v.estudio_realizado !== 'bachiller') return false;
              } else if (filters.estudio === 'primaria') {
                if (v.estudio_realizado !== 'primaria') return false;
              }
            }

            // 3. Profesión
            if (filters.profesion.trim()) {
              const profQ = filters.profesion.toLowerCase().trim();
              if (!v.profesion || !v.profesion.toLowerCase().includes(profQ)) return false;
            }

            // 4. Zona
            if (filters.zona !== 'todas') {
              if (v.zona !== filters.zona) return false;
            }

            // 5. Junta Directiva (1 a 20)
            if (filters.juntaId !== 'todas') {
              if (String(v.junta_directiva_id) !== String(filters.juntaId)) return false;
            }

            // 6. Barrio
            if (filters.barrioId !== 'todos') {
              if (String(v.barrio_id) !== String(filters.barrioId)) return false;
            }

            // 7. Corregimiento (a través de vereda)
            if (filters.corregimientoId !== 'todos') {
              const vereda = territory.veredas.find((ver: any) => String(ver.id) === String(v.vereda_id));
              if (!vereda || String(vereda.corregimiento_id) !== String(filters.corregimientoId)) return false;
            }

            // 8. Vereda
            if (filters.veredaId !== 'todas') {
              if (String(v.vereda_id) !== String(filters.veredaId)) return false;
            }

            // 9. Líder Registrador
            if (filters.liderId !== 'todos') {
              if (v.registrado_por !== filters.liderId) return false;
            }

            // 10. Teléfono
            if (filters.telefono === 'con') {
              if (!v.telefono || v.telefono.replace(/\D/g, '').length < 7) return false;
            } else if (filters.telefono === 'sin') {
              if (v.telefono && v.telefono.replace(/\D/g, '').length >= 7) return false;
            }

            return true;
          });

          // Paginación real en servidor (/api/voters?paginated=true) cuando no hay filtros solo-locales activos
          const hasLocalOnlyFilters =
            filters.barrioId !== 'todos' ||
            filters.corregimientoId !== 'todos' ||
            filters.veredaId !== 'todas' ||
            filters.telefono !== 'todos';

          const useServerPagination = !hasLocalOnlyFilters;
          const totalMatches = useServerPagination ? pagedTotal : filteredVoters.length;
          const totalPages = Math.max(1, Math.ceil(totalMatches / pageSize));
          const safeCurrentPage = Math.min(currentPage, totalPages);
          const startIndex = (safeCurrentPage - 1) * pageSize;
          const endIndex = Math.min(startIndex + pageSize, totalMatches);
          const paginatedVoters = useServerPagination
            ? pagedVoters
            : filteredVoters.slice(startIndex, endIndex);

          // Pastillas de Filtros Activos con opción de quitar uno a uno
          const activeFilterPills: { key: string; label: string; onClear: () => void }[] = [];
          if (filters.search.trim()) {
            activeFilterPills.push({
              key: 'search',
              label: `Texto: "${filters.search}"`,
              onClear: () => { setFilters((f) => ({ ...f, search: '' })); setCurrentPage(1); }
            });
          }
          if (filters.profesion.trim()) {
            activeFilterPills.push({
              key: 'profesion',
              label: `Profesión: ${formatTitleCase(filters.profesion)}`,
              onClear: () => { setFilters((f) => ({ ...f, profesion: '' })); setCurrentPage(1); }
            });
          }
          if (filters.estudio !== 'todos') {
            activeFilterPills.push({
              key: 'estudio',
              label: `Estudio: ${filters.estudio}`,
              onClear: () => { setFilters((f) => ({ ...f, estudio: 'todos' })); setCurrentPage(1); }
            });
          }
          if (filters.zona !== 'todas') {
            activeFilterPills.push({
              key: 'zona',
              label: `Zona: ${filters.zona}`,
              onClear: () => { setFilters((f) => ({ ...f, zona: 'todas' })); setCurrentPage(1); }
            });
          }
          if (filters.juntaId !== 'todas') {
            activeFilterPills.push({
              key: 'juntaId',
              label: `Junta Directiva ${filters.juntaId}`,
              onClear: () => { setFilters((f) => ({ ...f, juntaId: 'todas' })); setCurrentPage(1); }
            });
          }
          if (filters.barrioId !== 'todos') {
            const b = territory.barrios.find((x: any) => String(x.id) === String(filters.barrioId));
            activeFilterPills.push({
              key: 'barrioId',
              label: `Barrio: ${b?.nombre || filters.barrioId}`,
              onClear: () => { setFilters((f) => ({ ...f, barrioId: 'todos' })); setCurrentPage(1); }
            });
          }
          if (filters.corregimientoId !== 'todos') {
            const c = territory.corregimientos.find((x: any) => String(x.id) === String(filters.corregimientoId));
            activeFilterPills.push({
              key: 'corregimientoId',
              label: `Corregimiento: ${c?.nombre || filters.corregimientoId}`,
              onClear: () => { setFilters((f) => ({ ...f, corregimientoId: 'todos' })); setCurrentPage(1); }
            });
          }
          if (filters.veredaId !== 'todas') {
            const v = territory.veredas.find((x: any) => String(x.id) === String(filters.veredaId));
            activeFilterPills.push({
              key: 'veredaId',
              label: `Vereda: ${v?.nombre || filters.veredaId}`,
              onClear: () => { setFilters((f) => ({ ...f, veredaId: 'todas' })); setCurrentPage(1); }
            });
          }
          if (filters.liderId !== 'todos') {
            const l = systemUsers.find((x: any) => x.id === filters.liderId);
            activeFilterPills.push({
              key: 'liderId',
              label: `Líder: ${l?.nombre_completo || filters.liderId}`,
              onClear: () => { setFilters((f) => ({ ...f, liderId: 'todos' })); setCurrentPage(1); }
            });
          }
          if (filters.telefono !== 'todos') {
            activeFilterPills.push({
              key: 'telefono',
              label: filters.telefono === 'con' ? 'Con Celular' : 'Sin Celular',
              onClear: () => { setFilters((f) => ({ ...f, telefono: 'todos' })); setCurrentPage(1); }
            });
          }

          return (
            <div className="space-y-4">
              {/* Encabezado del Censo y Botones de Reporte */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-3xl border border-slate-200 shadow-xs">
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    <Users className="w-5 h-5 text-[#0080FF]" /> Censo y Banco de Hojas de Vida
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {totalVotos.toLocaleString('es-CO')} simpatizantes registrados en Turbo •{' '}
                    {loadingPage ? 'Cargando página...' : `Mostrando ${paginatedVoters.length} de ${totalMatches.toLocaleString('es-CO')}`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setPdfModalOpen(true)}
                    className="px-3 py-2 bg-blue-50 hover:bg-blue-100 active:scale-95 text-[#001E72] rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition border border-blue-200 shadow-xs"
                    title="Ver reporte oficial listo para imprimir o guardar en PDF"
                  >
                    <Printer className="w-4 h-4 text-[#0080FF]" />
                    <span>Reporte PDF</span>
                  </button>

                  <button
                    onClick={exportToExcel}
                    className="px-3 py-2 bg-[#3FBC24] hover:bg-[#349e1e] active:scale-95 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition shadow-xs"
                    title="Descargar censo completo en formato Excel"
                  >
                    <Download className="w-4 h-4" />
                    <span>Descargar Excel</span>
                  </button>
                </div>
              </div>

              {/* 
                ========================================================================
                BARRA SUPERIOR DE FILTROS INTEGRADA + TABLA A ANCHO COMPLETO 100%
                Sin sidebar lateral para máxima visibilidad sin scroll horizontal
                ========================================================================
              */}
              {/* 1. BARRA SUPERIOR DE FILTROS Y CONTROL */}
              <VoterFilterTopBar
                filters={filters}
                onChange={(newFilters) => {
                  setFilters(newFilters);
                  setCurrentPage(1);
                }}
                totalMatches={totalMatches}
                totalVoters={totalVotos}
                availableProfessions={availableProfessions}
                systemUsers={systemUsers}
                territory={territory}
                viewMode={voterViewMode}
                onViewModeChange={(m) => setVoterViewMode(m)}
                safeCurrentPage={safeCurrentPage}
                totalPages={totalPages}
              />

              {/* 2. CONTENIDO PRINCIPAL A ANCHO COMPLETO 100% */}
              <div className="w-full space-y-3">
                  {/* Pastillas de Filtros Activos (Clicables para Quitar) */}
                  {activeFilterPills.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 p-2 bg-blue-50/60 rounded-xl border border-blue-100 animate-fade-in">
                      <span className="text-[11px] font-black uppercase text-[#001E72] mr-1">Filtros Activos:</span>
                      {activeFilterPills.map((pill) => (
                        <button
                          key={pill.key}
                          type="button"
                          onClick={pill.onClear}
                          className="inline-flex items-center gap-1 text-[11px] font-bold bg-white text-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 hover:border-red-300 hover:text-red-600 shadow-2xs transition"
                          title="Clic para remover este filtro"
                        >
                          <span>{pill.label}</span>
                          <X className="w-3 h-3 text-slate-400 group-hover:text-red-500" />
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setFilters(initialFilterState);
                          setCurrentPage(1);
                        }}
                        className="text-[11px] font-bold text-red-600 hover:underline ml-1"
                      >
                        Limpiar todos
                      </button>
                    </div>
                  )}

                  {/* VISTA 1: TABLA CRUD PROFESIONAL ESTILO ARISTÓTELES (PAGINADA) */}
                  {voterViewMode === 'tabla' && (
                    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
                        <span>💡 Haz clic sobre cualquier fila para abrir el <strong>Expediente Lateral (Aristóteles)</strong>.</span>
                        <span className="font-mono text-[11px] font-bold text-slate-700">
                          {paginatedVoters.length} en pantalla
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs min-w-[780px]">
                          <thead className="bg-[#001E72] text-white uppercase font-black text-[11px] tracking-wider border-b border-slate-200 select-none">
                            <tr>
                              <th className="py-2.5 px-2 w-8 text-center whitespace-nowrap">#</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Cédula</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Nombre Completo</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Teléfono</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Barrio / Vereda</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Estudio</th>
                              <th className="py-2.5 px-2 whitespace-nowrap">Profesión u Oficio</th>
                              <th className="py-2.5 px-2 text-center whitespace-nowrap">Estado</th>
                              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {paginatedVoters.length === 0 ? (
                              <tr>
                                <td colSpan={9} className="p-8 text-center text-slate-400">
                                  No se encontraron simpatizantes con los filtros seleccionados.
                                </td>
                              </tr>
                            ) : (
                              paginatedVoters.map((v, idx) => {
                                const isSelected = selectedVoter?.id === v.id;
                                const formattedName = formatTitleCase(v.nombre_completo);
                                const initials = formattedName
                                  .split(' ')
                                  .map((n) => n[0])
                                  .slice(0, 2)
                                  .join('')
                                  .toUpperCase();

                                return (
                                  <tr
                                    key={v.id || idx}
                                    onClick={() => {
                                      setSelectedVoter(v);
                                      setInspectorOpen(true);
                                    }}
                                    className={`transition cursor-pointer select-none ${
                                      isSelected
                                        ? 'bg-blue-50/90 ring-1 ring-[#0080FF]'
                                        : 'hover:bg-slate-50/90'
                                    }`}
                                  >
                                    <td className="py-2.5 px-2 text-center font-mono text-slate-400 font-bold whitespace-nowrap">
                                      {startIndex + idx + 1}
                                    </td>
                                    <td className="py-2.5 px-2 font-mono font-black text-slate-900 whitespace-nowrap">
                                      {v.documento}
                                    </td>
                                    <td className="py-2.5 px-2 font-bold text-slate-900 whitespace-nowrap">
                                      <div className="flex items-center gap-1.5">
                                        <div className="w-6 h-6 rounded-md bg-[#001E72] text-white flex items-center justify-center font-black text-[9px] shrink-0">
                                          {initials}
                                        </div>
                                        <span className="truncate max-w-[165px]">{formattedName}</span>
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-2 text-slate-800 font-mono font-bold whitespace-nowrap">
                                      <a
                                        href={`tel:${v.telefono}`}
                                        onClick={(e) => e.stopPropagation()}
                                        className="hover:text-[#0080FF] inline-flex items-center gap-1"
                                      >
                                        <Phone className="w-3 h-3 text-[#0080FF]" /> {v.telefono}
                                      </a>
                                    </td>
                                    <td className="py-2.5 px-2 text-slate-700 font-semibold whitespace-nowrap">
                                      {v.barrio_nombre ||
                                        v.vereda_nombre ||
                                        (v.barrio_id
                                          ? territory.barrios.find((b: any) => Number(b.id) === Number(v.barrio_id))?.nombre ||
                                            `Barrio ${v.barrio_id}`
                                          : v.vereda_id
                                          ? territory.veredas.find((ver: any) => Number(ver.id) === Number(v.vereda_id))?.nombre ||
                                            `Vereda ${v.vereda_id}`
                                          : 'Turbo')}
                                    </td>
                                    <td className="py-2.5 px-2 capitalize text-slate-600 font-semibold whitespace-nowrap">
                                      {v.estudio_realizado || 'Bachiller'}
                                    </td>
                                    <td className="py-2.5 px-2 whitespace-nowrap">
                                      {v.profesion ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-[#0080FF] font-bold rounded-lg border border-blue-200 text-[11px]">
                                          <Briefcase className="w-3 h-3 shrink-0" /> {formatTitleCase(v.profesion)}
                                        </span>
                                      ) : (
                                        <span className="text-slate-400 italic text-[11px]">—</span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                                      {v._synced !== false ? (
                                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#166534] bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 font-black whitespace-nowrap shadow-2xs">
                                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
                                          <span>En Nube</span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#854d0e] bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200 font-black whitespace-nowrap shadow-2xs">
                                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0"></span>
                                          <span>En Celular</span>
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        {currentUser.rol === 'gerente_general' && (
                                          <>
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setEditingVoter(v);
                                              }}
                                              className="px-2 py-1.5 bg-[#0080FF] hover:bg-[#0070e0] text-white rounded-lg font-black text-xs flex items-center gap-1 shadow-xs active:scale-95 transition whitespace-nowrap"
                                              title="Editar campos de este votante (Solo Admin)"
                                            >
                                              <Pencil className="w-3.5 h-3.5" />
                                              <span>Editar</span>
                                            </button>
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteVoter(v);
                                              }}
                                              className="p-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-bold text-xs flex items-center justify-center active:scale-95 transition shrink-0"
                                              title="Eliminar registro (Exclusivo Gerente General)"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </>
                                        )}
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedVoter(v);
                                            setInspectorOpen(true);
                                          }}
                                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-bold text-xs flex items-center gap-1 transition whitespace-nowrap"
                                          title="Ver expediente lateral estilo Aristóteles"
                                        >
                                          <span>Ficha →</span>
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* VISTA 2: FICHAS MÓVILES (PAGINADAS) */}
                  {voterViewMode === 'tarjetas' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {paginatedVoters.length === 0 ? (
                        <div className="col-span-full p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 text-sm">
                          No se encontraron simpatizantes con los filtros seleccionados.
                        </div>
                      ) : (
                        paginatedVoters.map((v) => {
                          const formattedName = formatTitleCase(v.nombre_completo);
                          const initials = formattedName
                            .split(' ')
                            .map((n) => n[0])
                            .slice(0, 2)
                            .join('')
                            .toUpperCase();
                          const cleanTel = v.telefono.replace(/\D/g, '');
                          const telWhatsApp = cleanTel.startsWith('57') ? cleanTel : `57${cleanTel}`;

                          return (
                            <div
                              key={v.id}
                              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:shadow-md transition space-y-3"
                            >
                              <div className="flex items-start gap-3">
                                <div className="w-11 h-11 rounded-2xl bg-[#001E72] text-white flex items-center justify-center font-black text-sm shadow-md shrink-0 border-b-2 border-[#F4BD21]">
                                  {initials}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <h4 className="font-bold text-slate-900 text-sm truncate">{formattedName}</h4>
                                  <p className="text-xs text-slate-500 font-mono">CC: {v.documento}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                      📍 {v.barrio_nombre || v.vereda_nombre || (v.barrio_id ? `Barrio ${v.barrio_id}` : 'Turbo')}
                                    </span>
                                    {v.profesion && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-[#0080FF] border border-blue-100">
                                        💼 {formatTitleCase(v.profesion)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                                <div className="flex items-center gap-2">
                                  <a
                                    href={`tel:${v.telefono}`}
                                    className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                                  >
                                    <Phone className="w-3.5 h-3.5 text-[#0080FF]" />
                                    <span>Llamar</span>
                                  </a>
                                  <a
                                    href={`https://api.whatsapp.com/send?phone=${telWhatsApp}&text=${encodeURIComponent(
                                      `Hola ${formattedName}, te saludamos de la campaña de Janier Lloreda (SOMOS NUEVAS ACCIONES).`
                                    )}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex-1 py-2 px-3 rounded-xl bg-[#3FBC24]/15 hover:bg-[#3FBC24]/25 text-[#2f961a] font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                    <span>WhatsApp</span>
                                  </a>
                                </div>

                                <button
                                  onClick={() => {
                                    setSelectedVoter(v);
                                    setInspectorOpen(true);
                                  }}
                                  className="w-full py-2 px-3 rounded-xl bg-slate-50 hover:bg-blue-50 text-[#001E72] font-black text-xs flex items-center justify-center gap-1.5 border border-slate-200 transition active:scale-95"
                                >
                                  <span>Ver Expediente Completo →</span>
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* BARRA DE PAGINACIÓN ESTILO ARISTÓTELES */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shadow-xs">
                    <div className="flex items-center gap-3 text-slate-500 font-semibold">
                      <span>
                        Mostrando <strong className="text-slate-900">{totalMatches === 0 ? 0 : startIndex + 1}</strong> a{' '}
                        <strong className="text-slate-900">{endIndex}</strong> de{' '}
                        <strong className="text-slate-900">{totalMatches}</strong> simpatizantes
                      </span>

                      <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200">
                        <span className="text-slate-400">Ver:</span>
                        <select
                          value={pageSize}
                          onChange={(e) => {
                            setPageSize(Number(e.target.value));
                            setCurrentPage(1);
                          }}
                          className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-800 focus:outline-none"
                        >
                          <option value={10}>10</option>
                          <option value={25}>25</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeCurrentPage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Anterior</span>
                      </button>

                      <span className="px-2 font-mono font-bold text-slate-700">
                        {safeCurrentPage} / {totalPages}
                      </span>

                      <button
                        type="button"
                        disabled={safeCurrentPage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1"
                      >
                        <span>Siguiente</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
            </div>
          );
        })()}
      </main>

      {/* Modal Crear Usuario (Control Total de Janier Lloreda) */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            {createdUserSuccess ? (
              <div className="space-y-4 text-center py-2">
                <div className="w-14 h-14 rounded-2xl bg-[#3FBC24]/10 text-[#2f961a] flex items-center justify-center mx-auto border border-[#3FBC24]/30">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase">¡Usuario Dado de Alta!</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Envíale sus credenciales de acceso directamente a su WhatsApp:
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-left text-xs space-y-1.5 font-mono">
                  <p><span className="text-slate-500">Nombre:</span> <strong className="text-slate-900 font-bold">{createdUserSuccess.nombre}</strong></p>
                  <p><span className="text-slate-500">Rol:</span> <strong className="text-[#0080FF] capitalize font-bold">{createdUserSuccess.rol}</strong></p>
                  <p><span className="text-slate-500">Usuario (CC):</span> <strong className="text-slate-900 font-bold">{createdUserSuccess.doc}</strong></p>
                  <p><span className="text-slate-500">Contraseña:</span> <strong className="text-[#E11D48] font-bold">{createdUserSuccess.pass}</strong></p>
                </div>

                <div className="pt-2 space-y-2">
                  <a
                    href={getWhatsAppLink(
                      createdUserSuccess.tel,
                      createdUserSuccess.nombre,
                      createdUserSuccess.doc,
                      createdUserSuccess.pass,
                      createdUserSuccess.rol
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 px-4 rounded-xl font-black text-xs flex items-center justify-center gap-2 bg-[#3FBC24] hover:bg-[#349e1e] text-white shadow-lg transition"
                  >
                    <Send className="w-4 h-4" /> Enviar Credenciales por WhatsApp
                  </a>
                  <button
                    onClick={() => {
                      setCreatedUserSuccess(null);
                      setUserModalOpen(false);
                    }}
                    className="w-full py-2.5 text-xs text-slate-500 hover:text-slate-800 font-semibold"
                  >
                    Cerrar Consola
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-black text-slate-900 uppercase">Dar de Alta Usuario</h3>
                    <p className="text-xs text-slate-500">
                      Asigna secretarias, coordinadores o líderes oficiales.
                    </p>
                  </div>
                  <div className="p-2 rounded-xl bg-[#0080FF]/10 text-[#0080FF]">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                </div>

                <form onSubmit={handleCreateSystemUser} className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                      Nombre Completo *
                    </label>
                    <input
                      type="text"
                      required
                      value={newNombre}
                      onChange={(e) => setNewNombre(e.target.value)}
                      placeholder="Ej. Carmen Palacios"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-base font-semibold focus:border-[#0080FF] focus:ring-2 focus:ring-[#0080FF]/20 focus:outline-none focus:bg-white transition"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                      Cédula (Usuario para ingresar) *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={newDoc}
                      onChange={(e) => setNewDoc(e.target.value.replace(/\D/g, ''))}
                      placeholder="Ej. 1017894561"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-base font-semibold focus:border-[#0080FF] focus:ring-2 focus:ring-[#0080FF]/20 focus:outline-none focus:bg-white transition"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                      Teléfono Celular (Para enviar WhatsApp) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={newTel}
                      onChange={(e) => setNewTel(e.target.value)}
                      placeholder="300 000 0000"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-base font-semibold focus:border-[#0080FF] focus:ring-2 focus:ring-[#0080FF]/20 focus:outline-none focus:bg-white transition"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                      Rol Asignado
                    </label>
                    <select
                      value={newRol}
                      onChange={(e) => setNewRol(e.target.value as Rol)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-sm font-semibold focus:border-[#0080FF] focus:outline-none focus:bg-white transition"
                    >
                      <option value="lider_junta_directiva">Líder de Junta Directiva</option>
                      <option value="lider_equipo_operativo">Líder de Equipo Operativo</option>
                      <option value="secretaria">Secretaria de Equipo Operativo</option>
                      <option value="coordinador">Coordinador General</option>
                      <option value="secretaria_general">Secretaria General</option>
                      {/* BLINDADO: Solo Janier Lloreda (Gerente General) puede ver y asignar Gerente General */}
                      {currentUser.rol === 'gerente_general' && (
                        <option value="gerente_general">Gerente General (Admin)</option>
                      )}
                    </select>
                  </div>

                  {['secretaria', 'lider_junta_directiva', 'lider_equipo_operativo'].includes(newRol) && (
                    <div>
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                        {newRol === 'lider_junta_directiva' ? 'Junta Directiva Asignada (1 a 11)' : 'Equipo Operativo Asignado (1 a 11)'}
                      </label>
                      <select
                        value={newJuntaId}
                        onChange={(e) => setNewJuntaId(Number(e.target.value))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-sm font-semibold focus:border-[#0080FF] focus:outline-none focus:bg-white transition"
                      >
                        {territory.juntas.map((j: any) => (
                          <option key={j.id} value={j.id}>{j.nombre}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                        Nivel de Estudios
                      </label>
                      <select
                        value={newEstudio}
                        onChange={(e) => setNewEstudio(e.target.value as NivelEstudio)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-sm font-semibold focus:border-[#0080FF] focus:outline-none focus:bg-white transition"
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
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                        Profesión u Oficio
                      </label>
                      <input
                        type="text"
                        value={newProfesion}
                        onChange={(e) => setNewProfesion(e.target.value)}
                        placeholder="Ej. Secretaria, Abogado..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-sm font-semibold focus:border-[#0080FF] focus:ring-2 focus:ring-[#0080FF]/20 focus:outline-none focus:bg-white transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                      Fecha de Nacimiento (Cumpleaños)
                    </label>
                    <input
                      type="date"
                      value={newFechaNacimiento}
                      onChange={(e) => setNewFechaNacimiento(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-sm font-semibold focus:border-[#0080FF] focus:outline-none focus:bg-white transition"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1">
                      Contraseña Asignada (Opcional, por defecto su Cédula)
                    </label>
                    <input
                      type="text"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Por defecto su número de cédula"
                      className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-slate-900 text-base font-semibold focus:border-[#0080FF] focus:ring-2 focus:ring-[#0080FF]/20 focus:outline-none focus:bg-white transition"
                    />
                  </div>

                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setUserModalOpen(false)}
                      className="w-1/2 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl transition"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={savingUser}
                      className="w-1/2 py-3 bg-[#F4BD21] hover:bg-[#e0ac1a] text-[#001E72] font-black text-xs uppercase tracking-wider rounded-2xl transition shadow-md active:scale-95 disabled:opacity-50"
                    >
                      {savingUser ? 'Guardando...' : 'Crear Usuario'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Registrar Votante */}
      <VoterRegistrationModal
        currentUser={currentUser}
        isOpen={voterModalOpen}
        onClose={() => setVoterModalOpen(false)}
        onVoterAdded={handleInternalVoterAdded}
      />

      {/* Modal Reporte en PDF Oficial (Volteable en Horizontal en Celulares) */}
      <ReportPdfModal
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
        voters={liveVoters}
        systemUsers={systemUsers}
        currentUser={currentUser}
        onExportExcel={exportToExcel}
      />

      {/* Modal Desglose Interactivo al hacer clic en Junta, Equipo, Barrio o Líder */}
      <TerritoryDrilldownModal
        target={drilldownTarget}
        onClose={() => setDrilldownTarget(null)}
        voters={liveVoters}
        systemUsers={systemUsers}
        barrios={territory.barrios}
        onSelectVoter={(voter) => {
          setDrilldownTarget(null);
          setSelectedVoter(voter);
          setInspectorOpen(true);
        }}
      />

      {/* Inspector Lateral de Simpatizante (Estilo Aristotle Contacts Inspector con Edición) */}
      <ContactInspectorDrawer
        voter={selectedVoter}
        isOpen={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        canEdit={currentUser.rol === 'gerente_general'}
        systemUsers={systemUsers}
        onVoterUpdated={(updated) => {
          setLiveVoters((prev) =>
            prev.map((v) => (v.id === updated.id || v.documento === updated.documento ? { ...v, ...updated } : v))
          );
          setSelectedVoter(updated);
        }}
      />

      {/* Modal Edición de Usuario de Estructura (Superadmin / Secretaría General limitada) */}
      <EditSystemUserModal
        user={editingSystemUser}
        isOpen={!!editingSystemUser}
        onClose={() => setEditingSystemUser(null)}
        juntas={territory.juntas}
        actorRol={currentUser.rol}
        onUserUpdated={(updated) => {
          setSystemUsers((prev) =>
            prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
          );
          setEditingSystemUser(null);
        }}
      />

      {/* Modal Directo de Edición de Votante (Modificar Teléfono / Perfil) */}
      <EditVoterModal
        voter={editingVoter}
        isOpen={!!editingVoter}
        onClose={() => setEditingVoter(null)}
        onVoterUpdated={(updated) => {
          setLiveVoters((prev) =>
            prev.map((v) => (v.id === updated.id || v.documento === updated.documento ? { ...v, ...updated } : v))
          );
          if (selectedVoter?.id === updated.id || selectedVoter?.documento === updated.documento) {
            setSelectedVoter(updated);
          }
        }}
      />

      {/* 
        Barra de Navegación Inferior Móvil para la Sala de Mando (Estilo Aristotle)
        Permite al administrador o Janier alternar entre Territorio, Mandos y Censo con el pulgar
      */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-slate-200 py-1.5 px-3 flex items-center justify-around z-30 shadow-lg select-none">
        <button
          onClick={() => setActiveTab('resumen')}
          className={`flex flex-col items-center gap-0.5 py-1 px-3 rounded-xl transition active:scale-95 ${
            activeTab === 'resumen' ? 'text-[#0080FF] font-black' : 'text-slate-500 hover:text-slate-800 font-semibold'
          }`}
        >
          <BarChart3 className="w-5 h-5 stroke-[2.5]" />
          <span className="text-[10px]">Territorio</span>
        </button>

        <button
          onClick={() => setActiveTab('usuarios')}
          className={`flex flex-col items-center gap-0.5 py-1 px-3 rounded-xl transition active:scale-95 relative ${
            activeTab === 'usuarios' ? 'text-[#0080FF] font-black' : 'text-slate-500 hover:text-slate-800 font-semibold'
          }`}
        >
          <Users className="w-5 h-5 stroke-[2.5]" />
          <span className="text-[10px]">Mandos</span>
          {systemUsers.length > 0 && (
            <span className="absolute top-0 right-1 bg-[#F4BD21] text-[#001E72] text-[9px] font-black px-1.5 py-0.2 rounded-full shadow-xs">
              {systemUsers.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('censo')}
          className={`flex flex-col items-center gap-0.5 py-1 px-3 rounded-xl transition active:scale-95 relative ${
            activeTab === 'censo' ? 'text-[#0080FF] font-black' : 'text-slate-500 hover:text-slate-800 font-semibold'
          }`}
        >
          <UserCheck className="w-5 h-5 stroke-[2.5]" />
          <span className="text-[10px]">Censo</span>
          {liveVoters.length > 0 && (
            <span className="absolute top-0 right-1 bg-[#3FBC24] text-white text-[9px] font-black px-1.5 py-0.2 rounded-full shadow-xs">
              {liveVoters.length}
            </span>
          )}
        </button>
      </nav>
    </div>
  );
}
