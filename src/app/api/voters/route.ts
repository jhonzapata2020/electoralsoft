import { NextResponse } from 'next/server';
import { formatTitleCase } from '../../../lib/formatters';
import { findExistingDocuments, DocumentUniquenessError } from '../../../lib/doc-uniqueness';
import { parseVoterMetadata, serializeVoterMetadata } from '../../../lib/voter-metadata';
import {
  requireAuthenticatedUser,
  getServiceHeaders,
  fetchAllSupabaseRows,
  canViewAllVoters,
  canEditVoter,
  canDeleteVoter,
  isWarRoomRole,
  validateVoterTerritory,
} from '../../../lib/server-auth';

function mapVoterPublic(v: any) {
  const meta = parseVoterMetadata(v.correo);
  return {
    ...v,
    nombre_completo: formatTitleCase(v.nombre_completo),
    profesion: meta.profesion,
    fecha_nacimiento: meta.fecha_nacimiento,
    correo: meta.correo,
  };
}

// GET: Consultar votantes (con autorización por rol/territorio y paginación real > 1.000)
export async function GET(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user, config } = auth;
    const { searchParams } = new URL(req.url);
    const doc = searchParams.get('doc');
    const juntaId = searchParams.get('junta_id');
    const zonaParam = searchParams.get('zona');
    const estudioParam = searchParams.get('estudio');
    const profesionParam = searchParams.get('profesion');
    const registradoPorParam = searchParams.get('registrado_por');
    const searchParam = searchParams.get('search')?.trim();
    const paginated = searchParams.get('paginated') === 'true';

    // Validación puntual de unicidad de cédula: nunca exponer cédula, nombre ni rol de terceros
    if (doc) {
      const docClean = doc.trim();
      if (!docClean) {
        return NextResponse.json({ exists: false });
      }
      const matches = await findExistingDocuments(config.url, config.serviceKey, [docClean]);
      return NextResponse.json({
        exists: matches.length > 0,
      });
    }

    // Construir filtro obligatorio por rol y territorio en servidor
    let endpoint = `${config.url}/rest/v1/votantes?select=*&order=created_at.desc`;
    if (canViewAllVoters(user.rol)) {
      if (juntaId && juntaId !== 'todas') {
        endpoint += `&junta_directiva_id=eq.${encodeURIComponent(juntaId)}`;
      }
      if (registradoPorParam && registradoPorParam !== 'todos') {
        endpoint += `&registrado_por=eq.${encodeURIComponent(registradoPorParam)}`;
      }
    } else if (user.rol === 'secretaria') {
      if (!user.junta_directiva_id) {
        return NextResponse.json(paginated ? { items: [], total: 0, page: 1, limit: 25 } : []);
      }
      endpoint += `&junta_directiva_id=eq.${encodeURIComponent(String(user.junta_directiva_id))}`;
    } else {
      // Líderes solo pueden ver sus propios registros
      endpoint += `&registrado_por=eq.${encodeURIComponent(user.id)}`;
    }

    // Filtros opcionales seguros en servidor (para paginación real del censo)
    if (zonaParam && (zonaParam === 'urbano' || zonaParam === 'rural')) {
      endpoint += `&zona=eq.${encodeURIComponent(zonaParam)}`;
    }
    if (estudioParam && estudioParam !== 'todos') {
      endpoint += `&estudio_realizado=eq.${encodeURIComponent(estudioParam)}`;
    }
    if (profesionParam && profesionParam.trim()) {
      const cleanProf = profesionParam.trim().replace(/[*(),]/g, '');
      if (cleanProf) {
        endpoint += `&correo=ilike.*${encodeURIComponent(cleanProf)}*`;
      }
    }
    if (searchParam) {
      const safeTerm = searchParam.replace(/[*(),]/g, '');
      if (safeTerm) {
        const enc = encodeURIComponent(`*${safeTerm}*`);
        endpoint += `&or=(nombre_completo.ilike.${enc},documento.ilike.${enc},telefono.ilike.${enc},correo.ilike.${enc})`;
      }
    }

    if (paginated) {
      const page = Math.max(1, Number(searchParams.get('page')) || 1);
      const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit')) || 25));
      const start = (page - 1) * limit;
      const end = start + limit - 1;

      const res = await fetch(endpoint, {
        method: 'GET',
        headers: getServiceHeaders(config.serviceKey, {
          Range: `${start}-${end}`,
          'Range-Unit': 'items',
          Prefer: 'count=exact',
        }),
        cache: 'no-store',
      });

      if (res.status === 416) {
        return NextResponse.json({ items: [], total: 0, page, limit });
      }
      if (!res.ok) {
        return NextResponse.json({ error: 'Error consultando votantes.' }, { status: res.status });
      }

      const contentRange = res.headers.get('content-range') || '';
      const totalMatch = contentRange.match(/\/(\d+)$/);
      const data = await res.json();
      const total = totalMatch ? Number(totalMatch[1]) : Array.isArray(data) ? data.length : 0;

      return NextResponse.json({
        items: (data || []).map(mapVoterPublic),
        total,
        page,
        limit,
      });
    }

    // Listado completo dentro del ámbito autorizado del usuario, paginando en bloques de 1.000
    const allRows = await fetchAllSupabaseRows<any>(endpoint, config.serviceKey, 1000);
    return NextResponse.json(allRows.map(mapVoterPublic));
  } catch (err: any) {
    if (err instanceof DocumentUniquenessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: err.message || 'Error al obtener votantes' }, { status: 500 });
  }
}

