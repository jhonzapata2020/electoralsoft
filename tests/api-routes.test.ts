import test from 'node:test';
import assert from 'node:assert/strict';
import { SESSION_COOKIE_NAME, signSessionToken } from '../src/lib/auth-session';
import { partitionPendingByOwner } from '../src/lib/offline-sync';
import {
  GET as getVoters,
  POST as postVoters,
  PATCH as patchVoters,
  DELETE as deleteVoters,
} from '../src/app/api/voters/route';
import {
  GET as getUsers,
  POST as postUsers,
  PATCH as patchUsers,
} from '../src/app/api/users/route';
import { GET as getSummary } from '../src/app/api/dashboard/summary/route';
import { UsuarioSistema, Votante } from '../src/types';

const TEST_SECRET = 'clave_de_prueba_aleatoria_segura_de_al_menos_32_chars_2026';
const TEST_URL = 'https://mock-supabase.local';
const TEST_SERVICE_KEY = 'mock_service_role_key_only_for_tests_123456';

const USERS_DB: Record<string, UsuarioSistema> = {
  'u-ger': {
    id: 'u-ger',
    documento: '1001',
    nombre_completo: 'Gerente Prueba',
    telefono: '3000000001',
    rol: 'gerente_general',
    zona: 'urbano',
    junta_directiva_id: null,
    meta_minima: 33000,
    is_active: true,
  },
  'u-sec1': {
    id: 'u-sec1',
    documento: '1004',
    nombre_completo: 'Secretaria Junta 1',
    telefono: '3000000004',
    rol: 'secretaria',
    zona: 'urbano',
    junta_directiva_id: 1,
    meta_minima: 500,
    is_active: true,
  },
  'u-sec-sin-junta': {
    id: 'u-sec-sin-junta',
    documento: '1014',
    nombre_completo: 'Secretaria Sin Junta',
    telefono: '3000000014',
    rol: 'secretaria',
    zona: 'urbano',
    junta_directiva_id: null,
    meta_minima: 500,
    is_active: true,
  },
  'u-lider1': {
    id: 'u-lider1',
    documento: '1005',
    nombre_completo: 'Lider Junta 1',
    telefono: '3000000005',
    rol: 'lider_junta_directiva',
    zona: 'urbano',
    junta_directiva_id: 1,
    meta_minima: 25,
    is_active: true,
  },
  'u-lider-sin-junta': {
    id: 'u-lider-sin-junta',
    documento: '1015',
    nombre_completo: 'Lider Sin Junta',
    telefono: '3000000015',
    rol: 'lider_junta_directiva',
    zona: 'urbano',
    junta_directiva_id: null,
    meta_minima: 25,
    is_active: true,
  },
  'u-barrial-ok': {
    id: 'u-barrial-ok',
    documento: '1016',
    nombre_completo: 'Lider Barrial 85',
    telefono: '3000000016',
    rol: 'lider_barrial',
    zona: 'urbano',
    junta_directiva_id: 1,
    barrio_id: 85,
    meta_minima: 25,
    is_active: true,
  },
  'u-barrial-sin-barrio': {
    id: 'u-barrial-sin-barrio',
    documento: '1017',
    nombre_completo: 'Lider Barrial Sin Barrio',
    telefono: '3000000017',
    rol: 'lider_barrial',
    zona: 'urbano',
    junta_directiva_id: 1,
    barrio_id: null,
    meta_minima: 25,
    is_active: true,
  },
  'u-veredal-sin-vereda': {
    id: 'u-veredal-sin-vereda',
    documento: '1018',
    nombre_completo: 'Lider Veredal Sin Vereda',
    telefono: '3000000018',
    rol: 'lider_veredal',
    zona: 'rural',
    junta_directiva_id: null,
    vereda_id: null,
    meta_minima: 25,
    is_active: true,
  },
  'u-inactivo': {
    id: 'u-inactivo',
    documento: '1099',
    nombre_completo: 'Usuario Inactivo',
    telefono: '3000000099',
    rol: 'coordinador',
    zona: 'urbano',
    junta_directiva_id: null,
    meta_minima: 1000,
    is_active: false,
  },
};

