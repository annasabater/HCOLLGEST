import { authorizeMuse } from '@/lib/auth/guard-muse';
import { clientIp } from '@/lib/auth/guard';
import { forbidden, handleApiError, ok, readJson } from '@/lib/http';
import { ProhibitMuse, accioRecordatoriMuse, editaRecordatoriMuse } from '@/lib/services/muse';

type Ctx = { params: Promise<{ id: string }> };

// PUT /api/muse/recordatoris/:id — editar (només els que no són d'una estada).
export async function PUT(req: Request, ctx: Ctx) {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    const { id } = await ctx.params;
    return ok(await editaRecordatoriMuse(id, await readJson(req), auth, clientIp(req)));
  } catch (err) {
    if (err instanceof ProhibitMuse) return forbidden(err.message);
    return handleApiError(err);
  }
}

// PATCH /api/muse/recordatoris/:id — { accio: 'FET' } | { accio: 'AJORNA', dies }.
// No hi ha DELETE: Muse no pot esborrar recordatoris.
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    const { id } = await ctx.params;
    return ok(await accioRecordatoriMuse(id, await readJson(req), auth, clientIp(req)));
  } catch (err) {
    if (err instanceof ProhibitMuse) return forbidden(err.message);
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
