import { authorizeMuse, museVeuNomPila } from '@/lib/auth/guard-muse';
import { badRequest, handleApiError, ok } from '@/lib/http';
import { calendariMuse } from '@/lib/services/muse-vistes';

const RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/muse/calendari?desde=&fins= — entrades, sortides, neteja (sense qui la fa),
// serveis i observacions del dia/setmana. Sense noms (o només el de pila).
export async function GET(req: Request) {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    const p = new URL(req.url).searchParams;
    const desde = p.get('desde') ?? '';
    const fins = p.get('fins') ?? '';
    if (!RE.test(desde) || !RE.test(fins) || desde > fins) return badRequest('Període no vàlid');
    if (Date.parse(fins) - Date.parse(desde) > 62 * 86_400_000) return badRequest('Com a molt dos mesos');
    return ok(await calendariMuse(desde, fins, await museVeuNomPila()));
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
