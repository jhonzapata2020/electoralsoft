import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSigningSecret,
  sanitizeUser,
  signSessionToken,
  verifySessionToken,
} from '../src/lib/auth-session';
import {
  canCreateUserWithRole,
  canDeleteVoter,
  canEditVoter,
  canModifyUser,
  canViewAllVoters,
  canViewVoter,
  fetchAllSupabaseRows,
  isWarRoomRole,
} from '../src/lib/server-auth';
import {
  computeDashboardSummary,
  computeGoalPercentage,
  OFFICIAL_GENERAL_GOAL,
} from '../src/lib/dashboard-metrics';
import { UsuarioSistema, Votante } from '../src/types';

const makeUser = (overrides: Partial<UsuarioSistema>): UsuarioSistema => ({
  id: 'u-1',
  documento: '1000',
  nombre_completo: 'Usuario Prueba',
  telefono: '3000000000',
  rol: 'lider_barrial',
  zona: 'urbano',
  junta_directiva_id: 1,
  meta_minima: 25,
  is_active: true,
  ...overrides,
});

const makeVoter = (overrides: Partial<Votante>): Votante => ({
  id: 'v-1',
  documento: '20000001',
  nombre_completo: 'Simpatizante Prueba',
  telefono: '3001112233',
  estudio_realizado: 'bachiller',
  zona: 'urbano',
  junta_directiva_id: 1,
  barrio_id: 85,
  registrado_por: 'u-lider-1',
  ...overrides,
});

test('1. Autorización por rol y territorio (sin confiar en datos del cliente)', () => {
  const gerente = makeUser({ id: 'u-ger', rol: 'gerente_general', junta_directiva_id: null });
  const secGen = makeUser({ id: 'u-sg', rol: 'secretaria_general', junta_directiva_id: null });
  const coord = makeUser({ id: 'u-coord', rol: 'coordinador', junta_directiva_id: null });
  const secJunta1 = makeUser({ id: 'u-s1', rol: 'secretaria', junta_directiva_id: 1 });
  const lider1 = makeUser({ id: 'u-lider-1', rol: 'lider_junta_directiva', junta_directiva_id: 1 });
  const lider2 = makeUser({ id: 'u-lider-2', rol: 'lider_barrial', junta_directiva_id: 2 });

  const votanteJ1L1 = makeVoter({ junta_directiva_id: 1, registrado_por: 'u-lider-1' });
  const votanteJ2L2 = makeVoter({ id: 'v-2', documento: '20000002', junta_directiva_id: 2, registrado_por: 'u-lider-2' });

  // War room
  assert.equal(isWarRoomRole(gerente.rol), true);
  assert.equal(isWarRoomRole(secGen.rol), true);
  assert.equal(isWarRoomRole(coord.rol), true);
  assert.equal(isWarRoomRole(secJunta1.rol), false);
  assert.equal(isWarRoomRole(lider1.rol), false);

  // Acceso a votantes
  assert.equal(canViewAllVoters(gerente.rol), true);
  assert.equal(canViewAllVoters(secJunta1.rol), false);
  assert.equal(canViewVoter(secJunta1, votanteJ1L1), true);
  assert.equal(canViewVoter(secJunta1, votanteJ2L2), false);
  assert.equal(canViewVoter(lider1, votanteJ1L1), true);
  assert.equal(canViewVoter(lider1, votanteJ2L2), false);

  // Edición y eliminación de votantes
  assert.equal(canEditVoter(gerente, votanteJ2L2), true);
  assert.equal(canEditVoter(lider1, votanteJ1L1), true);
  assert.equal(canEditVoter(lider1, votanteJ2L2), false);
  assert.equal(canEditVoter(secJunta1, votanteJ2L2), false);
  assert.equal(canDeleteVoter(gerente), true);
  assert.equal(canDeleteVoter(secGen), false);
  assert.equal(canDeleteVoter(coord), false);
  assert.equal(canDeleteVoter(secJunta1), false);
  assert.equal(canDeleteVoter(lider1), false);

  // Protección del Gerente General y regla de Baja exclusiva del Gerente General
  assert.equal(canModifyUser(secGen, gerente, { is_active: false }).allowed, false);
  assert.equal(canModifyUser(coord, gerente, { is_active: false }).allowed, false);
  assert.equal(canModifyUser(secJunta1, gerente, { is_active: false }).allowed, false);
  assert.equal(canModifyUser(gerente, gerente, { is_active: false }).allowed, false);
  assert.equal(canModifyUser(gerente, gerente, { documento: '1001' }).allowed, true);
  // Secretaria General NO puede dar de baja a nadie, pero SÍ puede editar contacto de secretarias y líderes
  assert.equal(canModifyUser(secGen, lider1, { is_active: false }).allowed, false);
  assert.equal(canModifyUser(secGen, secJunta1, {}).allowed, true);
  assert.equal(canModifyUser(secGen, lider1, {}).allowed, true);
  assert.equal(canModifyUser(secGen, coord, {}).allowed, false);
  assert.equal(canModifyUser(secGen, lider1, { documento: '9999' }).allowed, false);
  assert.equal(canModifyUser(gerente, lider1, { is_active: false }).allowed, true);
  assert.equal(canModifyUser(secJunta1, lider1, {}).allowed, false);
  assert.equal(canModifyUser(lider2, lider1, { is_active: false }).allowed, false);

  // Creación y promoción de roles: Gerente General bloqueado en API incluso para otro Gerente General
  assert.equal(canCreateUserWithRole(gerente, 'gerente_general', null).allowed, false);
  assert.equal(canCreateUserWithRole(secGen, 'gerente_general', null).allowed, false);
  assert.equal(canModifyUser(gerente, lider1, { rol: 'gerente_general' }).allowed, false);
  assert.equal(canCreateUserWithRole(secGen, 'secretaria', 1).allowed, true);
  assert.equal(canCreateUserWithRole(secJunta1, 'lider_barrial', 1).allowed, true);
  assert.equal(canCreateUserWithRole(secJunta1, 'lider_barrial', 2).allowed, false);
  assert.equal(canCreateUserWithRole(secJunta1, 'coordinador', null).allowed, false);
  assert.equal(canCreateUserWithRole(lider1, 'lider_barrial', 1).allowed, false);
});