const VOTERS_DB: Votante[] = [
  {
    id: 'v-1',
    documento: '55500001',
    nombre_completo: 'Simpatizante Junta Uno',
    telefono: '3110000001',
    estudio_realizado: 'bachiller',
    zona: 'urbano',
    junta_directiva_id: 1,
    barrio_id: 85,
    registrado_por: 'u-lider1',
  },
];

function makeCookieHeader(user: UsuarioSistema): string {
  const token = signSessionToken({
    id: user.id,
    documento: user.documento,
    rol: user.rol,
    zona: user.zona,
  });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function withMockEnvAndFetch(fn: () => Promise<void>) {
  return async () => {
    const prevAuth = process.env.AUTH_SESSION_SECRET;
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const originalFetch = global.fetch;

    process.env.AUTH_SESSION_SECRET = TEST_SECRET;
    process.env.NEXT_PUBLIC_SUPABASE_URL = TEST_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = TEST_SERVICE_KEY;

    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || 'GET').toUpperCase();

      // Lookup de usuario activo en requireAuthenticatedUser / PATCH target
      if (urlStr.includes('/rest/v1/usuarios_sistema')) {
        const idMatch = urlStr.match(/id=eq\.([^&]+)/);
        const docMatch = urlStr.match(/documento=in\.\(([^)]+)\)/);

        if (method === 'GET' && idMatch) {
          const uid = decodeURIComponent(idMatch[1]);
          const found = USERS_DB[uid];
          const requiresActive = urlStr.includes('is_active=eq.true');
          const rows = found && (!requiresActive || found.is_active) ? [found] : [];
          return new Response(JSON.stringify(rows), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (method === 'GET' && docMatch) {
          const docs = decodeURIComponent(docMatch[1]).replace(/"/g, '').split(',');
          const rows = Object.values(USERS_DB).filter((u) => docs.includes(u.documento));
          return new Response(JSON.stringify(rows), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (method === 'GET') {
          return new Response(JSON.stringify(Object.values(USERS_DB)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (urlStr.includes('/rest/v1/votantes')) {
        const docInMatch = urlStr.match(/documento=in\.\(([^)]+)\)/);
        const idMatch = urlStr.match(/id=eq\.([^&]+)/);

        if (method === 'GET' && docInMatch) {
          const docs = decodeURIComponent(docInMatch[1]).replace(/"/g, '').split(',');
          const rows = VOTERS_DB.filter((v) => docs.includes(v.documento));
          return new Response(JSON.stringify(rows), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (method === 'GET' && idMatch) {
          const vid = decodeURIComponent(idMatch[1]);
          const rows = VOTERS_DB.filter((v) => v.id === vid);
          return new Response(JSON.stringify(rows), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (method === 'GET') {
          return new Response(JSON.stringify(VOTERS_DB), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Content-Range': `0-${VOTERS_DB.length - 1}/${VOTERS_DB.length}`,
            },
          });
        }

        return new Response(JSON.stringify([VOTERS_DB[0]]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;

    try {
      await fn();
    } finally {
      global.fetch = originalFetch;
      if (prevAuth !== undefined) process.env.AUTH_SESSION_SECRET = prevAuth;
      else delete process.env.AUTH_SESSION_SECRET;
      if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (prevService !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevService;
      else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
  };
}

test(
  'Rutas API: rechazan peticiones sin sesión o con usuario inactivo (401)',
  withMockEnvAndFetch(async () => {
    const resVoters = await getVoters(new Request('http://localhost/api/voters'));
    assert.equal(resVoters.status, 401);

    const resUsers = await getUsers(new Request('http://localhost/api/users'));
    assert.equal(resUsers.status, 401);

    const resSummary = await getSummary(new Request('http://localhost/api/dashboard/summary'));
    assert.equal(resSummary.status, 401);

    // Usuario inactivo en Supabase aunque tenga cookie firmada -> 401
    const inactiveCookie = makeCookieHeader(USERS_DB['u-inactivo']);
    const resInactive = await getVoters(
      new Request('http://localhost/api/voters', { headers: { cookie: inactiveCookie } })
    );
    assert.equal(resInactive.status, 401);
  })
);

test(
  'Rutas API: ?doc= nunca expone cédula, nombre ni rol de terceros',
  withMockEnvAndFetch(async () => {
    const liderCookie = makeCookieHeader(USERS_DB['u-lider1']);

    const resVoterDoc = await getVoters(
      new Request('http://localhost/api/voters?doc=55500001', { headers: { cookie: liderCookie } })
    );
    assert.equal(resVoterDoc.status, 200);
    const bodyVoterDoc = await resVoterDoc.json();
    assert.deepEqual(bodyVoterDoc, { exists: true });
    assert.equal('nombre_completo' in bodyVoterDoc, false);
    assert.equal('documento' in bodyVoterDoc, false);
    assert.equal('rol' in bodyVoterDoc, false);

    const resUserDoc = await getUsers(
      new Request('http://localhost/api/users?doc=1001', { headers: { cookie: liderCookie } })
    );
    assert.equal(resUserDoc.status, 200);
    const bodyUserDoc = await resUserDoc.json();
    assert.deepEqual(bodyUserDoc, { exists: true });
    assert.equal('nombre_completo' in bodyUserDoc, false);
    assert.equal('rol' in bodyUserDoc, false);
  })
);

test(
  'Rutas API: POST y PATCH de votantes bloquean territorio ajeno incluso para el creador (403)',
  withMockEnvAndFetch(async () => {
    const liderCookie = makeCookieHeader(USERS_DB['u-lider1']);

    // Líder de Junta 1 intentando crear votante en Junta 2 -> 403
    const postOutOfScope = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: liderCookie },
        body: JSON.stringify({
          documento: '99988877',
          nombre_completo: 'Prueba Fuera Territorio',
          telefono: '3001234567',
          estudio_realizado: 'bachiller',
          zona: 'urbano',
          junta_directiva_id: 2,
          barrio_id: 89,
        }),
      })
    );
    assert.equal(postOutOfScope.status, 403);

    // Líder de Junta 1 intentando reasignar SU PROPIO votante (v-1) a Junta 2 o zona rural -> 403
    const patchReassign = await patchVoters(
      new Request('http://localhost/api/voters', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: liderCookie },
        body: JSON.stringify({
          id: 'v-1',
          zona: 'urbano',
          junta_directiva_id: 2,
          barrio_id: 89,
        }),
      })
    );
    assert.equal(patchReassign.status, 403);

    // Líder intentando borrar votante (incluso enviando requester_rol falso) -> 403
    const delAttempt = await deleteVoters(
      new Request('http://localhost/api/voters', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', cookie: liderCookie },
        body: JSON.stringify({ id: 'v-1', requester_rol: 'gerente_general' }),
      })
    );
    assert.equal(delAttempt.status, 403);
  })
);

test(
  'Rutas API: bloquean escalamiento y creación/promoción de Gerente General (403)',
  withMockEnvAndFetch(async () => {
    const gerenteCookie = makeCookieHeader(USERS_DB['u-ger']);
    const sec1Cookie = makeCookieHeader(USERS_DB['u-sec1']);

    // Incluso un gerente_general no puede crear otro gerente_general por API -> 403
    const createGG = await postUsers(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: gerenteCookie },
        body: JSON.stringify({
          documento: '77777777',
          nombre_completo: 'Otro Gerente',
          telefono: '3007777777',
          rol: 'gerente_general',
        }),
      })
    );
    assert.equal(createGG.status, 403);

    // Incluso un gerente_general no puede promover a un líder a gerente_general por API -> 403
    const promoteGG = await patchUsers(
      new Request('http://localhost/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: gerenteCookie },
        body: JSON.stringify({
          id: 'u-lider1',
          rol: 'gerente_general',
        }),
      })
    );
    assert.equal(promoteGG.status, 403);

    // Secretaria de Junta 1 intentando crear Coordinador -> 403
    const secCreateCoord = await postUsers(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: sec1Cookie },
        body: JSON.stringify({
          documento: '77777778',
          nombre_completo: 'Intento Escalamiento',
          telefono: '3007777778',
          rol: 'coordinador',
        }),
      })
    );
    assert.equal(secCreateCoord.status, 403);

    // Secretaria de Junta 1 intentando consultar resumen ejecutivo War Room -> 403
    const secSummary = await getSummary(
      new Request('http://localhost/api/dashboard/summary', { headers: { cookie: sec1Cookie } })
    );
    assert.equal(secSummary.status, 403);
  })
);

test('Cola offline: aísla pendientes por usuario origen y nunca los sincroniza ni borra bajo otra sesión', () => {
  const queue = [
    { id: 'p-1', documento: '111', _owner_user_id: 'u-lider1', registrado_por: 'u-lider1' },
    { id: 'p-2', documento: '222', _owner_user_id: 'u-lider2', registrado_por: 'u-lider2' },
    { id: 'p-3', documento: '333', registrado_por: 'u-lider1' },
  ];

  const forLider1 = partitionPendingByOwner(queue, 'u-lider1');
  assert.equal(forLider1.own.length, 2);
  assert.equal(forLider1.foreign.length, 1);
  assert.equal(forLider1.foreign[0].id, 'p-2');

  // Si cambia a u-lider2, los 2 registros de u-lider1 quedan intactos en foreign (no se mezclan ni se pierden)
  const forLider2 = partitionPendingByOwner(queue, 'u-lider2');
  assert.equal(forLider2.own.length, 1);
  assert.equal(forLider2.own[0].id, 'p-2');
  assert.equal(forLider2.foreign.length, 2);

  // Sin sesión activa, no se sincroniza nada y todo se conserva
  const noSession = partitionPendingByOwner(queue, null);
  assert.equal(noSession.own.length, 0);
  assert.equal(noSession.foreign.length, 3);
});

test(
  'Rutas API: asignaciones territoriales nulas son rechazadas por defecto (fail-closed 403)',
  withMockEnvAndFetch(async () => {
    // 1. Líder urbano sin junta no puede crear votantes
    const resLiderSinJunta = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: makeCookieHeader(USERS_DB['u-lider-sin-junta']) },
        body: JSON.stringify({
          documento: '88000001',
          nombre_completo: 'Prueba Sin Junta',
          telefono: '3001111111',
          estudio_realizado: 'bachiller',
          zona: 'urbano',
          junta_directiva_id: 1,
          barrio_id: 85,
        }),
      })
    );
    assert.equal(resLiderSinJunta.status, 403);

    // 2. Líder barrial sin barrio asignado no puede crear votantes
    const resBarrialSinBarrio = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: makeCookieHeader(USERS_DB['u-barrial-sin-barrio']) },
        body: JSON.stringify({
          documento: '88000002',
          nombre_completo: 'Prueba Sin Barrio',
          telefono: '3001111112',
          estudio_realizado: 'bachiller',
          zona: 'urbano',
          junta_directiva_id: 1,
          barrio_id: 85,
        }),
      })
    );
    assert.equal(resBarrialSinBarrio.status, 403);

    // 3. Líder barrial con barrio 85 no puede crear votante en barrio 86 (misma junta 1, otro barrio)
    const resBarrialOtroBarrio = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: makeCookieHeader(USERS_DB['u-barrial-ok']) },
        body: JSON.stringify({
          documento: '88000003',
          nombre_completo: 'Prueba Otro Barrio',
          telefono: '3001111113',
          estudio_realizado: 'bachiller',
          zona: 'urbano',
          junta_directiva_id: 1,
          barrio_id: 86,
        }),
      })
    );
    assert.equal(resBarrialOtroBarrio.status, 403);

    // 4. Líder veredal sin vereda asignada no puede crear votantes
    const resVeredalSinVereda = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: makeCookieHeader(USERS_DB['u-veredal-sin-vereda']) },
        body: JSON.stringify({
          documento: '88000004',
          nombre_completo: 'Prueba Sin Vereda',
          telefono: '3001111114',
          estudio_realizado: 'bachiller',
          zona: 'rural',
          vereda_id: 1,
        }),
      })
    );
    assert.equal(resVeredalSinVereda.status, 403);

    // 5. Secretaria sin junta no puede crear líderes territoriales
    const resSecSinJunta = await postUsers(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: makeCookieHeader(USERS_DB['u-sec-sin-junta']) },
        body: JSON.stringify({
          documento: '88000005',
          nombre_completo: 'Lider Nuevo',
          telefono: '3001111115',
          rol: 'lider_barrial',
          junta_directiva_id: 1,
        }),
      })
    );
    assert.equal(resSecSinJunta.status, 403);

    // 6. Coherencia de catálogo: barrio 89 (Junta 2) enviado con junta_directiva_id 1 -> 403
    const resCatalogMismatch = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: makeCookieHeader(USERS_DB['u-ger']) },
        body: JSON.stringify({
          documento: '88000006',
          nombre_completo: 'Incoherencia Catalogo',
          telefono: '3001111116',
          estudio_realizado: 'bachiller',
          zona: 'urbano',
          junta_directiva_id: 1,
          barrio_id: 89,
        }),
      })
    );
    assert.equal(resCatalogMismatch.status, 403);
  })
);

