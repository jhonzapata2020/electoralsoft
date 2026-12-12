import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { formatTitleCase } from '../../../lib/formatters';
import { findExistingDocuments, DocumentUniquenessError } from '../../../lib/doc-uniqueness';
import { sanitizeUser } from '../../../lib/auth-session';
import { parseVoterMetadata, serializeVoterMetadata } from '../../../lib/voter-metadata';
import {
  requireAuthenticatedUser,
  getServiceHeaders,
  fetchAllSupabaseRows,
  isWarRoomRole,
  canCreateUserWithRole,
  canModifyUser,
} from '../../../lib/server-auth';
import { Rol } from '../../../types';

function mapUserPublic(u: any) {
  const clean = sanitizeUser(u);
  const meta = parseVoterMetadata(clean.correo);
  return {
    ...clean,
    nombre_completo: formatTitleCase(clean.nombre_completo),
    profesion: meta.profesion,
    fecha_nacimiento: meta.fecha_nacimiento,
    estudio_realizado: meta.estudio_realizado,
    correo: meta.correo,
  };
}

// GET: Obtener usuarios del sistema (autorizado por rol y territorio en servidor)
export async function GET(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user, config } = auth;
    const { searchParams } = new URL(req.url);
    const juntaId = searchParams.get('junta_id');
    const doc = searchParams.get('doc');

    // Validación puntual de duplicidad sin exponer cédula, nombre ni rol de terceros
    if (doc) {
      const docClean = doc.trim();
      if (!docClean) return NextResponse.json({ exists: false });
      const matches = await findExistingDocuments(config.url, config.serviceKey, [docClean]);
      return NextResponse.json({ exists: matches.length > 0 });
    }

    let endpoint = `${config.url}/rest/v1/usuarios_sistema?select=*&order=created_at.desc`;
    if (isWarRoomRole(user.rol)) {
      if (juntaId) {
        endpoint += `&junta_directiva_id=eq.${encodeURIComponent(juntaId)}`;
      }
    } else if (user.rol === 'secretaria') {
      if (!user.junta_directiva_id) {
        return NextResponse.json([]);
      }
      endpoint += `&junta_directiva_id=eq.${encodeURIComponent(String(user.junta_directiva_id))}`;
    } else {
      // Líderes de campo solo pueden consultar su propio usuario
      endpoint += `&id=eq.${encodeURIComponent(user.id)}`;
    }

    const rows = await fetchAllSupabaseRows<any>(endpoint, config.serviceKey, 1000);
    return NextResponse.json(rows.map(mapUserPublic));
  } catch (err: any) {
    if (err instanceof DocumentUniquenessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: err.message || 'Error al obtener usuarios' }, { status: 500 });
  }
}

// POST: Crear nuevo usuario del sistema (autorizado en servidor por sesión real)
export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user: actor, config } = auth;
    const body = await req.json();
    const {
      documento,
      nombre_completo,
      telefono,
      correo,
      password,
      profesion,
      fecha_nacimiento,
      estudio_realizado,
      rol,
      zona,
      junta_directiva_id,
      lider_inmediato_id,
      meta_minima,
      is_active,
      barrio_id,
    } = body;

    const docClean = (documento || '').toString().trim();
    const nombreClean = formatTitleCase((nombre_completo || '').toString());
    const telClean = (telefono || '').toString().trim();
    const targetRol: Rol = rol || 'lider_equipo_operativo';
    const targetJuntaId =
      actor.rol === 'secretaria'
        ? actor.junta_directiva_id || null
        : junta_directiva_id
        ? Number(junta_directiva_id)
        : null;

    if (!docClean || !nombreClean || !telClean) {
      return NextResponse.json(
        { error: 'Documento, nombre y teléfono son obligatorios.' },
        { status: 400 }
      );
    }

    const perm = canCreateUserWithRole(actor, targetRol, targetJuntaId);
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.reason }, { status: 403 });
    }

    // UNICIDAD GLOBAL DE CÉDULA (sin exponer datos personales de terceros)
    const existingMatches = await findExistingDocuments(config.url, config.serviceKey, [docClean]);
    if (existingMatches.length > 0) {
      return NextResponse.json(
        { error: 'Esta cédula ya se encuentra registrada en el sistema. No se permite duplicidad.' },
        { status: 409 }
      );
    }

    let rawPassword = docClean;
    let cleanCorreo: string | null = null;
    if (typeof password === 'string' && password.trim()) {
      rawPassword = password.trim();
    } else if (typeof correo === 'string' && correo.startsWith('pwd:')) {
      rawPassword = correo.slice(4).trim() || docClean;
    } else if (typeof correo === 'string' && correo.includes(':::')) {
      const parts = correo.split(':::');
      cleanCorreo = parts[0].trim() || null;
      rawPassword = (parts[1] || '').trim() || docClean;
    } else if (typeof correo === 'string' && correo.includes('@')) {
      cleanCorreo = correo.trim();
    }

    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const serializedMeta = serializeVoterMetadata({
      profesion,
      fecha_nacimiento,
      estudio_realizado,
      correo: cleanCorreo,
    });

    const payload = {
      documento: docClean,
      nombre_completo: nombreClean,
      telefono: telClean,
      correo: serializedMeta,
      password_hash: passwordHash,
      rol: targetRol,
      zona: zona || 'urbano',
      junta_directiva_id: targetJuntaId,
      barrio_id: barrio_id ? Number(barrio_id) : null,
      lider_inmediato_id: lider_inmediato_id || actor.id,
      meta_minima: meta_minima || (targetRol === 'secretaria' ? 500 : 1000),
      is_active: is_active !== undefined ? is_active : true,
    };

    const endpoint = `${config.url}/rest/v1/usuarios_sistema`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: getServiceHeaders(config.serviceKey, { Prefer: 'return=representation' }),
      body: JSON.stringify([payload]),
    });

    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes('23505') || errText.includes('duplicate') || errText.includes('unique')) {
        return NextResponse.json(
          { error: 'Esta cédula ya está registrada como usuario en el sistema.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: 'Error creando usuario.' }, { status: res.status });
    }

    const data = await res.json();
    const createdUser = Array.isArray(data) ? data[0] : data;
    return NextResponse.json(mapUserPublic(createdUser), { status: 201 });
  } catch (err: any) {
    if (err instanceof DocumentUniquenessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: err.message || 'Error al crear usuario' }, { status: 500 });
  }
}

