import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { authorize, clientIp } from '@/lib/auth/guard';
import { ROLES_ADMIN } from '@/lib/auth/rbac';
import { hashPassword } from '@/lib/auth/password';
import { EMAIL_MUSE } from '@/lib/auth/assistent';
import { conflict, handleApiError, ok, readJson } from '@/lib/http';

/**
 * Compte de Muse (/config → «Compte de Muse»), només ADMIN.
 *   GET  → estat del compte, interruptor del nom de pila i el que ha fet últimament.
 *   POST → { accio: 'CREA' | 'CONTRASENYA' | 'ACTIVA' | 'DESACTIVA' }
 *          | { accio: 'NOM_PILA', valor: boolean }
 * La contrasenya es genera aquí i es torna UN SOL COP (no es desa enlloc més que el
 * hash; mai als logs ni a l'auditoria).
 */

const AccioSchema = z.discriminatedUnion('accio', [
  z.object({ accio: z.enum(['CREA', 'CONTRASENYA', 'ACTIVA', 'DESACTIVA']) }),
  z.object({ accio: z.literal('NOM_PILA'), valor: z.boolean() }),
]);

const novaContrasenya = () => randomBytes(18).toString('base64url'); // 24 caràcters

async function compte() {
  return prisma.usuari.findUnique({ where: { email: EMAIL_MUSE } });
}

export async function GET() {
  try {
    const auth = await authorize(ROLES_ADMIN);
    if (auth instanceof Response) return auth;
    const [u, est] = await Promise.all([compte(), prisma.establiment.findFirst({ select: { museNomPila: true } })]);
    const activitat = u
      ? await prisma.auditLog.findMany({
          where: { usuariId: u.id },
          orderBy: { createdAt: 'desc' },
          take: 12,
          select: { createdAt: true, accio: true, entitat: true, detall: true },
        })
      : [];
    return ok({
      existeix: !!u && u.role === 'ASSISTENT' && !u.deletedAt,
      actiu: !!u?.actiu && !u.deletedAt,
      email: EMAIL_MUSE,
      nomPila: est?.museNomPila ?? false,
      activitat: activitat.map((a) => {
        const d = (a.detall ?? {}) as { titol?: unknown };
        return {
          quan: a.createdAt.toISOString(),
          accio: a.accio,
          entitat: a.entitat,
          titol: typeof d.titol === 'string' ? d.titol : null,
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authorize(ROLES_ADMIN);
    if (auth instanceof Response) return auth;
    const a = AccioSchema.parse(await readJson(req));
    const ip = clientIp(req);

    if (a.accio === 'NOM_PILA') {
      const est = await prisma.establiment.findFirstOrThrow({ select: { id: true } });
      await prisma.establiment.update({ where: { id: est.id }, data: { museNomPila: a.valor } });
      await audit({ usuariId: auth.id, accio: 'MODIFICACIO', entitat: 'establiment', entitatId: est.id, detall: { museNomPila: a.valor }, ip });
      return ok({ ok: true });
    }

    const u = await compte();
    if (u && u.role !== 'ASSISTENT') return conflict(`L’adreça ${EMAIL_MUSE} ja és d’un altre compte.`);

    if (a.accio === 'CREA' || a.accio === 'CONTRASENYA') {
      const contrasenya = novaContrasenya();
      const passwordHash = await hashPassword(contrasenya);
      const ara = new Date();
      const nou = u
        ? await prisma.usuari.update({
            where: { id: u.id },
            // Contrasenya nova: les sessions obertes amb l'anterior deixen de valer.
            data: { passwordHash, actiu: true, deletedAt: null, failedLogins: 0, lockedUntil: null, sessionsDes: ara },
          })
        : await prisma.usuari.create({
            data: { email: EMAIL_MUSE, nom: 'Muse (assistent)', role: 'ASSISTENT', passwordHash, actiu: true },
          });
      await audit({ usuariId: auth.id, accio: u ? 'MODIFICACIO' : 'CREACIO', entitat: 'usuari', entitatId: nou.id, detall: { compteMuse: true, contrasenyaNova: true }, ip });
      return ok({ contrasenya });
    }

    if (!u) return conflict('Encara no hi ha compte de Muse.');
    const actiu = a.accio === 'ACTIVA';
    await prisma.usuari.update({
      where: { id: u.id },
      // En desactivar, les sessions obertes també es tanquen.
      data: actiu ? { actiu: true } : { actiu: false, sessionsDes: new Date() },
    });
    await audit({ usuariId: auth.id, accio: 'MODIFICACIO', entitat: 'usuari', entitatId: u.id, detall: { compteMuse: true, actiu }, ip });
    return ok({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
