import { authorizeMuse } from '@/lib/auth/guard-muse';
import { badRequest, handleApiError, ok } from '@/lib/http';
import { parseCriteri } from '@/lib/services/dashboard';
import { balancMuse, mesosMuse } from '@/lib/services/muse-vistes';

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// GET /api/muse/balanc?desde=YYYY-MM-DD&fins=YYYY-MM-DD[&criteri=dies|caixa]
//   → només TOTALS del període (sense cobraments amb nom ni el de cada treballadora).
// GET /api/muse/balanc?any=YYYY[&criteri=] → totals mes a mes de l'any.
export async function GET(req: Request) {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;
    const p = new URL(req.url).searchParams;
    const criteri = parseCriteri(p.get('criteri'));

    const any = p.get('any');
    if (any) {
      const n = Number(any);
      if (!Number.isInteger(n) || n < 2000 || n > 2100) return badRequest('Any no vàlid');
      return ok({ any: n, mesos: await mesosMuse(n, criteri) });
    }

    const md = RE.exec(p.get('desde') ?? '');
    const mf = RE.exec(p.get('fins') ?? '');
    if (!md || !mf) return badRequest('Període no vàlid (YYYY-MM-DD)');
    const start = new Date(Number(md[1]), Number(md[2]) - 1, Number(md[3]));
    const end = new Date(Number(mf[1]), Number(mf[2]) - 1, Number(mf[3]), 23, 59, 59, 999);
    if (end < start) return badRequest('La data final ha de ser posterior a la inicial');
    if (end.getTime() - start.getTime() > 400 * 86_400_000) return badRequest('Com a molt un any');
    return ok(await balancMuse(start, end, criteri));
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