// PATCH: Actualizar usuario (autorizado exclusivamente por sesión real en servidor; nunca requester_rol)
export async function PATCH(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { user: actor, config } = auth;
    const body = await req.json();
    const {
      id,
      is_active,
      telefono,
      nombre_completo,
      documento,
      rol,
      junta_directiva_id,
      password,
      profesion,
      fecha_nacimiento,
      estudio_realizado,
    } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID de usuario es requerido.' }, { status: 400 });
    }

    const targetRes = await fetch(
      `${config.url}/rest/v1/usuarios_sistema?id=eq.${encodeURIComponent(id)}&select=id,rol,documento,junta_directiva_id&limit=1`,
      { method: 'GET', headers: getServiceHeaders(config.serviceKey), cache: 'no-store' }
    );

    if (!targetRes.ok) {
      return NextResponse.json({ error: 'Error consultando usuario destino.' }, { status: 500 });
    }
    const targetList = await targetRes.json();
    const targetUser = Array.isArray(targetList) && targetList.length > 0 ? targetList[0] : null;
    if (!targetUser) {
      return NextResponse.json({ error: 'Usuario no encontrado.' }, { status: 404 });
    }

    const perm = canModifyUser(actor, targetUser, {
      is_active,
      documento,
      rol,
      junta_directiva_id,
      password,
    });
    if (!perm.allowed) {
      return NextResponse.json({ error: perm.reason }, { status: 403 });
    }

    const updatePayload: any = {};
    if (is_active !== undefined) updatePayload.is_active = is_active;
    if (telefono !== undefined) updatePayload.telefono = String(telefono).trim();
    if (nombre_completo !== undefined) updatePayload.nombre_completo = formatTitleCase(String(nombre_completo));
    if (profesion !== undefined || fecha_nacimiento !== undefined || estudio_realizado !== undefined) {
      updatePayload.correo = serializeVoterMetadata({
        profesion,
        fecha_nacimiento,
        estudio_realizado,
      });
    }

    if (documento !== undefined) {
      const docClean = String(documento).trim();
      if (!docClean) {
        return NextResponse.json({ error: 'El número de documento no puede estar vacío.' }, { status: 400 });
      }
      const conflicts = await findExistingDocuments(config.url, config.serviceKey, [docClean]);
      const realConflict = conflicts.find((c) => c.source === 'votante' || c.id !== id);
      if (realConflict) {
        return NextResponse.json(
          {
            error:
              realConflict.source === 'usuario'
                ? `La cédula ${docClean} ya pertenece a otro usuario (${formatTitleCase(realConflict.nombre_completo)}).`
                : `La cédula ${docClean} ya está registrada en el censo de votantes (${formatTitleCase(realConflict.nombre_completo)}).`,
          },
          { status: 409 }
        );
      }
      updatePayload.documento = docClean;
    }

    if (rol !== undefined) {
      updatePayload.rol = rol;
    }

    if (junta_directiva_id !== undefined) {
      updatePayload.junta_directiva_id = junta_directiva_id ? Number(junta_directiva_id) : null;
    }

    if (typeof password === 'string' && password.trim()) {
      updatePayload.password_hash = await bcrypt.hash(password.trim(), 10);
    }

    const endpoint = `${config.url}/rest/v1/usuarios_sistema?id=eq.${encodeURIComponent(id)}`;
    const res = await fetch(endpoint, {
      method: 'PATCH',
      headers: getServiceHeaders(config.serviceKey, { Prefer: 'return=representation' }),
      body: JSON.stringify(updatePayload),
    });

    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes('23505') || errText.includes('duplicate') || errText.includes('unique')) {
        return NextResponse.json(
          { error: 'Esta cédula ya está registrada en otro usuario.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: 'Error al actualizar usuario.' }, { status: res.status });
    }

    const data = await res.json();
    const updatedUser = Array.isArray(data) ? data[0] : data;
    return NextResponse.json(mapUserPublic(updatedUser));
  } catch (err: any) {
    if (err instanceof DocumentUniquenessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: err.message || 'Error al actualizar usuario' }, { status: 500 });
  }
}
