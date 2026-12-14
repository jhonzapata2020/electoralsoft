import { NextResponse } from 'next/server';
import {
  fetchAllSupabaseRows,
  isWarRoomRole,
  requireAuthenticatedUser,
} from '../../../../lib/server-auth';
import { computeDashboardSummary } from '../../../../lib/dashboard-metrics';
import { UsuarioSistema, Votante } from '../../../../types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    if (!isWarRoomRole(auth.user.rol)) {
      return NextResponse.json(
        { error: 'No autorizado para consultar el resumen ejecutivo de la Sala de Mando.' },
        { status: 403 }
      );
    }

    const { url, serviceKey } = auth.config;

    // Consultamos solo las columnas necesarias para agregados y paginamos en bloques de 1.000
    // para garantizar exactitud por encima de 1.000 y hasta 33.000+ simpatizantes.
    const [voters, users] = await Promise.all([
      fetchAllSupabaseRows<
        Pick<Votante, 'documento' | 'zona' | 'junta_directiva_id' | 'barrio_id' | 'vereda_id'>
      >(
        `${url}/rest/v1/votantes?select=documento,zona,junta_directiva_id,barrio_id,vereda_id&order=created_at.desc`,
        serviceKey
      ),
      fetchAllSupabaseRows<
        Pick<
          UsuarioSistema,
          'documento' | 'rol' | 'zona' | 'junta_directiva_id' | 'barrio_id' | 'is_active'
        >
      >(
        `${url}/rest/v1/usuarios_sistema?select=documento,rol,zona,junta_directiva_id,barrio_id,is_active`,
        serviceKey
      ),
    ]);

    const summary = computeDashboardSummary(voters, users);

    return NextResponse.json(summary, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error calculando resumen del tablero.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