// POST: Registrar nuevo votante o sincronizar lote offline (con sesión y validación territorial obligatoria)
export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user, config } = auth;
    const body = await req.json();
    const rawItems = Array.isArray(body) ? body : [body];

    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'No se enviaron datos para registrar.' }, { status: 400 });
    }

    const seenDocs = new Set<string>();
    const items = rawItems.map((item: any) => {
      const {
        profesion,
        fecha_nacimiento,
        nombre_completo,
        documento,
        registrado_por,
        _owner_user_id,
        _owner_documento,
        ...rest
      } = item;
      const docClean = String(documento || '').trim();
      const formattedName = formatTitleCase(nombre_completo);
      const correoFinal = serializeVoterMetadata({
        profesion,
        fecha_nacimiento,
        correo: rest.correo,
      });
      // Forzar registrado_por al usuario autenticado salvo Gerente General
      const ownerId =
        user.rol === 'gerente_general' && typeof registrado_por === 'string' && registrado_por.trim()
          ? registrado_por.trim()
          : user.id;

      return {
        ...rest,
        documento: docClean,
        nombre_completo: formattedName,
        correo: correoFinal,
        registrado_por: ownerId,
      };
    });

    for (const item of items) {
      if (!item.documento) {
        return NextResponse.json({ error: 'El número de cédula es obligatorio.' }, { status: 400 });
      }
      const territoryCheck = validateVoterTerritory(user, {
        zona: item.zona,
        junta_directiva_id: item.junta_directiva_id,
        barrio_id: item.barrio_id,
        vereda_id: item.vereda_id,
      });
      if (!territoryCheck.allowed) {
        return NextResponse.json({ error: territoryCheck.reason }, { status: 403 });
      }
      if (seenDocs.has(item.documento)) {
        return NextResponse.json(
          { error: 'Hay una cédula repetida en el envío.' },
          { status: 409 }
        );
      }
      seenDocs.add(item.documento);
    }

    const existingMatches = await findExistingDocuments(
      config.url,
      config.serviceKey,
      items.map((i) => i.documento)
    );
    if (existingMatches.length > 0) {
      const conflict = existingMatches[0];
      const msg = isWarRoomRole(user.rol)
        ? conflict.source === 'usuario'
          ? 'La cédula ya está registrada como usuario del sistema. No se permite duplicidad de cédula.'
          : 'La cédula ya está registrada en el censo electoral.'
        : 'Esta cédula ya se encuentra registrada en el sistema.';
      return NextResponse.json({ error: msg }, { status: 409 });
    }

    const endpoint = `${config.url}/rest/v1/votantes`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: getServiceHeaders(config.serviceKey, { Prefer: 'return=representation' }),
      body: JSON.stringify(items),
    });

    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes('23505') || errText.includes('duplicate')) {
        return NextResponse.json(
          { error: 'Esta cédula ya está registrada en el censo electoral.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: 'Error al guardar el registro.' }, { status: res.status });
    }

    const data = await res.json();
    const rawCreated = Array.isArray(body) ? data : data[0] || body;
    if (Array.isArray(rawCreated)) {
      return NextResponse.json(rawCreated.map(mapVoterPublic));
    }
    return NextResponse.json(mapVoterPublic(rawCreated));
  } catch (err: any) {
    if (err instanceof DocumentUniquenessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: err.message || 'Error al guardar votante' }, { status: 500 });
  }
}

