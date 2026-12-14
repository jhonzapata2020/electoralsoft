import { Barrio, JuntaDirectiva, Rol, UsuarioSistema, Votante } from '../types';
import { OFFICIAL_BARRIOS, OFFICIAL_JUNTAS } from './territory-data';

export const OFFICIAL_GENERAL_GOAL = 33000;
export const OFFICIAL_JUNTAS_COUNT = 11;
export const META_LIDERES_POR_JUNTA = 20;
export const META_VOTOS_POR_JUNTA = 500;
export const META_LIDERES_POR_EQUIPO = 60; // 20 JD + 40 Operativos
export const META_VOTOS_POR_EQUIPO = 1500;
export const META_JUNTAS_TOTAL = OFFICIAL_JUNTAS_COUNT * META_VOTOS_POR_JUNTA; // 5.500
export const META_EQUIPOS_TOTAL = OFFICIAL_JUNTAS_COUNT * META_VOTOS_POR_EQUIPO; // 16.500

export interface GoalPercentage {
  raw: number;
  barPercent: number;
  display: string;
}

export interface RoleStructureItem {
  rol: Rol;
  label: string;
  total: number;
  activos: number;
}

export interface JuntaMetric {
  id: number;
  numero: number;
  nombre: string;
  nombreCorte: string;
  nombreCompleto: string;
  votos: number;
  lideresJD: number;
  lideresTotal: number;
  metaLideres: number;
  metaVotos: number;
  pct: number;
  status: 'verde' | 'amarillo' | 'rojo';
}

export interface EquipoMetric {
  id: number;
  numero: number;
  nombre: string;
  nombreCorte: string;
  nombreCompleto: string;
  votos: number;
  lideresJD: number;
  lideresOp: number;
  lideresTotal: number;
  metaLideres: number;
  metaVotos: number;
  pct: number;
  status: 'verde' | 'amarillo' | 'rojo';
}

export interface BarrioMetric {
  id: number;
  nombre: string;
  junta_directiva_id: number;
  juntaNombre: string;
  votos: number;
}

export interface DashboardSummary {
  generatedAt: string;
  totalCensoGeneral: number;
  usuariosActivosEnCenso: number;
  totalVotantes: number;
  duplicatesDetected: number;
  metaGeneral: number;
  porcentajeMeta: GoalPercentage;
  urbanos: number;
  rurales: number;
  sinBarrioAsignado: number;
  sinJuntaUrbanaAsignada: number;
  juntas: JuntaMetric[];
  equipos: EquipoMetric[];
  barrios: BarrioMetric[];
  barriosConVotos: number;
  barriosPorReforzar: number;
  barrioLider: { nombre: string; votos: number };
  totalUsuariosEstructura: number;
  usuariosActivos: number;
  estructuraPorRol: RoleStructureItem[];
  reconciliacionMetas: {
    metaGeneral: number;
    metaJuntasTotal: number;
    metaEquiposTotal: number;
    brechaSinDistribuir: number;
  };
}

export const ROLE_LABELS: Record<Rol, string> = {
  gerente_general: 'Gerente General',
  coordinador: 'Coordinadores',
  secretaria_general: 'Secretaría General',
  secretaria: 'Secretarias de Equipo',
  lider_junta_directiva: 'Líderes Junta Directiva',
  lider_equipo_operativo: 'Líderes Equipo Operativo',
  lider_barrial: 'Líderes Barriales',
  lider_veredal: 'Líderes Veredales',
};

const ALL_ROLES_ORDER: Rol[] = [
  'gerente_general',
  'coordinador',
  'secretaria_general',
  'secretaria',
  'lider_junta_directiva',
  'lider_equipo_operativo',
  'lider_barrial',
  'lider_veredal',
];

export function computeGoalPercentage(
  totalVotantes: number,
  goal: number = OFFICIAL_GENERAL_GOAL
): GoalPercentage {
  const safeTotal = Number.isFinite(totalVotantes) && totalVotantes > 0 ? totalVotantes : 0;
  const safeGoal = Number.isFinite(goal) && goal > 0 ? goal : OFFICIAL_GENERAL_GOAL;

  if (safeTotal === 0) {
    return { raw: 0, barPercent: 0, display: '0%' };
  }

  const raw = (safeTotal / safeGoal) * 100;
  const barPercent = Math.min(100, Math.max(0, raw));

  let display: string;
  if (raw < 0.01) {
    display = '<0.01%';
  } else if (raw < 1) {
    display = `${raw.toFixed(2)}%`;
  } else if (raw < 10) {
    display = `${raw.toFixed(1)}%`;
  } else {
    display = `${Math.round(raw)}%`;
  }

  return { raw, barPercent, display };
}

