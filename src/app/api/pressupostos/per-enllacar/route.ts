import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { authorize } from '@/lib/auth/guard';
import { ROLES_ADMIN } from '@/lib/auth/rbac';
import { ok, badRequest, handleApiError } from '@/lib/http';
import { formatDate, formatEur } from '@/lib/utils';

// GET /api/pressupostos/per-enllacar?estanciaId=&q= — pressupostos que ja existeixen
// per enllaçar-los a una estada (també esborranys i reserves), des de l'estada.
//  - q = número del pressupost o nom del client (cada paraula ha de sortir);
//  - sense q → propostes: els NO enllaçats amb dates que s'encavalquen amb les de
//    l'estada o amb el nom del titular; si no n'hi ha, els últims no enllaçats.
export async function GET(req: Request) {
  try {
    const auth = await authorize(ROLES_ADMIN);
    if (auth instanceof Response) return auth;
    const sp = new URL(req.url).searchParams;
    const estanciaId = sp.get('estanciaId') ?? '';
    const q = sp.get('q')?.trim() ?? '';
    const est = await prisma.estancia.findFirst({
      where: { id: estanciaId, deletedAt: null },
      select: {
        id: true,
        dataEntrada: true,
        dataSortida: true,
        viatgers: { where: { esTitular: true }, take: 1, select: { huesped: { select: { nom: true, cognom1: true } } } },
      },
    });
    if (!est) return badRequest('Estada no trobada');

    const ci = (w: string) => ({ contains: w, mode: 'insensitive' as const });
    // Els que ja són d'aquesta estada no surten (un NOT simple trauria també els NULL).
    const base: Prisma.PressupostWhereInput = { deletedAt: null, OR: [{ estanciaId: null }, { estanciaId: { not: est.id } }] };
    let where: Prisma.PressupostWhereInput;
    let proposta = false;
    if (q) {
      const paraules = q.split(/\s+/).filter((w) => w.length >= 2).slice(0, 5);
      if (paraules.length === 0) return ok({ hits: [], proposta });
      where = { AND: [base, ...paraules.map((w) => ({ OR: [{ numero: ci(w) }, { clientNom: ci(w) }] }))] };
    } else {
      proposta = true;
      const h = est.viatgers[0]?.huesped;
      const perNom = [h?.nom, h?.cognom1].filter((w): w is string => !!w && w.trim().length >= 2).map((w) => ({ clientNom: ci(w.trim()) }));
      const perDates: Prisma.PressupostWhereInput[] =
        est.dataEntrada && est.dataSortida ? [{ entrada: { lt: est.dataSortida }, sortida: { gt: est.dataEntrada } }] : [];
      where = { AND: [{ deletedAt: null, estanciaId: null }, ...(perNom.length || perDates.length ? [{ OR: [...perDates, ...perNom] }] : [])] };
    }

    let pressupostos = await prisma.pressupost.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        id: true, numero: true, data: true, clientNom: true, total: true, totalDetall: true, entrada: true, sortida: true,
        estancia: { select: { numContracte: true, anyContracte: true } },
      },
    });
    // Cap proposta per nom ni dates: els últims que no estan enllaçats.
    if (proposta && pressupostos.length === 0) {
      pressupostos = await prisma.pressupost.findMany({
        where: { deletedAt: null, estanciaId: null },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true, numero: true, data: true, clientNom: true, total: true, totalDetall: true, entrada: true, sortida: true,
          estancia: { select: { numContracte: true, anyContracte: true } },
        },
      });
    }

    return ok({
      proposta,
      hits: pressupostos.map((p) => ({
        id: p.id,
        label: `Pressupost ${p.numero}${p.clientNom ? ` · ${p.clientNom}` : ''}`,
        sub: [
          p.entrada && p.sortida ? `${formatDate(p.entrada)} – ${formatDate(p.sortida)}` : formatDate(p.data),
          formatEur(Number(p.total)),
          p.estancia ? `ja enllaçat a ${p.estancia.numContracte ? `${p.estancia.numContracte}/${p.estancia.anyContracte}` : 'una altra estada'}` : null,
        ].filter(Boolean).join(' · '),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
