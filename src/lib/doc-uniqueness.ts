export interface ExistingDocumentMatch {
  source: 'votante' | 'usuario';
  id: string;
  documento: string;
  nombre_completo: string;
  rol?: string;
}

/**
 * Busca uno o varios números de documento en `votantes` y `usuarios_sistema`
 * para garantizar unicidad global de cédula en toda la plataforma.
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

  const [votersRes, usersRes] = await Promise.all([
    fetch(
      `${supabaseUrl}/rest/v1/votantes?documento=in.(${encodeURIComponent(inList)})&select=id,documento,nombre_completo`,
      { method: 'GET', headers, cache: 'no-store' }
    ),
    fetch(
      `${supabaseUrl}/rest/v1/usuarios_sistema?documento=in.(${encodeURIComponent(inList)})&select=id,documento,nombre_completo,rol`,
      { method: 'GET', headers, cache: 'no-store' }
    ),
  ]);

  const matches: ExistingDocumentMatch[] = [];

  if (votersRes.ok) {
    const voters = await votersRes.json();
    if (Array.isArray(voters)) {
      for (const v of voters) {
        matches.push({
          source: 'votante',
          id: v.id,
          documento: v.documento,
          nombre_completo: v.nombre_completo,
        });
      }
    }
  }

  if (usersRes.ok) {
    const users = await usersRes.json();
    if (Array.isArray(users)) {
      for (const u of users) {
        matches.push({
          source: 'usuario',
          id: u.id,
          documento: u.documento,
          nombre_completo: u.nombre_completo,
          rol: u.rol,
        });
      }
    }
  }

  return matches;
}
