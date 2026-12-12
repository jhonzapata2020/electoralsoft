export interface ExistingDocumentMatch {
  source: 'votante' | 'usuario';
  id: string;
  documento: string;
  nombre_completo: string;
  rol?: string;
}

export class DocumentUniquenessError extends Error {
  readonly status: number;

  constructor(message: string, status = 503) {
    super(message);
    this.name = 'DocumentUniquenessError';
    this.status = status;
  }
}

/**
 * Busca uno o varios números de documento en `votantes` y `usuarios_sistema`
 * para garantizar unicidad global de cédula en toda la plataforma.
 *
 * FAIL-CLOSED: ante cualquier error HTTP, de red o respuesta JSON inválida
 * en cualquiera de las dos consultas, lanza DocumentUniquenessError para detener
 * la operación y nunca permitir crear registros duplicados como fallback.
 */
export async function findExistingDocuments(
  supabaseUrl: string,
  secretKey: string,
  docs: string[]
): Promise<ExistingDocumentMatch[]> {
  const cleanDocs = Array.from(
    new Set(docs.map((d) => String(d || '').trim()).filter(Boolean))
  );
  if (cleanDocs.length === 0) return [];

  const inList = cleanDocs.map((d) => `"${d.replace(/"/g, '')}"`).join(',');
  const headers = {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json',
  };

  let votersRes: Response;
  let usersRes: Response;

  try {
    [votersRes, usersRes] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/votantes?documento=in.(${encodeURIComponent(inList)})&select=id,documento,nombre_completo`,
        { method: 'GET', headers, cache: 'no-store' }
      ),
      fetch(
        `${supabaseUrl}/rest/v1/usuarios_sistema?documento=in.(${encodeURIComponent(inList)})&select=id,documento,nombre_completo,rol`,
        { method: 'GET', headers, cache: 'no-store' }
      ),
    ]);
  } catch {
    throw new DocumentUniquenessError(
      'No se pudo verificar la unicidad de la cédula por un error de conexión con la base de datos. Intenta nuevamente.',
      503
    );
  }

  if (!votersRes.ok || !usersRes.ok) {
    throw new DocumentUniquenessError(
      'No se pudo verificar la unicidad de la cédula en la base de datos. Operación detenida por seguridad.',
      503
    );
  }

  let voters: unknown;
  let users: unknown;

  try {
    [voters, users] = await Promise.all([votersRes.json(), usersRes.json()]);
  } catch {
    throw new DocumentUniquenessError(
      'Respuesta inválida de la base de datos al verificar unicidad de cédula. Operación detenida por seguridad.',
      502
    );
  }

  if (!Array.isArray(voters) || !Array.isArray(users)) {
    throw new DocumentUniquenessError(
      'Formato inesperado al verificar unicidad de cédula. Operación detenida por seguridad.',
      502
    );
  }

  const matches: ExistingDocumentMatch[] = [];

  for (const v of voters) {
    if (!v || typeof v !== 'object') continue;
    const row = v as Record<string, unknown>;
    matches.push({
      source: 'votante',
      id: String(row.id ?? ''),
      documento: String(row.documento ?? ''),
      nombre_completo: String(row.nombre_completo ?? ''),
    });
  }

  for (const u of users) {
    if (!u || typeof u !== 'object') continue;
    const row = u as Record<string, unknown>;
    matches.push({
      source: 'usuario',
      id: String(row.id ?? ''),
      documento: String(row.documento ?? ''),
      nombre_completo: String(row.nombre_completo ?? ''),
      rol: typeof row.rol === 'string' ? row.rol : undefined,
    });
  }

  return matches;
}
