import { authorizeMuse, museVeuNomPila } from '@/lib/auth/guard-muse';
import { clientIp } from '@/lib/auth/guard';
import { created, forbidden, handleApiError, ok, readJson } from '@/lib/http';
import { ProhibitMuse, creaRecordatoriMuse, llistaRecordatorisMuse } from '@/lib/services/muse';

// GET /api/muse/recordatoris — pendents i últims fets, sense noms (o només el de pila).
export async function GET() {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    return ok(await llistaRecordatorisMuse(await museVeuNomPila()));
  } catch (err) {
    return handleApiError(err);
  }
}

// POST /api/muse/recordatoris — nou recordatori general (mai d'una estada).
export async function POST(req: Request) {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    return created(await creaRecordatoriMuse(await readJson(req), auth, clientIp(req)));
  } catch (err) {
    if (err instanceof ProhibitMuse) return forbidden(err.message);
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