// PATCH: Actualizar datos de un votante existente (autorizado en servidor por rol, autoría y territorio)
export async function PATCH(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user, config } = auth;
    const body = await req.json();
    const {
      id,
      documento,
      nombre_completo,
      telefono,
      estudio_realizado,
      profesion,
      fecha_nacimiento,
      correo,
      barrio_id,
      vereda_id,
      junta_directiva_id,
      zona,
      barrio_nombre,
      vereda_nombre,
    } = body;

    if (!id && !documento) {
      return NextResponse.json({ error: 'Se requiere ID o Documento para actualizar.' }, { status: 400 });
    }

    const filterParam = id ? `id=eq.${encodeURIComponent(id)}` : `documento=eq.${encodeURIComponent(documento)}`;

    // Verificar existencia y permisos del actor sobre este votante
    const existingRes = await fetch(
      `${config.url}/rest/v1/votantes?${filterParam}&select=id,documento,registrado_por,zona,junta_directiva_id,barrio_id,vereda_id&limit=1`,
      { method: 'GET', headers: getServiceHeaders(config.serviceKey), cache: 'no-store' }
    );
    if (!existingRes.ok) {
      return NextResponse.json({ error: 'Error verificando registro.' }, { status: 500 });
    }
    const existingRows = await existingRes.json();
    const existingVoter = Array.isArray(existingRows) && existingRows.length > 0 ? existingRows[0] : null;
    if (!existingVoter) {
      return NextResponse.json({ error: 'No se encontró el registro para actualizar.' }, { status: 404 });
    }

    if (!canEditVoter(user, existingVoter)) {
      return NextResponse.json(
        { error: 'Permiso denegado: No tienes autorización para editar este votante.' },
        { status: 403 }
      );
    }

    // Validar siempre que el territorio resultante permanezca dentro del territorio permitido del actor
    const mergedTerritory = {
      zona: zona !== undefined ? zona : existingVoter.zona,
      junta_directiva_id:
        junta_directiva_id !== undefined ? junta_directiva_id : existingVoter.junta_directiva_id,
      barrio_id: barrio_id !== undefined ? barrio_id : existingVoter.barrio_id,
      vereda_id: vereda_id !== undefined ? vereda_id : existingVoter.vereda_id,
    };
    const territoryCheck = validateVoterTerritory(user, mergedTerritory);
    if (!territoryCheck.allowed) {
      return NextResponse.json({ error: territoryCheck.reason }, { status: 403 });
    }

    const formattedName = nombre_completo ? formatTitleCase(nombre_completo) : undefined;
    const correoFinal = serializeVoterMetadata({
      profesion,
      fecha_nacimiento,
      correo,
    });

    const updatePayload: any = {};
    if (formattedName !== undefined) updatePayload.nombre_completo = formattedName;
    if (telefono !== undefined) updatePayload.telefono = String(telefono).trim();
    if (estudio_realizado !== undefined) updatePayload.estudio_realizado = estudio_realizado;
    if (profesion !== undefined || fecha_nacimiento !== undefined || correo !== undefined) {
      updatePayload.correo = correoFinal;
    }
    if (barrio_id !== undefined) updatePayload.barrio_id = barrio_id || null;
    if (vereda_id !== undefined) updatePayload.vereda_id = vereda_id || null;
    if (junta_directiva_id !== undefined) updatePayload.junta_directiva_id = junta_directiva_id || null;
    if (zona !== undefined) updatePayload.zona = zona;

    const endpoint = `${config.url}/rest/v1/votantes?id=eq.${encodeURIComponent(existingVoter.id)}`;
    const res = await fetch(endpoint, {
      method: 'PATCH',
      headers: getServiceHeaders(config.serviceKey, { Prefer: 'return=representation' }),
      body: JSON.stringify(updatePayload),
    });

    if (!res.ok) {
      return NextResponse.json({ error: 'Error al actualizar el registro.' }, { status: res.status });
    }

    const data = await res.json();
    const rawUpdated = data && data.length > 0 ? data[0] : null;
    if (!rawUpdated) {
      return NextResponse.json({ error: 'No se encontró el registro para actualizar.' }, { status: 404 });
    }

    const updatedVoter = {
      ...mapVoterPublic(rawUpdated),
      barrio_nombre: barrio_nombre || rawUpdated.barrio_nombre,
      vereda_nombre: vereda_nombre || rawUpdated.vereda_nombre,
    };

    return NextResponse.json({
      success: true,
      message: 'Votante actualizado correctamente',
      voter: updatedVoter,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al actualizar votante' }, { status: 500 });
  }
}

// DELETE: Eliminar un votante (Exclusivo para Gerente General verificado en servidor)
export async function DELETE(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user, config } = auth;
    if (!canDeleteVoter(user)) {
      return NextResponse.json(
        { error: 'Permiso denegado: Solo el Gerente General puede eliminar registros.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { id, documento } = body;

    if (!id && !documento) {
      return NextResponse.json({ error: 'Se requiere ID o Documento para eliminar.' }, { status: 400 });
    }

    const filterParam = id ? `id=eq.${encodeURIComponent(id)}` : `documento=eq.${encodeURIComponent(documento)}`;
    const endpoint = `${config.url}/rest/v1/votantes?${filterParam}`;

    const res = await fetch(endpoint, {
      method: 'DELETE',
      headers: getServiceHeaders(config.serviceKey, { Prefer: 'return=representation' }),
    });

    if (!res.ok) {
      return NextResponse.json({ error: 'Error al eliminar registro.' }, { status: res.status });
    }

    return NextResponse.json({ success: true, message: 'Registro eliminado correctamente.' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al eliminar votante' }, { status: 500 });
  }
}