test('2. Protección de datos, eliminación de secretos predecibles y firma de sesión', () => {
  const prevAuthSecret = process.env.AUTH_SESSION_SECRET;
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    // Sin AUTH_SESSION_SECRET (incluso si SUPABASE_SERVICE_ROLE_KEY existe) debe fallar cerrado
    delete process.env.AUTH_SESSION_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'otra_clave_de_servicio_que_no_debe_usarse_para_cookies';
    assert.throws(() => getSigningSecret(), /AUTH_SESSION_SECRET/);
    assert.equal(verifySessionToken('cualquier.token'), null);

    // Con AUTH_SESSION_SECRET < 32 caracteres también debe fallar cerrado
    process.env.AUTH_SESSION_SECRET = 'clave_demasiado_corta_123';
    assert.throws(() => getSigningSecret(), /32 caracteres/);

    // Con secreto >= 32 caracteres firma y verifica correctamente, y rechaza manipulación
    process.env.AUTH_SESSION_SECRET = 'test_secret_clave_segura_32_caracteres_minimo';
    const token = signSessionToken({
      id: 'u-ger',
      documento: '1001',
      rol: 'gerente_general',
      zona: 'urbano',
    });
    const verified = verifySessionToken(token);
    assert.ok(verified);
    assert.equal(verified.id, 'u-ger');
    assert.equal(verified.rol, 'gerente_general');

    // Token manipulado -> rechazado
    const tampered = `${token.slice(0, -4)}AAAA`;
    assert.equal(verifySessionToken(tampered), null);

    // sanitizeUser nunca expone password_hash
    const rawUser = {
      ...makeUser({ id: 'u-1', documento: '1001' }),
      password_hash: '$2a$10$secrethashvalue',
    };
    const safe = sanitizeUser(rawUser);
    assert.equal('password_hash' in safe, false);
    assert.equal(safe.documento, '1001');
  } finally {
    if (prevAuthSecret !== undefined) process.env.AUTH_SESSION_SECRET = prevAuthSecret;
    else delete process.env.AUTH_SESSION_SECRET;
    if (prevServiceKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});

test('3. Cálculo de porcentaje y meta oficial de 33.000 (incluyendo 0 registros)', () => {
  assert.equal(OFFICIAL_GENERAL_GOAL, 33000);

  const zero = computeGoalPercentage(0);
  assert.equal(zero.raw, 0);
  assert.equal(zero.barPercent, 0);
  assert.equal(zero.display, '0%');

  const four = computeGoalPercentage(4);
  assert.ok(four.raw > 0);
  assert.equal(four.display, '0.01%');

  const fivePct = computeGoalPercentage(1650);
  assert.equal(fivePct.display, '5.0%');

  const full = computeGoalPercentage(33000);
  assert.equal(full.raw, 100);
  assert.equal(full.barPercent, 100);
  assert.equal(full.display, '100%');

  const summaryZero = computeDashboardSummary([], []);
  assert.equal(summaryZero.totalVotantes, 0);
  assert.equal(summaryZero.metaGeneral, 33000);
  assert.equal(summaryZero.porcentajeMeta.display, '0%');
});

test('4. Escala > 1.000 registros, deduplicación, separación de usuarios y calidad territorial', () => {
  const syntheticVoters: Array<
    Pick<Votante, 'documento' | 'zona' | 'junta_directiva_id' | 'barrio_id' | 'vereda_id'>
  > = [];

  // 1.250 votantes reales (> 1.000) distribuidos entre urbano y rural
  for (let i = 1; i <= 1250; i++) {
    const isRural = i > 1100;
    syntheticVoters.push({
      documento: String(10000000 + i),
      zona: isRural ? 'rural' : 'urbano',
      junta_directiva_id: isRural ? null : ((i - 1) % 11) + 1,
      barrio_id: isRural ? null : i === 1 ? null : 85 + ((i - 1) % 40),
      vereda_id: isRural ? (i === 1250 ? null : 1) : null,
    });
  }

  // Insertar 3 duplicados intencionales para comprobar que no se cuentan doble
  syntheticVoters.push({ ...syntheticVoters[0] });
  syntheticVoters.push({ ...syntheticVoters[1] });
  syntheticVoters.push({ ...syntheticVoters[2] });

  const syntheticUsers: Array<
    Pick<UsuarioSistema, 'rol' | 'junta_directiva_id' | 'is_active' | 'documento' | 'zona'>
  > = [
    { documento: '90001', zona: 'urbano', rol: 'gerente_general', junta_directiva_id: null, is_active: true },
    { documento: '90002', zona: 'urbano', rol: 'secretaria_general', junta_directiva_id: null, is_active: true },
    { documento: '90003', zona: 'urbano', rol: 'coordinador', junta_directiva_id: null, is_active: true },
    { documento: '90004', zona: 'urbano', rol: 'secretaria', junta_directiva_id: 1, is_active: true },
    { documento: '90005', zona: 'urbano', rol: 'lider_junta_directiva', junta_directiva_id: 1, is_active: true },
    { documento: '90006', zona: 'urbano', rol: 'lider_equipo_operativo', junta_directiva_id: 1, is_active: true },
    { documento: '90007', zona: 'urbano', rol: 'lider_barrial', junta_directiva_id: 1, is_active: true },
    // Usuario inactivo: NO debe sumarse al Censo Registrado
    { documento: '90008', zona: 'urbano', rol: 'lider_barrial', junta_directiva_id: 2, is_active: false },
    // Usuario activo cuya cédula ya existe en votantes: NO debe contarse doble
    { documento: '10000001', zona: 'rural', rol: 'lider_veredal', junta_directiva_id: null, is_active: true },
  ];

  const summary = computeDashboardSummary(syntheticVoters, syntheticUsers);

  // Votantes puros siguen en 1250; Censo General suma los 7 usuarios activos únicos (sin duplicar 10000001 ni contar inactivos)
  assert.equal(summary.totalVotantes, 1250);
  assert.equal(summary.usuariosActivosEnCenso, 7);
  assert.equal(summary.totalCensoGeneral, 1257);
  assert.equal(summary.duplicatesDetected, 3);
  assert.equal(summary.urbanos, 1107);
  assert.equal(summary.rurales, 150);
  assert.equal(summary.urbanos + summary.rurales, summary.totalCensoGeneral);
  assert.equal(summary.sinBarrioAsignado, 2); // i=1 urbano sin barrio + i=1250 rural sin vereda
  assert.equal(summary.totalUsuariosEstructura, 9);
  assert.equal(summary.usuariosActivos, 8);

  // Desglose por rol incluye lider_barrial
  const barrialRole = summary.estructuraPorRol.find((r) => r.rol === 'lider_barrial');
  assert.ok(barrialRole);
  assert.equal(barrialRole.total, 2);
  assert.equal(barrialRole.activos, 1);

  // 11 Juntas y 11 Equipos completos + reconciliación transparente de metas
  assert.equal(summary.juntas.length, 11);
  assert.equal(summary.equipos.length, 11);
  assert.equal(summary.reconciliacionMetas.metaGeneral, 33000);
  assert.equal(summary.reconciliacionMetas.metaJuntasTotal, 5500);
  assert.equal(summary.reconciliacionMetas.metaEquiposTotal, 16500);
  assert.equal(summary.reconciliacionMetas.brechaSinDistribuir, 16500);
});

test('5. Paginación en servidor (fetchAllSupabaseRows) no pierde registros por encima de 1.000', async () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalFetch = global.fetch;

  const totalDataset = Array.from({ length: 2350 }, (_, idx) => ({
    id: `row-${idx + 1}`,
    documento: String(30000000 + idx),
  }));

  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://mock.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock_service_role_key_1234567890';

    let calls = 0;
    global.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls++;
      const headers = (init?.headers || {}) as Record<string, string>;
      const range = headers.Range || headers.range || '0-999';
      const [startStr, endStr] = range.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      const slice = totalDataset.slice(start, end + 1);
      return new Response(JSON.stringify(slice), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const allRows = await fetchAllSupabaseRows<{ id: string; documento: string }>(
      'https://mock.supabase.co/rest/v1/votantes?select=id,documento',
      'mock_service_role_key_1234567890'
    );

    assert.equal(allRows.length, 2350);
    assert.equal(calls, 3); // 0-999, 1000-1999, 2000-2999
    assert.equal(allRows[0].id, 'row-1');
    assert.equal(allRows[2349].id, 'row-2350');
  } finally {
    global.fetch = originalFetch;
    if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (prevService !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevService;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});
