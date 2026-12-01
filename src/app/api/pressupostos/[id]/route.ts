import { prisma } from '@/lib/db';
import { authorize, clientIp } from '@/lib/auth/guard';
import { ROLES_ADMIN } from '@/lib/auth/rbac';
import { audit } from '@/lib/audit';
import { ok, badRequest, handleApiError } from '@/lib/http';
import { PressupostSaveSchema } from '@/lib/validation/pressupost';
import { calculaTotalsPressupost } from '@/lib/services/pressupost';

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/pressupostos/:id — desa els canvis (client, línies, compte, notes…).
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const auth = await authorize(ROLES_ADMIN);
    if (auth instanceof Response) return auth;
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    const input = PressupostSaveSchema.parse(body);

    // Enllaç a estada: absent → no es toca; ""/null → desassignar; id → validar i assignar.
    let estanciaId: string | null | undefined;
    if (input.estanciaId === undefined) {
      estanciaId = undefined;
    } else if (!input.estanciaId) {
      estanciaId = null;
    } else {
      const est = await prisma.estancia.findFirst({
        where: { id: input.estanciaId, deletedAt: null },
        select: { id: true },
      });
      if (!est) return badRequest('Estada no trobada');
      estanciaId = est.id;
    }

    // Les dues versions (client / detall): la que ve se substitueix; la que no
    // (l'editor d'impressió només envia la que s'imprimeix) es conserva i se'n
    // recalculen els totals amb el % d'IVA nou.
    const importsDesats = async (detall: boolean) =>
      (detall
        ? await prisma.liniaPressupostDetall.findMany({ where: { pressupostId: id }, select: { import: true } })
        : await prisma.liniaPressupost.findMany({ where: { pressupostId: id }, select: { import: true } })
      ).map((l) => ({ import: Number(l.import) }));
    const totals = calculaTotalsPressupost(input.linies ?? (await importsDesats(false)), input.ivaPercent);
    const totalsDetall = calculaTotalsPressupost(input.liniesDetall ?? (await importsDesats(true)), input.ivaPercent);
    const crea = (ls: { descripcio: string; import: number }[]) => ({ create: ls.map((l) => ({ descripcio: l.descripcio, import: l.import })) });

    await prisma.$transaction([
      ...(input.linies ? [prisma.liniaPressupost.deleteMany({ where: { pressupostId: id } })] : []),
      ...(input.liniesDetall ? [prisma.liniaPressupostDetall.deleteMany({ where: { pressupostId: id } })] : []),
      prisma.pressupost.update({
        where: { id },
        data: {
          baseDetall: totalsDetall.base,
          ivaDetall: totalsDetall.iva,
          totalDetall: totalsDetall.total,
          ...(input.linies ? { linies: crea(input.linies) } : {}),
          ...(input.liniesDetall ? { liniesDetall: crea(input.liniesDetall) } : {}),
          numero: input.numero,
          estanciaId,
          idioma: input.idioma ?? undefined,
          data: input.data ? new Date(input.data) : undefined,
          validesa: input.validesa ? new Date(input.validesa) : null,
          clientNom: input.clientNom ?? null,
          clientNif: input.clientNif ?? null,
          clientAdreca: input.clientAdreca ?? null,
          clientLocalitat: input.clientLocalitat ?? null,
          // compte/notes: si no venen al cos (p. ex. des de l'editor d'impressió,
          // que ja no els mostra), es conserven tal com estan.
          compte: input.compte === undefined ? undefined : input.compte,
          notes: input.notes === undefined ? undefined : input.notes,
          ivaPercent: input.ivaPercent,
          ocultaIva: input.ocultaIva,
          // Absent (p. ex. des de l'editor d'impressió) → es conserven.
          telefon: input.telefon,
          entrada: input.entrada === undefined ? undefined : input.entrada ? new Date(input.entrada) : null,
          sortida: input.sortida === undefined ? undefined : input.sortida ? new Date(input.sortida) : null,
          base: totals.base,
          iva: totals.iva,
          total: totals.total,
        },
      }),
    ]);

    await audit({ usuariId: auth.id, accio: 'MODIFICACIO', entitat: 'pressupost', entitatId: id, ip: clientIp(req) });
    return ok({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

// DELETE /api/pressupostos/:id — esborra el pressupost (i el número queda lliure).
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const auth = await authorize(ROLES_ADMIN);
    if (auth instanceof Response) return auth;
    const { id } = await ctx.params;
    await prisma.pressupost.delete({ where: { id } });
    await audit({ usuariId: auth.id, accio: 'ELIMINACIO', entitat: 'pressupost', entitatId: id, ip: clientIp(req) });
    return ok({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
