import { z } from 'zod';
import { authorize, clientIp } from '@/lib/auth/guard';
import { ROLES_WRITE } from '@/lib/auth/rbac';
import { handleApiError, ok, readJson } from '@/lib/http';
import { marcaVistes } from '@/lib/services/enquesta-neteja';

const Schema = z.object({ ids: z.array(z.string().min(1).max(40)).min(1).max(100) });

// POST /api/neteja/enquestes/vistes — respostes de neteja llegides (el pop-up ja no les mostra).
export async function POST(req: Request) {
  try {
    const auth = await authorize(ROLES_WRITE);
    if (auth instanceof Response) return auth;
    const { ids } = Schema.parse(await readJson(req));
    return ok({ ok: true, count: await marcaVistes(ids, auth, clientIp(req)) });
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