export function deduplicateVoters<T extends Pick<Votante, 'documento'>>(voters: T[]): {
  unique: T[];
  duplicatesDetected: number;
} {
  const seen = new Map<string, T>();
  let duplicatesDetected = 0;

  for (const voter of voters) {
    const key = String(voter.documento || '').trim();
    if (!key) continue;
    if (seen.has(key)) {
      duplicatesDetected++;
      continue;
    }
    seen.set(key, voter);
  }

  return {
    unique: Array.from(seen.values()),
    duplicatesDetected,
  };
}

export function computeDashboardSummary(
  voters: Array<
    Pick<
      Votante,
      'documento' | 'zona' | 'junta_directiva_id' | 'barrio_id' | 'vereda_id'
    >
  >,
  users: Array<
    Pick<UsuarioSistema, 'rol' | 'junta_directiva_id' | 'is_active'> &
      Partial<Pick<UsuarioSistema, 'documento' | 'zona' | 'barrio_id'>>
  >,
  territory?: { juntas?: JuntaDirectiva[]; barrios?: Barrio[] }
): DashboardSummary {
  const juntasCatalog =
    territory?.juntas && territory.juntas.length === OFFICIAL_JUNTAS_COUNT
      ? territory.juntas
      : OFFICIAL_JUNTAS;
  const barriosCatalog =
    territory?.barrios && territory.barrios.length > 0 ? territory.barrios : OFFICIAL_BARRIOS;

  // 1. Deduplicar simpatizantes por cédula para no contar doble a ninguna persona
  const { unique: uniqueVoters, duplicatesDetected } = deduplicateVoters(voters);
  const totalVotantes = uniqueVoters.length;
  const seenDocs = new Set<string>(
    uniqueVoters.map((v) => String(v.documento || '').trim()).filter(Boolean)
  );

  // 2. Conteos por zona y calidad territorial
  let urbanos = 0;
  let rurales = 0;
  let sinBarrioAsignado = 0;
  let sinJuntaUrbanaAsignada = 0;

  const votosPorJunta = new Map<number, number>();
  const votosPorBarrio = new Map<number, number>();

  for (const v of uniqueVoters) {
    if (v.zona === 'rural') {
      rurales++;
      if (!v.vereda_id) {
        sinBarrioAsignado++;
      }
    } else {
      urbanos++;
      if (!v.barrio_id) {
        sinBarrioAsignado++;
      }
      if (!v.junta_directiva_id) {
        sinJuntaUrbanaAsignada++;
      }
    }

    if (v.junta_directiva_id != null) {
      const jId = Number(v.junta_directiva_id);
      votosPorJunta.set(jId, (votosPorJunta.get(jId) || 0) + 1);
    }

    if (v.barrio_id != null) {
      const bId = Number(v.barrio_id);
      votosPorBarrio.set(bId, (votosPorBarrio.get(bId) || 0) + 1);
    }
  }

  // 3. Estructura de usuarios + suma de usuarios activos únicos al Censo General (sin duplicar cédulas)
  const roleStats = new Map<Rol, { total: number; activos: number }>();
  for (const r of ALL_ROLES_ORDER) {
    roleStats.set(r, { total: 0, activos: 0 });
  }

  const lideresJDPorJunta = new Map<number, number>();
  const lideresOpPorJunta = new Map<number, number>();
  let usuariosActivos = 0;
  let usuariosActivosEnCenso = 0;

  for (const u of users) {
    const entry = roleStats.get(u.rol) || { total: 0, activos: 0 };
    entry.total++;
    if (u.is_active) {
      entry.activos++;
      usuariosActivos++;

      const userDoc = String(u.documento || '').trim();
      const alreadyCounted = userDoc ? seenDocs.has(userDoc) : false;
      if (!alreadyCounted) {
        if (userDoc) seenDocs.add(userDoc);
        usuariosActivosEnCenso++;
        if (u.zona === 'rural') {
          rurales++;
        } else {
          urbanos++;
        }
        // Sumar también el voto propio del usuario activo a su Junta/Equipo y Barrio si los tiene asignados
        if (u.junta_directiva_id != null) {
          const jId = Number(u.junta_directiva_id);
          votosPorJunta.set(jId, (votosPorJunta.get(jId) || 0) + 1);
        }
        if (u.barrio_id != null) {
          const bId = Number(u.barrio_id);
          votosPorBarrio.set(bId, (votosPorBarrio.get(bId) || 0) + 1);
        }
      }
    }
    roleStats.set(u.rol, entry);

    if (u.junta_directiva_id != null) {
      const jId = Number(u.junta_directiva_id);
      if (u.rol === 'lider_junta_directiva') {
        lideresJDPorJunta.set(jId, (lideresJDPorJunta.get(jId) || 0) + 1);
      } else if (u.rol === 'lider_equipo_operativo' || u.rol === 'lider_barrial') {
        lideresOpPorJunta.set(jId, (lideresOpPorJunta.get(jId) || 0) + 1);
      }
    }
  }

  const totalCensoGeneral = totalVotantes + usuariosActivosEnCenso;
  const porcentajeMeta = computeGoalPercentage(totalCensoGeneral, OFFICIAL_GENERAL_GOAL);

  const estructuraPorRol: RoleStructureItem[] = ALL_ROLES_ORDER.map((rol) => {
    const stats = roleStats.get(rol) || { total: 0, activos: 0 };
    return {
      rol,
      label: ROLE_LABELS[rol],
      total: stats.total,
      activos: stats.activos,
    };
  });

  // 4. Desglose de 11 Juntas Directivas y 11 Equipos Operativos
  const juntas: JuntaMetric[] = juntasCatalog.slice(0, OFFICIAL_JUNTAS_COUNT).map((j) => {
    const votos = votosPorJunta.get(Number(j.id)) || 0;
    const lideresJD = lideresJDPorJunta.get(Number(j.id)) || 0;
    const pct = Math.min(100, Math.round((votos / META_VOTOS_POR_JUNTA) * 100));
    return {
      id: j.id,
      numero: j.numero,
      nombre: j.nombre,
      nombreCorte: `JD ${j.id}`,
      nombreCompleto: `Junta Directiva ${j.id}`,
      votos,
      lideresJD,
      lideresTotal: lideresJD,
      metaLideres: META_LIDERES_POR_JUNTA,
      metaVotos: META_VOTOS_POR_JUNTA,
      pct,
      status: pct >= 80 ? 'verde' : pct >= 40 ? 'amarillo' : 'rojo',
    };
  });

  const equipos: EquipoMetric[] = juntasCatalog.slice(0, OFFICIAL_JUNTAS_COUNT).map((j) => {
    const votos = votosPorJunta.get(Number(j.id)) || 0;
    const lideresJD = lideresJDPorJunta.get(Number(j.id)) || 0;
    const lideresOp = lideresOpPorJunta.get(Number(j.id)) || 0;
    const lideresTotal = lideresJD + lideresOp;
    const pct = Math.min(100, Math.round((votos / META_VOTOS_POR_EQUIPO) * 100));
    return {
      id: j.id,
      numero: j.numero,
      nombre: `Equipo Operativo ${j.id}`,
      nombreCorte: `Eq ${j.id}`,
      nombreCompleto: `Equipo Operativo ${j.id}`,
      votos,
      lideresJD,
      lideresOp,
      lideresTotal,
      metaLideres: META_LIDERES_POR_EQUIPO,
      metaVotos: META_VOTOS_POR_EQUIPO,
      pct,
      status: pct >= 80 ? 'verde' : pct >= 40 ? 'amarillo' : 'rojo',
    };
  });

  // 5. Desglose de Barrios (sin metas inventadas por barrio)
  const barrios: BarrioMetric[] = barriosCatalog.map((b) => {
    const votos = votosPorBarrio.get(Number(b.id)) || 0;
    return {
      id: b.id,
      nombre: b.nombre,
      junta_directiva_id: b.junta_directiva_id,
      juntaNombre: `Junta Directiva ${b.junta_directiva_id}`,
      votos,
    };
  });

  const barriosOrdenados = [...barrios].sort((a, b) => b.votos - a.votos);
  const barriosConVotos = barrios.filter((b) => b.votos > 0).length;
  const barriosPorReforzar = Math.max(0, barrios.length - barriosConVotos);
  const barrioLider =
    barriosOrdenados.length > 0 && barriosOrdenados[0].votos > 0
      ? { nombre: barriosOrdenados[0].nombre, votos: barriosOrdenados[0].votos }
      : { nombre: 'Sin registros', votos: 0 };

  return {
    generatedAt: new Date().toISOString(),
    totalCensoGeneral,
    usuariosActivosEnCenso,
    totalVotantes,
    duplicatesDetected,
    metaGeneral: OFFICIAL_GENERAL_GOAL,
    porcentajeMeta,
    urbanos,
    rurales,
    sinBarrioAsignado,
    sinJuntaUrbanaAsignada,
    juntas,
    equipos,
    barrios,
    barriosConVotos,
    barriosPorReforzar,
    barrioLider,
    totalUsuariosEstructura: users.length,
    usuariosActivos,
    estructuraPorRol,
    reconciliacionMetas: {
      metaGeneral: OFFICIAL_GENERAL_GOAL,
      metaJuntasTotal: META_JUNTAS_TOTAL,
      metaEquiposTotal: META_EQUIPOS_TOTAL,
      brechaSinDistribuir: OFFICIAL_GENERAL_GOAL - META_EQUIPOS_TOTAL,
    },
  };
}