test('Rutas API y doc-uniqueness: fallos de Supabase detienen la operación (fail-closed, nunca fallback)', async () => {
  const prevAuth = process.env.AUTH_SESSION_SECRET;
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalFetch = global.fetch;

  process.env.AUTH_SESSION_SECRET = TEST_SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = TEST_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = TEST_SERVICE_KEY;

  let insertCalled = false;
  let failureMode: 'http500' | 'network' | 'invalid_json' = 'http500';

  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();

    // Permitir validación de sesión del gerente
    if (urlStr.includes('/rest/v1/usuarios_sistema?id=eq.')) {
      return new Response(JSON.stringify([USERS_DB['u-ger']]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Detectar si alguna vez intenta insertar tras un fallo de duplicidad
    if (method === 'POST') {
      insertCalled = true;
      return new Response(JSON.stringify([]), { status: 201 });
    }

    // Simular fallo en consulta de duplicidad de votantes
    if (urlStr.includes('documento=in.')) {
      if (failureMode === 'network') {
        throw new Error('ECONNRESET');
      }
      if (failureMode === 'invalid_json') {
        return new Response('<html>bad gateway</html>', { status: 200 });
      }
      if (urlStr.includes('/rest/v1/votantes')) {
        return new Response(JSON.stringify({ message: 'DB error' }), { status: 500 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    return new Response(JSON.stringify([]), { status: 200 });
  }) as typeof fetch;

  try {
    const gerenteCookie = makeCookieHeader(USERS_DB['u-ger']);

    // Caso A: HTTP 500 en consulta de votantes -> GET ?doc= devuelve 503 y POST no inserta
    failureMode = 'http500';
    const docCheck500 = await getVoters(
      new Request('http://localhost/api/voters?doc=123456', { headers: { cookie: gerenteCookie } })
    );
    assert.equal(docCheck500.status, 503);

    const post500 = await postVoters(
      new Request('http://localhost/api/voters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: gerenteCookie },
        body: JSON.stringify({
          documento: '99000001',
          nombre_completo: 'No Debe Crearse',
          telefono: '3009999999',
          estudio_realizado: 'bachiller',
          zona: 'urbano',
          junta_directiva_id: 1,
          barrio_id: 85,
        }),
      })
    );
    assert.equal(post500.status, 503);
    assert.equal(insertCalled, false);

    // Caso B: Error de red -> 503 y POST /api/users no inserta
    failureMode = 'network';
    const postUserNetErr = await postUsers(
      new Request('http://localhost/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: gerenteCookie },
        body: JSON.stringify({
          documento: '99000002',
          nombre_completo: 'Usuario Red Rota',
          telefono: '3009999998',
          rol: 'coordinador',
        }),
      })
    );
    assert.equal(postUserNetErr.status, 503);
    assert.equal(insertCalled, false);

    // Caso C: Respuesta JSON inválida -> 502 y no devuelve { exists: false }
    failureMode = 'invalid_json';
    const docCheckBadJson = await getUsers(
      new Request('http://localhost/api/users?doc=123456', { headers: { cookie: gerenteCookie } })
    );
    assert.equal(docCheckBadJson.status, 502);
  } finally {
    global.fetch = originalFetch;
    if (prevAuth !== undefined) process.env.AUTH_SESSION_SECRET = prevAuth;
    else delete process.env.AUTH_SESSION_SECRET;
    if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (prevService !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevService;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});
