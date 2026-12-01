import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { authorize } from '@/lib/auth/guard';
import { ROLES_ADMIN } from '@/lib/auth/rbac';
import { ok, handleApiError } from '@/lib/http';
import { etiquetaEstada, dataDeCerca } from '@/lib/pressupost-estada';
import { formatDate } from '@/lib/utils';

const DIA = 24 * 60 * 60 * 1000;
const isoValida = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

// GET /api/pressupostos/estades?q=&entrada=&sortida= — estades per enllaçar-hi un
// pressupost. Inclou reserves, esborranys i estades SENSE número.
//  - q = nom/cognoms de qualsevol viatger o número de contracte (cada paraula ha de sortir);
//  - q = una data («15/12», «15/12/2026») → les estades que inclouen aquell dia;
//  - sense q, amb entrada/sortida (les del pressupost) → les que s'hi encavalquen (propostes).
export async function GET(req: Request) {
  try {
    const auth = await authorize(ROLES_ADMIN);
    if (auth instanceof Response) return auth;
    const sp = new URL(req.url).searchParams;
    const q = sp.get('q')?.trim() ?? '';
    const ci = (w: string) => ({ contains: w, mode: 'insensitive' as const });

    let where: Prisma.EstanciaWhereInput;
    const dia = dataDeCerca(q, new Date());
    const entrada = isoValida(sp.get('entrada'));
    const sortida = isoValida(sp.get('sortida'));
    if (dia) {
      const d = new Date(dia);
      where = { dataEntrada: { lt: new Date(d.getTime() + DIA) }, OR: [{ dataSortida: { gte: d } }, { dataSortida: null }] };
    } else if (q) {
      const paraules = q.split(/\s+/).filter((w) => w.length >= 2).slice(0, 5);
      if (paraules.length === 0) return ok({ hits: [] });
      where = {
        AND: paraules.map((w) => ({
          OR: [
            { numContracte: ci(w) },
            { viatgers: { some: { huesped: { OR: [{ nom: ci(w) }, { cognom1: ci(w) }, { cognom2: ci(w) }] } } } },
          ],
        })),
      };
    } else if (entrada && sortida && sortida > entrada) {
      where = { dataEntrada: { lt: new Date(sortida) }, dataSortida: { gt: new Date(entrada) } };
    } else {
      return ok({ hits: [] });
    }

    const estades = await prisma.estancia.findMany({
      where: { deletedAt: null, ...where },
      orderBy: [{ dataEntrada: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 15,
      select: {
        id: true,
        numContracte: true,
        anyContracte: true,
        esBorrany: true,
        estat: true,
        dataEntrada: true,
        dataSortida: true,
        viatgers: { where: { esTitular: true }, take: 1, select: { huesped: { select: { nom: true, cognom1: true } } } },
      },
    });

    return ok({
      hits: estades.map((e) => ({
        id: e.id,
        label: etiquetaEstada(e, e.viatgers[0]?.huesped ?? null),
        sub: e.dataEntrada ? `${formatDate(e.dataEntrada)}${e.dataSortida ? ` – ${formatDate(e.dataSortida)}` : ''}` : '',
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
