import { NextResponse } from 'next/server';
import { formatTitleCase } from '@/lib/formatters';
import { findExistingDocuments } from '@/lib/doc-uniqueness';
import { parseVoterMetadata, serializeVoterMetadata } from '@/lib/voter-metadata';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ikklyhdpdyyewlcwkwjs.supabase.co';
const SECRET_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// GET: Consultar votantes o validar existencia de cédula
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const doc = searchParams.get('doc');
    const juntaId = searchParams.get('junta_id');

    if (doc) {
      const matches = await findExistingDocuments(SUPABASE_URL, SECRET_KEY, [doc]);
      return NextResponse.json(matches.length > 0 ? matches[0] : null);
    }

    let endpoint = `${SUPABASE_URL}/rest/v1/votantes?select=*&order=created_at.desc`;
    if (juntaId) {
      endpoint += `&junta_directiva_id=eq.${encodeURIComponent(juntaId)}`;
    }

    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'apikey': SECRET_KEY,
        'Authorization': `Bearer ${SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    const data = await res.json();
    const mapped = (data || []).map((v: any) => {
      const meta = parseVoterMetadata(v.correo);
      return {
        ...v,
        nombre_completo: formatTitleCase(v.nombre_completo),
        profesion: meta.profesion,
        fecha_nacimiento: meta.fecha_nacimiento,
        correo: meta.correo,
      };
    });
    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al obtener votantes' }, { status: 500 });
  }
}

// POST: Registrar nuevo votante o sincronizar lote offline
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawItems = Array.isArray(body) ? body : [body];

    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'No se enviaron datos para registrar.' }, { status: 400 });
    }

    // Formatear nombres, profesión y fecha_nacimiento (cumpleaños)
    const seenDocs = new Set<string>();
    const items = rawItems.map((item: any) => {
      const { profesion, fecha_nacimiento, nombre_completo, documento, ...rest } = item;
      const docClean = String(documento || '').trim();
      const formattedName = formatTitleCase(nombre_completo);
      const correoFinal = serializeVoterMetadata({
        profesion,
        fecha_nacimiento,
        correo: rest.correo,
      });
      return {
        ...rest,
        documento: docClean,
        nombre_completo: formattedName,
        correo: correoFinal,
      };
    });

    for (const item of items) {
      if (!item.documento) {
        return NextResponse.json({ error: 'El número de cédula es obligatorio.' }, { status: 400 });
      }
      if (seenDocs.has(item.documento)) {
        return NextResponse.json(
          { error: `La cédula ${item.documento} está repetida en el envío.` },
          { status: 409 }
        );
      }
      seenDocs.add(item.documento);
    }

    // Verificar unicidad global en votantes y usuarios_sistema
    const existingMatches = await findExistingDocuments(
      SUPABASE_URL,
      SECRET_KEY,
      items.map((i) => i.documento)
    );
    if (existingMatches.length > 0) {
      const conflict = existingMatches[0];
      const msg =
        conflict.source === 'usuario'
          ? `La cédula ${conflict.documento} ya está registrada en el sistema (${conflict.rol ? conflict.rol.replace(/_/g, ' ') : 'usuario'}: ${formatTitleCase(conflict.nombre_completo)}). No se permite duplicidad de cédula.`
          : `La cédula ${conflict.documento} ya está registrada en el censo electoral (${formatTitleCase(conflict.nombre_completo)}).`;
      return NextResponse.json({ error: msg }, { status: 409 });
    }

    const endpoint = `${SUPABASE_URL}/rest/v1/votantes`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'apikey': SECRET_KEY,
        'Authorization': `Bearer ${SECRET_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation',
      },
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
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    const data = await res.json();
    const rawCreated = Array.isArray(body) ? data : (data[0] || body);
    if (Array.isArray(rawCreated)) {
      return NextResponse.json(rawCreated);
    }
    const createdMeta = parseVoterMetadata(rawCreated?.correo);
    return NextResponse.json({
      ...rawCreated,
      nombre_completo: formatTitleCase(rawCreated.nombre_completo),
      profesion: createdMeta.profesion,
      fecha_nacimiento: createdMeta.fecha_nacimiento,
      correo: createdMeta.correo,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al guardar votante' }, { status: 500 });
  }
}

// PATCH: Actualizar datos de un votante existente (ej. corregir teléfono, nombre, profesión, territorio)
export async function PATCH(req: Request) {
  try {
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

    const formattedName = nombre_completo ? formatTitleCase(nombre_completo) : undefined;
    const correoFinal = serializeVoterMetadata({
      profesion,
      fecha_nacimiento,
      correo,
    });

    const updatePayload: any = {};
    if (formattedName !== undefined) updatePayload.nombre_completo = formattedName;
    if (telefono !== undefined) updatePayload.telefono = telefono.trim();
    if (estudio_realizado !== undefined) updatePayload.estudio_realizado = estudio_realizado;
    if (profesion !== undefined || fecha_nacimiento !== undefined || correo !== undefined) {
      updatePayload.correo = correoFinal;
    }
    if (barrio_id !== undefined) updatePayload.barrio_id = barrio_id || null;
    if (vereda_id !== undefined) updatePayload.vereda_id = vereda_id || null;
    if (junta_directiva_id !== undefined) updatePayload.junta_directiva_id = junta_directiva_id || null;
    if (zona !== undefined) updatePayload.zona = zona;

    const filterParam = id ? `id=eq.${encodeURIComponent(id)}` : `documento=eq.${encodeURIComponent(documento)}`;
    const endpoint = `${SUPABASE_URL}/rest/v1/votantes?${filterParam}`;

    const res = await fetch(endpoint, {
      method: 'PATCH',
      headers: {
        'apikey': SECRET_KEY,
        'Authorization': `Bearer ${SECRET_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation',
      },
      body: JSON.stringify(updatePayload),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    const data = await res.json();
    const rawUpdated = data && data.length > 0 ? data[0] : null;

    if (!rawUpdated) {
      return NextResponse.json({ error: 'No se encontró el registro para actualizar.' }, { status: 404 });
    }

    const updatedMeta = parseVoterMetadata(rawUpdated.correo);
    const updatedVoter = {
      ...rawUpdated,
      nombre_completo: formatTitleCase(rawUpdated.nombre_completo),
      profesion: updatedMeta.profesion,
      fecha_nacimiento: updatedMeta.fecha_nacimiento,
      correo: updatedMeta.correo,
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

// DELETE: Eliminar un votante (Exclusivo para Gerente General en casos excepcionales)
export async function DELETE(req: Request) {
  try {
    const body = await req.json();
    const { id, documento, requester_rol } = body;

    if (requester_rol !== 'gerente_general') {
      return NextResponse.json(
        { error: 'Permiso denegado: Solo el Gerente General puede eliminar registros.' },
        { status: 403 }
      );
    }

    if (!id && !documento) {
      return NextResponse.json({ error: 'Se requiere ID o Documento para eliminar.' }, { status: 400 });
    }

    const filterParam = id ? `id=eq.${encodeURIComponent(id)}` : `documento=eq.${encodeURIComponent(documento)}`;
    const endpoint = `${SUPABASE_URL}/rest/v1/votantes?${filterParam}`;

    const res = await fetch(endpoint, {
      method: 'DELETE',
      headers: {
        'apikey': SECRET_KEY,
        'Authorization': `Bearer ${SECRET_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation',
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    return NextResponse.json({ success: true, message: 'Registro eliminado correctamente.' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al eliminar votante' }, { status: 500 });
  }
}
