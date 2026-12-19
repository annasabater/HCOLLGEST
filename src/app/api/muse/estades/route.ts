import { authorizeMuse, museVeuNomPila } from '@/lib/auth/guard-muse';
import { handleApiError, ok } from '@/lib/http';
import { estadesMuse } from '@/lib/services/muse-vistes';

// GET /api/muse/estades — estades en curs per habitació: dates, si allarga, pagat i
// pendent. Sense noms (o només el de pila), sense telèfons ni notes.
export async function GET() {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    return ok(await estadesMuse(await museVeuNomPila()));
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
