import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { formatTitleCase } from '@/lib/formatters';
import { findExistingDocuments } from '@/lib/doc-uniqueness';
import { sanitizeUser, getServerSession } from '@/lib/auth-session';
import { parseVoterMetadata, serializeVoterMetadata } from '@/lib/voter-metadata';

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

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ikklyhdpdyyewlcwkwjs.supabase.co';
const SECRET_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// GET: Obtener usuarios del sistema (todos o filtrados por junta)
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const juntaId = searchParams.get('junta_id');
    const doc = searchParams.get('doc');

    if (doc) {
      const matches = await findExistingDocuments(SUPABASE_URL, SECRET_KEY, [doc]);
      return NextResponse.json(matches.length > 0 ? matches[0] : null);
    }

    let endpoint = `${SUPABASE_URL}/rest/v1/usuarios_sistema?select=*&order=created_at.desc`;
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
    const mapped = (data || []).map((u: any) => mapUserPublic(u));
    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al obtener usuarios' }, { status: 500 });
  }
}

// POST: Crear nuevo usuario del sistema (Admin, Secretaria, Líder)
export async function POST(req: Request) {
  try {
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

    if (!docClean || !nombreClean || !telClean) {
      return NextResponse.json(
        { error: 'Documento, nombre y teléfono son obligatorios.' },
        { status: 400 }
      );
    }

    // BLINDAJE INSTITUCIONAL: Nadie puede auto-asignarse o crear Gerente General salvo la campaña de Janier
    if (rol === 'gerente_general' && docClean !== '1001' && docClean !== '1078577718') {
      return NextResponse.json(
        { error: 'Acceso Denegado: El rol de Gerente General está reservado exclusivamente para Janier Lloreda Valencia.' },
        { status: 403 }
      );
    }

    // UNICIDAD GLOBAL DE CÉDULA: No permitir registrar la misma cédula en ningún rol ni si ya está en votantes
    const existingMatches = await findExistingDocuments(SUPABASE_URL, SECRET_KEY, [docClean]);
    if (existingMatches.length > 0) {
      const conflict = existingMatches[0];
      const msg =
        conflict.source === 'usuario'
          ? `La cédula ${docClean} ya está registrada con el rol ${conflict.rol ? conflict.rol.replace(/_/g, ' ') : 'de usuario'} (${formatTitleCase(conflict.nombre_completo)}). Solo se permite una vez por cédula en cualquier rol.`
          : `La cédula ${docClean} ya está registrada en el censo de votantes (${formatTitleCase(conflict.nombre_completo)}). No se permite duplicidad de cédula.`;
      return NextResponse.json({ error: msg }, { status: 409 });
    }

    // Extraer contraseña enviada (`password` explícito o `pwd:...` legado) y encriptarla con bcrypt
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
      rol: rol || 'lider_equipo_operativo',
      zona: zona || 'urbano',
      junta_directiva_id: junta_directiva_id ? Number(junta_directiva_id) : null,
      barrio_id: barrio_id ? Number(barrio_id) : null,
      lider_inmediato_id: lider_inmediato_id || null,
      meta_minima: meta_minima || (rol === 'secretaria' ? 500 : 1000),
      is_active: is_active !== undefined ? is_active : true,
    };

    const endpoint = `${SUPABASE_URL}/rest/v1/usuarios_sistema`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'apikey': SECRET_KEY,
        'Authorization': `Bearer ${SECRET_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation',
      },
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
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    const data = await res.json();
    const createdUser = Array.isArray(data) ? data[0] : data;
    return NextResponse.json(mapUserPublic(createdUser), { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al crear usuario' }, { status: 500 });
  }
}

// PATCH: Actualizar usuario (estado is_active, telefono, nombre_completo, documento, rol, junta, password)
export async function PATCH(req: Request) {
  try {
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
      requester_rol,
    } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID de usuario es requerido.' }, { status: 400 });
    }

    const session = getServerSession();
    const effectiveRol = session?.rol || requester_rol;

    // Verificar usuario destino para proteger al Gerente General (Superadmin)
    const targetRes = await fetch(
      `${SUPABASE_URL}/rest/v1/usuarios_sistema?id=eq.${encodeURIComponent(id)}&select=id,rol,documento&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: SECRET_KEY,
          Authorization: `Bearer ${SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      }
    );

    if (targetRes.ok) {
      const targetList = await targetRes.json();
      const targetUser = Array.isArray(targetList) && targetList.length > 0 ? targetList[0] : null;
      if (targetUser && targetUser.rol === 'gerente_general') {
        if (is_active === false) {
          return NextResponse.json(
            { error: 'Acceso Denegado: Ningún usuario puede dar de baja al Gerente General.' },
            { status: 403 }
          );
        }
        if (effectiveRol !== 'gerente_general') {
          return NextResponse.json(
            { error: 'Acceso Denegado: La Secretaria General y otros roles no pueden modificar al Gerente General.' },
            { status: 403 }
          );
        }
      }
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

    // Cambio de documento / rol / junta / contraseña reservado al Gerente General
    if (documento !== undefined || rol !== undefined || junta_directiva_id !== undefined || password) {
      if (effectiveRol !== 'gerente_general') {
        return NextResponse.json(
          { error: 'Permiso denegado: Solo el Gerente General puede editar cédula, rol o credenciales.' },
          { status: 403 }
        );
      }

      if (documento !== undefined) {
        const docClean = String(documento).trim();
        if (!docClean) {
          return NextResponse.json({ error: 'El número de documento no puede estar vacío.' }, { status: 400 });
        }
        const conflicts = await findExistingDocuments(SUPABASE_URL, SECRET_KEY, [docClean]);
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
    }

    const endpoint = `${SUPABASE_URL}/rest/v1/usuarios_sistema?id=eq.${encodeURIComponent(id)}`;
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
      if (errText.includes('23505') || errText.includes('duplicate') || errText.includes('unique')) {
        return NextResponse.json(
          { error: 'Esta cédula ya está registrada en otro usuario.' },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    const data = await res.json();
    const updatedUser = Array.isArray(data) ? data[0] : data;
    return NextResponse.json(mapUserPublic(updatedUser));
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al actualizar usuario' }, { status: 500 });
  }
}
