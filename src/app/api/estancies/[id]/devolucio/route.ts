import { authorize, clientIp } from '@/lib/auth/guard';
import { ROLES_WRITE } from '@/lib/auth/rbac';
import { badRequest, created, handleApiError } from '@/lib/http';
import { DevolucioError, registraDevolucio } from '@/lib/services/devolucio';

type Ctx = { params: Promise<{ id: string }> };

// POST /api/estancies/:id/devolucio — torna diners a l'hoste sense que hagi
// marxat (p. ex. entra més tard): cobrament negatiu → «Factura rectificativa».
// body: { import, metode, motiu? }
export async function POST(req: Request, ctx: Ctx) {
  try {
    const auth = await authorize(ROLES_WRITE);
    if (auth instanceof Response) return auth;
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    return created(await registraDevolucio(id, body, { id: auth.id }, clientIp(req)));
  } catch (err) {
    if (err instanceof DevolucioError) return badRequest(err.message);
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
