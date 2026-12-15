import { authorize, clientIp } from '@/lib/auth/guard';
import { ROLES_WRITE } from '@/lib/auth/rbac';
import { badRequest, created, handleApiError, ok, readJson } from '@/lib/http';
import { creaEnquesta, EnquestaError, estatPerEstada, estatPerTasca, panellEnquestes } from '@/lib/services/enquesta-neteja';

// GET /api/neteja/enquestes?tasca=ID | ?estada=ID — l'hoste i les enquestes enviades.
// GET /api/neteja/enquestes?panell=1 — pestanya «Enquestes»: hostes d'ara + totes les enviades.
export async function GET(req: Request) {
  try {
    const auth = await authorize(ROLES_WRITE);
    if (auth instanceof Response) return auth;
    const p = new URL(req.url).searchParams;
    const tasca = p.get('tasca');
    const estada = p.get('estada');
    if (p.get('panell')) return ok(await panellEnquestes());
    if (tasca) return ok(await estatPerTasca(tasca));
    if (estada) return ok(await estatPerEstada(estada));
    return badRequest('Falta la neteja o l’estada');
  } catch (err) {
    if (err instanceof EnquestaError) return badRequest(err.message);
    return handleApiError(err);
  }
}

// POST /api/neteja/enquestes — { tascaNetejaId? | estanciaId? | reutilitzaId? }:
// crea l'enquesta (o en recorda una) i torna l'enllaç i el text per al WhatsApp.
export async function POST(req: Request) {
  try {
    const auth = await authorize(ROLES_WRITE);
    if (auth instanceof Response) return auth;
    return created(await creaEnquesta(await readJson(req), auth, clientIp(req)));
  } catch (err) {
    if (err instanceof EnquestaError) return badRequest(err.message);
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
