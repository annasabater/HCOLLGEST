/**
 * Devolució de diners a un hoste SENSE sortida anticipada (p. ex. entra més tard
 * i se li torna la part dels dies que ja no farà). Es desa com un cobrament
 * NEGATIU de l'estada —igual que la de «Ha marxat» → «Torno diners»— i així a
 * «Facturació» surt «Factura rectificativa».
 *
 * Es data el dia que es tornen els diners (per defecte avui; es pot triar). Al
 * balanç per dies es reparteix igual que els pagaments que corregeix
 * (`repartimentDevolucio`), així els mesos queden nets sigui quina sigui la data.
 */
import 'server-only';
import { z } from 'zod';
import { prisma } from '../db';
import { audit } from '../audit';
import { metodeCobramentValues } from '../validation/enums';

/** Error amb missatge per a la persona (la ruta el torna com a 400, no com a error intern). */
export class DevolucioError extends Error {}

export const DevolucioSchema = z.object({
  import: z.coerce.number().positive('Indica quant tornes'),
  metode: z.enum(metodeCobramentValues),
  motiu: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().trim().max(200).optional()),
  /** Dia que es tornen els diners (YYYY-MM-DD). Per defecte, avui. */
  data: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.date().optional()),
});

export async function registraDevolucio(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = DevolucioSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const est = await tx.estancia.findFirst({ where: { id: estanciaId, deletedAt: null }, select: { id: true } });
    if (!est) throw new DevolucioError('Estada no trobada');
    const cobs = await tx.cobrament.findMany({
      where: { estanciaId },
      select: { import: true },
    });
    const net = cobs.reduce((a, c) => a + Number(c.import), 0);
    // No es pot tornar més del que ha pagat (net de devolucions anteriors).
    if (input.import > net + 0.005) {
      throw new DevolucioError(`No pots tornar més del que ha pagat (${net.toFixed(2).replace('.', ',')} €).`);
    }
    const dia = input.data ?? new Date();
    const c = await tx.cobrament.create({
      data: {
        estanciaId,
        concepte: 'ALLOTJAMENT',
        descripcio: input.motiu ? `Devolució: ${input.motiu}` : 'Devolució',
        metode: input.metode,
        import: -input.import,
        data: dia,
      },
    });
    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'CREACIO',
        entitat: 'cobrament',
        entitatId: c.id,
        detall: { devolucio: true, estanciaId, import: -input.import, metode: input.metode, motiu: input.motiu ?? null },
        ip,
      },
      tx,
    );
    return { id: c.id, data: dia.toISOString() };
  });
}
