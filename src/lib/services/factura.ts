/**
 * Servicio de facturación (Fase 3): crea factura con líneas, calcula IVA y la
 * tasa turística (IEET configurable §9.7), y gestiona cobros (marca COBRADA).
 */
import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { audit } from '../audit';
import { nights } from '../dates';
import { computeFacturaTotals } from '../factura-calc';
import type { FacturaCreateInput } from '../validation/factura';
import {
  FacturaCreateSchema,
  CobramentCreateSchema,
  PagamentEstadaSchema,
  FacturaSeleccioSchema,
  FacturaEditSchema,
  CobramentEditSchema,
  DipositCreateSchema,
  FinalitzarAnticipadaSchema,
  FacturaRectificativaSchema,
  FacturaFiscalDeSimplesSchema,
} from '../validation/factura';
import { CONCEPTE_LINIA_LABELS, METODE_COBRAMENT_LABELS } from '../validation/enums';
import { tramPerData } from '../tram-per-data';
import { repartimentAutomaticNou } from './repartiment-cobraments';

const ESTABLIMENT_ID = 'hostal-coll';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Següent número de factura de l'any (format `AAAA-NNNN`). Es calcula a partir
 * del número MÉS ALT de les factures VIGENTS (no esborrades) + 1. En esborrar una
 * factura el seu número s'allibera (a DELETE es retola la factura esborrada amb un
 * sufix), de manera que es pot tornar a utilitzar.
 */
export async function proximNumeroFactura(
  client: Prisma.TransactionClient,
  year: number,
): Promise<string> {
  const prefix = `${year}-`;
  const last = await client.factura.findFirst({
    where: { numero: { startsWith: prefix }, deletedAt: null },
    orderBy: { numero: 'desc' },
    select: { numero: true },
  });
  const seq = last ? (parseInt(last.numero.slice(prefix.length), 10) || 0) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

/**
 * Número de factura basat en el NÚMERO DE CONTRACTE de l'estada, en una SÈRIE
 * ÚNICA per estada (base + ampliacions): la primera factura és el número de
 * contracte ARREL tal qual (p. ex. "26005") i les següents de la mateixa estada
 * O de qualsevol de les seves ampliacions hi afegeixen ".1", ".2", ".3"… Així no
 * hi ha números niats (mai "26005.1.1"). Inclou factures esborrades perquè el
 * número és @unique i no es pot reutilitzar. Retorna '' si no hi ha núm. contracte.
 */
export async function proximNumeroFacturaContracte(
  client: Prisma.TransactionClient,
  estanciaId: string,
): Promise<string> {
  const est = await client.estancia.findUnique({
    where: { id: estanciaId },
    select: { numContracte: true, origen: { select: { numContracte: true } } },
  });
  // Arrel del grup: si és una ampliació, el número de contracte de l'origen; si
  // l'origen no en té (buit), el de la mateixa estada. (Amb `??` un origen amb
  // número buit "" deixava la base buida i la factura sortia «2026-NNNNN».)
  // Sense el sufix de continuació («26012_1» → «26012»): si l'origen no té número,
  // cada ampliació (26012, 26012_1…) ha de seguir la MATEIXA sèrie (26012, 26012.1,
  // 26012.2…) i no començar-ne una de nova amb «26012_1».
  const base = (est?.origen?.numContracte?.trim() || est?.numContracte?.trim() || '').replace(/_\d+$/, '');
  if (!base) return '';
  const existents = await client.factura.findMany({
    where: { OR: [{ numero: base }, { numero: { startsWith: `${base}.` } }] },
    select: { numero: true },
  });
  const nums = new Set(existents.map((f) => f.numero));
  if (!nums.has(base)) return base;
  // Només sufixos d'UN sol enter ("26005.1", "26005.2"…); ignora niats o altres.
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.(\\d+)$`);
  let max = 0;
  for (const n of nums) {
    const m = n.match(re);
    if (m) { const s = Number(m[1]); if (s > max) max = s; }
  }
  return `${base}.${max + 1}`;
}

/**
 * Número de factura FISCAL: sèrie contínua per any en format NN/YY (01/26,
 * 02/26…). Pren el número més alt de les factures fiscals de l'any + 1. Inclou
 * esborrades (número @unique) perquè la sèrie fiscal no reutilitzi números.
 */
export async function proximNumeroFacturaFiscal(
  client: Prisma.TransactionClient,
  year: number,
): Promise<string> {
  const yy = String(year % 100).padStart(2, '0');
  const fiscals = await client.factura.findMany({
    where: { tipusDocument: 'FACTURA', numero: { endsWith: `/${yy}` } },
    select: { numero: true },
  });
  let max = 0;
  for (const f of fiscals) {
    const slash = f.numero.indexOf('/');
    const nn = slash > 0 ? parseInt(f.numero.slice(0, slash), 10) : NaN;
    if (!isNaN(nn) && nn > max) max = nn;
  }
  return `${String(max + 1).padStart(2, '0')}/${yy}`;
}

/**
 * Número de FACTURA RECTIFICATIVA: sèrie pròpia per any, R26-001, R26-002… (el
 * RD 1619/2012, art. 6.1.a, obliga a fer les rectificatives en una sèrie
 * específica). Inclou esborrades (número @unique) perquè la sèrie no reutilitzi números.
 */
export async function proximNumeroRectificativa(
  client: Prisma.TransactionClient,
  year: number,
): Promise<string> {
  const prefix = `R${String(year % 100).padStart(2, '0')}-`;
  const existents = await client.factura.findMany({
    where: { numero: { startsWith: prefix } },
    select: { numero: true },
  });
  let max = 0;
  for (const f of existents) {
    const n = parseInt(f.numero.slice(prefix.length), 10);
    if (!isNaN(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

export async function createFactura(
  raw: FacturaCreateInput,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FacturaCreateSchema.parse(raw);

  return prisma.$transaction(async (tx) => {
    const estancia = await tx.estancia.findUniqueOrThrow({ where: { id: input.estanciaId } });
    const establiment = await tx.establiment.findUniqueOrThrow({ where: { id: ESTABLIMENT_ID } });

    // Tasa turística (IEET): nits × persones × import/persona·nit.
    const nits = nights(estancia.dataEntrada!, estancia.dataSortida!);
    const ieet = establiment.ieetImportPersonaNit ? Number(establiment.ieetImportPersonaNit) : 0;
    const { base, iva, tasaTotal, total } = computeFacturaTotals({
      linies: input.linies,
      ivaPercent: input.ivaPercent,
      nits,
      persones: estancia.numViatgers,
      ieet,
      aplicarTasa: input.aplicarTasa,
    });

    // Numeració: usa el número proporcionat (si és únic) o genera el següent.
    const year = (input.data ?? new Date()).getFullYear();
    let numero: string;
    if (input.numero?.trim()) {
      const exist = await tx.factura.findFirst({ where: { numero: input.numero.trim() } });
      if (exist) {
        throw new Error(
          `Validación fallida: el número de factura "${input.numero.trim()}" ja existeix. Canvia'l o deixa'l buit per generar-ne un de nou.`,
        );
      }
      numero = input.numero.trim();
    } else {
      numero = await proximNumeroFactura(tx, year);
    }

    const data = input.data ?? new Date();
    const factura = await tx.factura.create({
      data: {
        estanciaId: input.estanciaId,
        numero,
        data,
        base,
        iva,
        total,
        estat: 'PENDENT',
        tipusDocument: input.tipusDocument,
        linies: {
          create: input.linies.map((l) => ({
            concepte: l.concepte,
            descripcio: l.descripcio,
            detall: l.detall ?? null,
            quantitat: l.quantitat ?? null,
            import: l.import,
          })),
        },
      },
      include: { linies: true },
    });

    if (tasaTotal > 0) {
      await tx.tasaTuristica.create({
        data: { estanciaId: input.estanciaId, nits, importPersonaNit: ieet, total: tasaTotal },
      });
    }

    // VERI*FACTU — DESACTIVAT: no es generen registres fins que es configuri
    // el certificat AEAT i s'activi explícitament. Tornar a activar quan calgui.
    // En reactivar-lo, generar registre NOMÉS quan tipusDocument === 'FACTURA'
    // (factura fiscal F1): ni la simplificada ni el recibo entren a Veri*Factu.
    // L'import (base/total) ja NO inclou la fiança: el dipòsit és un Diposit a
    // part (custòdia), mai una línia de factura.
    // if (input.tipusDocument === 'FACTURA') { /* crear RegistreVerifactu */ }

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'CREACIO',
        entitat: 'factura',
        entitatId: factura.id,
        detall: { numero, base, iva, tasaTotal, total, tipusDocument: input.tipusDocument },
        ip,
      },
      tx,
    );

    return factura;
    // Serializable: evita que dos altes simultànies llegeixin la mateixa huella
    // anterior i bifurquin la cadena Veri*Factu.
  }, { isolationLevel: 'Serializable' });
}

export async function addCobrament(
  facturaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = CobramentCreateSchema.parse(raw);

  const res = await prisma.$transaction(async (tx) => {
    const factura = await tx.factura.findUniqueOrThrow({
      where: { id: facturaId },
      include: { cobraments: true },
    });

    // Una devolució (reemborsament) es desa com a import NEGATIU: així resta de
    // l'ingrés i del total cobrat automàticament.
    const signedImport = input.tipus === 'DEVOLUCIO' ? -input.import : input.import;

    const cobrament = await tx.cobrament.create({
      data: {
        estanciaId: factura.estanciaId,
        facturaId,
        metode: input.metode,
        import: signedImport,
        data: input.data ?? new Date(),
      },
    });

    const totalCobrat = factura.cobraments.reduce((a, c) => a + Number(c.import), 0) + signedImport;
    const cobrada = totalCobrat >= Number(factura.total);
    // Es recalcula sempre: una devolució pot tornar la factura a PENDENT.
    await tx.factura.update({
      where: { id: facturaId },
      data: { estat: cobrada ? 'COBRADA' : 'PENDENT' },
    });

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'MODIFICACIO',
        entitat: 'cobrament',
        entitatId: cobrament.id,
        detall: { facturaId, import: signedImport, metode: input.metode, tipus: input.tipus },
        ip,
      },
      tx,
    );

    return { cobrament, estat: cobrada ? 'COBRADA' : 'PENDENT' };
  });
  // Balanç per dies: si l'estada passa d'un mes a l'altre, es reparteix sol.
  if (Number(res.cobrament.import) > 0) await repartimentAutomaticNou(res.cobrament.id, actor, ip);
  return res;
}

/**
 * Recalcula l'estat d'una factura a partir dels seus cobraments (devolucions
 * incloses, que resten). Cobrada quan el cobrat ≥ total; si no, Pendent.
 */
async function recomputaEstatFactura(tx: Prisma.TransactionClient, facturaId: string) {
  const f = await tx.factura.findUniqueOrThrow({
    where: { id: facturaId },
    select: { total: true, cobraments: { select: { import: true } } },
  });
  const cobrat = f.cobraments.reduce((a, c) => a + Number(c.import), 0);
  const estat = cobrat >= Number(f.total) ? 'COBRADA' : 'PENDENT';
  await tx.factura.update({ where: { id: facturaId }, data: { estat } });
  return estat as 'COBRADA' | 'PENDENT';
}

const OVERRIDE_FIELDS = [
  'clientNom',
  'clientNif',
  'clientAdreca',
  'clientLocalitat',
  'emissorTitular',
  'emissorNif',
  'emissorAdreca',
  'emissorLocalitat',
] as const;

/**
 * Edita una factura ja creada: línies (recalcula base/IVA/total conservant el %
 * d'IVA i la tassa), número, data, estat, i les sobreescriptures manuals de
 * client/emissor editades a la impressió (buides = tornen a calcular-se soles).
 * NOMÉS per a rebuts: una factura fiscal amb registre Veri*Factu no es pot
 * editar (cal una rectificativa); el guard del route ho bloqueja abans d'arribar
 * aquí.
 */
export async function editFactura(
  facturaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FacturaEditSchema.parse(raw);

  return prisma.$transaction(async (tx) => {
    const factura = await tx.factura.findFirst({
      where: { id: facturaId, deletedAt: null },
      include: { verifactu: { select: { id: true } } },
    });
    if (!factura) throw new Error('Validación fallida: factura no trobada');
    if (factura.verifactu) throw new Error('Validación fallida: una factura amb Veri*Factu no es pot editar');

    // Canvi de número: validar unicitat.
    let numero = factura.numero;
    if (input.numero && input.numero.trim() !== factura.numero) {
      const exist = await tx.factura.findFirst({ where: { numero: input.numero.trim(), id: { not: facturaId } } });
      if (exist) throw new Error(`Validación fallida: el número "${input.numero.trim()}" ja existeix en una altra factura. Tria un número diferent.`);
      numero = input.numero.trim();
    }

    // Data i sobreescriptures de client/emissor: sempre aplicables, no depenen
    // de si també s'editen línies. `undefined` = no es toca; `null` = neteja.
    const overrides: Prisma.FacturaUpdateInput = {};
    if (input.data !== undefined) overrides.data = input.data;
    for (const f of OVERRIDE_FIELDS) {
      const v = input[f];
      if (v !== undefined) overrides[f] = v;
    }

    // Canvi d'estat directe (sense recalcular per cobraments).
    if (input.estat && !input.linies) {
      await tx.factura.update({ where: { id: facturaId }, data: { estat: input.estat, numero, ...overrides } });
      await audit({ usuariId: actor?.id ?? null, accio: 'MODIFICACIO', entitat: 'factura', entitatId: facturaId, detall: { estat: input.estat, numero }, ip }, tx);
      return { id: facturaId, estat: input.estat };
    }

    if (!input.linies) {
      // Sense línies: només número/data/overrides (p. ex. des de la impressió).
      await tx.factura.update({ where: { id: facturaId }, data: { numero, ...overrides } });
      await audit({ usuariId: actor?.id ?? null, accio: 'MODIFICACIO', entitat: 'factura', entitatId: facturaId, detall: { numero, editada: true }, ip }, tx);
      return { id: facturaId };
    }

    // Conserva la tassa; el % d'IVA es conserva tret que s'enviï un de nou.
    const oldBase = Number(factura.base);
    const oldIva = Number(factura.iva);
    const tasaTotal = round2(Number(factura.total) - oldBase - oldIva);
    const ivaPercent = input.ivaPercent ?? (oldBase > 0 ? (oldIva / oldBase) * 100 : 0);

    const sumaLinies = round2(input.linies.reduce((a, l) => a + Number(l.import), 0));
    // Document de dipòsit: base/IVA/total sempre 0 (no és ingrés). L'import de la
    // línia és el del dipòsit, que es manté sincronitzat més avall.
    const base = factura.esDiposit ? 0 : sumaLinies;
    const iva = factura.esDiposit ? 0 : round2((base * ivaPercent) / 100);
    const total = factura.esDiposit ? 0 : round2(base + iva + tasaTotal);

    // Les línies es recreen: si un editor no envia el detall (panell, targeta de
    // línies), es conserva el de la línia anterior amb el mateix concepte i text.
    const liniesAnteriors = await tx.liniaFactura.findMany({
      where: { facturaId },
      select: { concepte: true, descripcio: true, detall: true, quantitat: true },
    });
    const anterior = (l: { concepte: string; descripcio: string }) =>
      liniesAnteriors.find((a) => a.concepte === l.concepte && a.descripcio === l.descripcio);

    await tx.liniaFactura.deleteMany({ where: { facturaId } });
    await tx.factura.update({
      where: { id: facturaId },
      data: {
        numero,
        base,
        iva,
        total,
        ...overrides,
        linies: {
          create: input.linies.map((l) => ({
            concepte: l.concepte,
            descripcio: l.descripcio,
            detall: l.detall !== undefined ? l.detall : (anterior(l)?.detall ?? null),
            quantitat: l.quantitat !== undefined ? l.quantitat : (anterior(l)?.quantitat ?? null),
            import: l.import,
          })),
        },
      },
    });

    if (factura.esDiposit && sumaLinies > 0) {
      await tx.diposit.updateMany({ where: { facturaId }, data: { import: sumaLinies } });
    }
    const estat = await recomputaEstatFactura(tx, facturaId);

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'MODIFICACIO',
        entitat: 'factura',
        entitatId: facturaId,
        detall: { base, iva, total, linies: input.linies.length, numero, editada: true },
        ip,
      },
      tx,
    );

    return { id: facturaId, base, iva, total, estat };
  });
}

/**
 * Corregeix un cobrament concret (mètode/import/data). Conserva el signe: una
 * devolució (import negatiu) segueix sent devolució. Si és d'una factura,
 * recalcula l'estat d'aquesta.
 */
export async function editCobrament(
  cobramentId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = CobramentEditSchema.parse(raw);

  const res = await prisma.$transaction(async (tx) => {
    const existing = await tx.cobrament.findUnique({ where: { id: cobramentId } });
    if (!existing) throw new Error('Validación fallida: cobrament no trobat');

    const data: Prisma.CobramentUpdateInput = {};
    if (input.metode !== undefined) data.metode = input.metode;
    if (input.data !== undefined) data.data = input.data;
    if (input.import !== undefined) {
      data.import = Number(existing.import) < 0 ? -input.import : input.import;
    }
    if (input.descripcio !== undefined) data.descripcio = input.descripcio || null;
    if (input.observacions !== undefined) data.observacions = input.observacions || null;

    const cobrament = await tx.cobrament.update({ where: { id: cobramentId }, data });

    // Si canvia l'import, el repartiment per mesos que tenia ja no quadra: es treu
    // i, fora de la transacció, es torna a fer sol amb l'import nou.
    const canviaImport = input.import !== undefined && Number(cobrament.import) !== Number(existing.import);
    if (canviaImport) {
      await tx.cobramentPeriode.deleteMany({ where: { cobramentId } });
    }

    const estat = existing.facturaId
      ? await recomputaEstatFactura(tx, existing.facturaId)
      : null;

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'MODIFICACIO',
        entitat: 'cobrament',
        entitatId: cobramentId,
        detall: {
          facturaId: existing.facturaId,
          import: Number(cobrament.import),
          metode: cobrament.metode,
          editat: true,
        },
        ip,
      },
      tx,
    );

    return { cobrament, estat, canviaImport };
  });
  if (res.canviaImport && Number(res.cobrament.import) > 0) await repartimentAutomaticNou(cobramentId, actor, ip);
  return { cobrament: res.cobrament, estat: res.estat };
}

/**
 * Elimina un cobrament (a compte o dins d'una factura). Si era d'una factura,
 * en recalcula l'estat (pot tornar a Pendent). El document fiscal no es toca:
 * esborrar un pagament no modifica el registre Veri*Factu.
 */
export async function removeCobrament(
  cobramentId: string,
  actor: { id: string } | null,
  ip: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.cobrament.findUnique({
      where: { id: cobramentId },
      select: { id: true, facturaId: true },
    });
    if (!existing) throw new Error('Validación fallida: cobrament no trobat');

    await tx.cobrament.delete({ where: { id: cobramentId } });

    const estat = existing.facturaId
      ? await recomputaEstatFactura(tx, existing.facturaId)
      : null;

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'ELIMINACIO',
        entitat: 'cobrament',
        entitatId: cobramentId,
        detall: { facturaId: existing.facturaId },
        ip,
      },
      tx,
    );

    return { estat };
  });
}

/** Registra un pagament a compte de l'estada (sense factura encara). És ingrés ja. */
export async function addPagamentEstada(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = PagamentEstadaSchema.parse(raw);
  const est = await prisma.estancia.findFirst({
    where: { id: estanciaId, deletedAt: null },
    select: { id: true },
  });
  if (!est) throw new Error('Estada no trobada');

  const cobrament = await prisma.cobrament.create({
    data: {
      estanciaId,
      facturaId: input.facturaId ?? null,
      concepte: input.concepte,
      descripcio: input.descripcio ?? null,
      observacions: input.observacions ?? null,
      metode: input.metode,
      import: input.import,
      data: input.data ?? new Date(),
      periodes: input.periodes
        ? { create: input.periodes.map((p) => ({ dataInici: p.dataInici, dataFi: p.dataFi, import: p.import })) }
        : undefined,
    },
  });

  if (input.facturaId) {
    const factura = await prisma.factura.findUnique({
      where: { id: input.facturaId },
      include: { cobraments: true },
    });
    if (factura) {
      const totalCobrat = factura.cobraments.reduce((a, c) => a + Number(c.import), 0) + input.import;
      await prisma.factura.update({
        where: { id: input.facturaId },
        data: { estat: totalCobrat >= Number(factura.total) ? 'COBRADA' : 'PENDENT' },
      });
    }
  }

  await audit({
    usuariId: actor?.id ?? null,
    accio: 'CREACIO',
    entitat: 'cobrament',
    entitatId: cobrament.id,
    detall: { estanciaId, import: input.import, metode: input.metode, aCompte: !input.facturaId, facturaId: input.facturaId ?? null },
    ip,
  });
  // Sense repartiment a mà: el Balanç per dies el reparteix sol si cal.
  if (!input.periodes?.length && input.import > 0) await repartimentAutomaticNou(cobrament.id, actor, ip);
  return cobrament;
}

/**
 * Registra un dipòsit/fiança d'una estada. CUSTODIA (per defecte) = garantia
 * retornable que NO és ingrés fins que es reté. INGRES = càrrec que ja compta
 * com a ingrés (es crea RETINGUT amb data de resolució), però retornable.
 */
export async function addDiposit(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = DipositCreateSchema.parse(raw);
  const esIngres = input.destinacio === 'INGRES';
  const diposit = await prisma.$transaction(async (tx) => {
    const d = await tx.diposit.create({
    data: {
      estanciaId,
      import: input.import,
      data: input.data ?? new Date(),
      metode: input.metode,
      notes: input.notes ?? null,
      observacions: input.observacions ?? null,
      estat: esIngres ? 'RETINGUT' : 'EN_CUSTODIA',
      esDiposit: input.esDiposit ?? false,
      dataResolucio: esIngres ? (input.data ?? new Date()) : null,
      periodes: input.periodes
        ? { create: input.periodes.map((p) => ({ dataInici: p.dataInici, dataFi: p.dataFi, import: p.import })) }
        : undefined,
    },
    });
    return d;
  });
  await audit({
    usuariId: actor?.id ?? null,
    accio: 'CREACIO',
    entitat: 'diposit',
    entitatId: diposit.id,
    detall: { estanciaId, import: input.import, esDiposit: input.esDiposit ?? false },
    ip,
  });
  return diposit;
}

/** Text de la línia del document de dipòsit. */
function descripcioDiposit(notes: string | null): string {
  const n = (notes ?? '').trim();
  return n ? `Dipòsit en custòdia · ${n}` : 'Dipòsit en custòdia';
}

/**
 * Crea el DOCUMENT d'un dipòsit: factura simplificada amb una sola línia de
 * dipòsit, sense IVA, que agafa el número següent de l'estada (26009 → 26009.1 →
 * 26009.2). Base, IVA i total queden a 0 perquè NO és un ingrés: l'import del
 * dipòsit va a la línia i al Diposit vinculat. Si ja en té, retorna l'existent.
 */
export async function creaDocumentDiposit(
  tx: Prisma.TransactionClient,
  dipositId: string,
  actor: { id: string } | null,
  ip: string | null,
  opts: { numero?: string; data?: Date } = {},
): Promise<{ id: string; numero: string }> {
  const d = await tx.diposit.findUniqueOrThrow({
    where: { id: dipositId },
    include: { factura: { select: { id: true, numero: true, esDiposit: true, deletedAt: true } } },
  });
  if (d.factura && !d.factura.deletedAt) {
    if (d.factura.esDiposit) return { id: d.factura.id, numero: d.factura.numero };
    throw new Error(
      `Validación fallida: aquest dipòsit ja va inclòs a la factura ${d.factura.numero}. Treu-lo d'aquella factura per fer-ne el document propi.`,
    );
  }
  if (d.estat !== 'EN_CUSTODIA') {
    throw new Error('Validación fallida: només es pot fer la factura de dipòsit d\'un dipòsit en custòdia.');
  }
  // Número triat a mà (ha de ser únic) o, si no, el següent de l'estada.
  let numero = opts.numero?.trim() ?? '';
  if (numero) {
    const exist = await tx.factura.findFirst({ where: { numero } });
    if (exist) {
      throw new Error(`Validación fallida: el número "${numero}" ja existeix en una altra factura. Tria un número diferent.`);
    }
  } else {
    numero =
      (await proximNumeroFacturaContracte(tx, d.estanciaId)) ||
      (await proximNumeroFactura(tx, d.data.getFullYear()));
  }
  const factura = await tx.factura.create({
    data: {
      estanciaId: d.estanciaId,
      numero,
      data: opts.data ?? d.data,
      base: 0,
      iva: 0,
      total: 0,
      estat: 'COBRADA',
      tipusDocument: 'FACTURA_SIMPLIFICADA',
      esDiposit: true,
      linies: { create: [{ concepte: 'EXTRA', descripcio: descripcioDiposit(d.notes), import: d.import }] },
    },
  });
  await tx.diposit.update({ where: { id: dipositId }, data: { facturaId: factura.id, esDiposit: true } });
  await audit(
    {
      usuariId: actor?.id ?? null,
      accio: 'CREACIO',
      entitat: 'factura',
      entitatId: factura.id,
      detall: { numero, esDiposit: true, dipositId, import: Number(d.import) },
      ip,
    },
    tx,
  );
  return { id: factura.id, numero };
}

/**
 * Manté el document de dipòsit al dia quan s'edita el dipòsit (import, etiqueta,
 * data): la línia del document reflecteix sempre el dipòsit.
 */
export async function sincronitzaDocumentDiposit(tx: Prisma.TransactionClient, dipositId: string): Promise<void> {
  const d = await tx.diposit.findUnique({
    where: { id: dipositId },
    include: { factura: { select: { id: true, esDiposit: true, deletedAt: true } } },
  });
  if (!d?.factura || !d.factura.esDiposit || d.factura.deletedAt) return;
  await tx.liniaFactura.deleteMany({ where: { facturaId: d.factura.id } });
  await tx.factura.update({
    where: { id: d.factura.id },
    data: {
      linies: { create: [{ concepte: 'EXTRA', descripcio: descripcioDiposit(d.notes), import: d.import }] },
    },
  });
}

/** Estada (tram) del grup de `estanciaId` on cau `data`; si no n'hi ha cap, la mateixa. */
async function estanciaDelTram(tx: Prisma.TransactionClient, estanciaId: string, data: Date): Promise<string> {
  const est = await tx.estancia.findUnique({ where: { id: estanciaId }, select: { estanciaOrigenId: true } });
  const rootId = est?.estanciaOrigenId ?? estanciaId;
  const trams = await tx.estancia.findMany({
    where: { deletedAt: null, OR: [{ id: rootId }, { estanciaOrigenId: rootId }] },
    select: { id: true, dataEntrada: true, dataSortida: true },
  });
  return tramPerData(trams, data)?.id ?? estanciaId;
}

/**
 * Manté el DOCUMENT DE DEVOLUCIÓ d'un dipòsit d'acord amb el seu estat. Només
 * per a dipòsits amb document propi (26009.2):
 *  - TORNAT, o RETINGUT en part → hi ha d'haver un document amb el número següent
 *    de l'estada (26009.5), una línia «Devolució del dipòsit 26009.2» amb l'import
 *    tornat, la data de la devolució i com s'ha tornat. Base/IVA/total 0: no és
 *    ingrés ni abonament.
 *  - EN_CUSTODIA o RETINGUT del tot → no n'hi ha d'haver: s'esborra si existia.
 */
export async function sincronitzaDevolucioDiposit(
  tx: Prisma.TransactionClient,
  dipositId: string,
  actor: { id: string } | null,
  ip: string | null,
): Promise<void> {
  const d = await tx.diposit.findUniqueOrThrow({
    where: { id: dipositId },
    include: {
      factura: { select: { numero: true, esDiposit: true, deletedAt: true } },
      devolucio: { select: { id: true, numero: true, deletedAt: true, verifactu: { select: { id: true } } } },
    },
  });
  const doc = d.factura && d.factura.esDiposit && !d.factura.deletedAt ? d.factura : null;
  const retingut = d.importRetingut != null ? Number(d.importRetingut) : Number(d.import);
  const tornat =
    d.estat === 'TORNAT' ? Number(d.import) : d.estat === 'RETINGUT' ? Math.round((Number(d.import) - retingut) * 100) / 100 : 0;
  const existent = d.devolucio && !d.devolucio.deletedAt ? d.devolucio : null;

  if (!doc || tornat <= 0) {
    if (d.devolucio) {
      // Si té registre Veri*Factu no es pot esborrar: només es desvincula i es marca esborrat.
      if (d.devolucio.verifactu) {
        await tx.factura.update({ where: { id: d.devolucio.id }, data: { deletedAt: new Date(), dipositDevolucioId: null } });
      } else {
        await tx.factura.delete({ where: { id: d.devolucio.id } });
      }
      await audit(
        { usuariId: actor?.id ?? null, accio: 'ELIMINACIO', entitat: 'factura', entitatId: d.devolucio.id, detall: { devolucioDiposit: dipositId, numero: d.devolucio.numero }, ip },
        tx,
      );
    }
    return;
  }

  const data = d.dataResolucio ?? new Date();
  const linia = {
    concepte: 'EXTRA' as const,
    descripcio: `Devolució del dipòsit ${doc.numero.replace(/^\d{4}-/, '')}`,
    detall: [
      `Tornat el ${data.toLocaleDateString('ca-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
      d.metodeResolucio ? METODE_COBRAMENT_LABELS[d.metodeResolucio].toLowerCase() : null,
    ].filter(Boolean).join(' · '),
    // En negatiu: són diners que surten de la custòdia cap a l'hoste.
    import: -tornat,
  };

  // La devolució va al tram de l'estada on cau la data de la devolució (no al del
  // dipòsit): si es torna durant una ampliació, surt a la Facturació d'aquell tram.
  const estanciaDevolucio = await estanciaDelTram(tx, d.estanciaId, data);

  if (existent) {
    await tx.liniaFactura.deleteMany({ where: { facturaId: existent.id } });
    await tx.factura.update({
      where: { id: existent.id },
      data: { data, estanciaId: estanciaDevolucio, linies: { create: [linia] } },
    });
    return;
  }

  // Un document esborrat (soft) que encara apunti a aquest dipòsit allibera l'enllaç.
  if (d.devolucio) await tx.factura.update({ where: { id: d.devolucio.id }, data: { dipositDevolucioId: null } });
  const numero =
    (await proximNumeroFacturaContracte(tx, d.estanciaId)) || (await proximNumeroFactura(tx, data.getFullYear()));
  const factura = await tx.factura.create({
    data: {
      estanciaId: estanciaDevolucio,
      numero,
      data,
      base: 0,
      iva: 0,
      total: 0,
      estat: 'COBRADA',
      tipusDocument: 'FACTURA_SIMPLIFICADA',
      esDiposit: true,
      dipositDevolucioId: dipositId,
      linies: { create: [linia] },
    },
  });
  await audit(
    { usuariId: actor?.id ?? null, accio: 'CREACIO', entitat: 'factura', entitatId: factura.id, detall: { numero, devolucioDiposit: dipositId, import: tornat }, ip },
    tx,
  );
}

/**
 * Finalitza una estada de forma anticipada: escurça la data de sortida real,
 * marca l'estada FINALITZADA, deixa una nota interna OBJECTIVA al titular i a les
 * observacions de l'estada, i (opcionalment) registra la devolució de diners com
 * a cobrament negatiu a compte (resta de l'ingrés). Allibera l'habitació perquè
 * la disponibilitat es calcula per `dataSortida`.
 */
export async function finalitzarEstanciaAnticipada(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FinalitzarAnticipadaSchema.parse(raw);
  const est = await prisma.estancia.findFirst({
    where: { id: estanciaId, deletedAt: null },
    include: {
      habitacio: { select: { nom: true } },
      viatgers: {
        where: { esTitular: true },
        take: 1,
        select: { huesped: { select: { id: true } } },
      },
    },
  });
  if (!est) throw new Error('Estada no trobada');
  if (!est.dataEntrada) throw new Error("L'estada no té data d'entrada");
  if (input.dataSortida < est.dataEntrada) {
    throw new Error("La data de sortida no pot ser anterior a l'entrada");
  }

  const fmt = (d: Date) => d.toLocaleDateString('ca-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
  // Hora només si no és mitjanit (00:00) — l'usuari pot indicar-la opcionalment.
  const teHora = input.dataSortida.getHours() !== 0 || input.dataSortida.getMinutes() !== 0;
  const fmtDataHora = (d: Date) =>
    teHora
      ? `${fmt(d)} a les ${d.toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' })}`
      : fmt(d);
  const habNom = est.habitacio?.nom ?? null;
  const titularId = est.viatgers[0]?.huesped?.id ?? null;
  const prevista = est.dataSortida;
  const retornImport = input.retorn ? input.retornImport ?? 0 : 0;

  const nota =
    `Sortida anticipada: ha deixat ${habNom ? `l'habitació ${habNom}` : "l'allotjament"} el ${fmtDataHora(input.dataSortida)}` +
    `${prevista ? ` (sortida prevista: ${fmt(prevista)})` : ''}` +
    `${est.sortidaProbable && !est.sortidaAnticipada ? `; havia dit que marxaria el ${fmt(est.sortidaProbable)}` : ''}.` +
    `${retornImport > 0 ? ` S'han retornat ${retornImport.toFixed(2)} €.` : ' No s\'ha retornat cap import.'}`;

  await prisma.$transaction(async (tx) => {
    await tx.estancia.update({
      where: { id: estanciaId },
      data: {
        dataSortida: input.dataSortida,
        estat: 'FINALITZADA',
        sortidaAnticipada: true,
        // Guarda la sortida original només la primera vegada (per poder desfer-ho).
        ...(est.sortidaAnticipada ? {} : { dataSortidaPrevista: est.dataSortida }),
        observacions: est.observacions ? `${est.observacions}\n${nota}` : nota,
      },
    });
    if (titularId) {
      await tx.anotacioHuesped.create({
        data: {
          huespedId: titularId,
          estanciaId,
          sentit: 'NEUTRA',
          tipus: 'Sortida anticipada',
          descripcio: nota,
          privada: true,
          usuariId: actor?.id ?? null,
        },
      });
    }
    if (retornImport > 0) {
      // La devolució es data el dia del PAGAMENT original: així al balanç es
      // resta al mateix període i l'ingrés del mes reflecteix el net real
      // (el que la persona ha pagat de veritat), no el brut.
      const darrerPagament = await tx.cobrament.findFirst({
        where: { estanciaId, import: { gt: 0 } },
        orderBy: { data: 'desc' },
        select: { data: true },
      });
      await tx.cobrament.create({
        data: {
          estanciaId,
          concepte: 'ALLOTJAMENT',
          descripcio: 'Devolució per sortida anticipada',
          metode: input.retornMetode ?? 'EFECTIU',
          import: -retornImport,
          data: darrerPagament?.data ?? new Date(),
        },
      });
    }
  });

  await audit({
    usuariId: actor?.id ?? null,
    accio: 'MODIFICACIO',
    entitat: 'estancia',
    entitatId: estanciaId,
    detall: { sortidaAnticipada: true, dataSortida: input.dataSortida.toISOString(), retorn: retornImport },
    ip,
  });
  return { ok: true, retorn: retornImport };
}

/**
 * Desfà una sortida anticipada (feta per error): torna l'estada a allotjada
 * (EN_CURS), restaura la data de sortida original, i neteja el rastre que va
 * deixar la sortida anticipada — la nota interna del titular, les línies de la
 * nota a les observacions i la devolució que s'hagués registrat.
 */
export async function reactivarEstancia(
  estanciaId: string,
  actor: { id: string } | null,
  ip: string | null,
) {
  const est = await prisma.estancia.findFirst({
    where: { id: estanciaId, deletedAt: null },
    select: { id: true, sortidaAnticipada: true, dataSortidaPrevista: true, observacions: true },
  });
  if (!est) throw new Error('Estada no trobada');
  if (!est.sortidaAnticipada) throw new Error('Aquesta estada no està marcada com a sortida anticipada');

  // Treu les línies de la nota de sortida anticipada de les observacions.
  const observacionsNet =
    est.observacions
      ?.split('\n')
      .filter((l) => !l.trim().startsWith('Sortida anticipada:'))
      .join('\n')
      .trim() || null;

  await prisma.$transaction(async (tx) => {
    await tx.estancia.update({
      where: { id: estanciaId },
      data: {
        dataSortida: est.dataSortidaPrevista ?? undefined,
        estat: 'EN_CURS',
        sortidaAnticipada: false,
        dataSortidaPrevista: null,
        observacions: observacionsNet,
      },
    });
    await tx.anotacioHuesped.deleteMany({
      where: { estanciaId, tipus: 'Sortida anticipada' },
    });
    await tx.cobrament.deleteMany({
      where: { estanciaId, descripcio: 'Devolució per sortida anticipada' },
    });
  });

  await audit({
    usuariId: actor?.id ?? null,
    accio: 'MODIFICACIO',
    entitat: 'estancia',
    entitatId: estanciaId,
    detall: { reactivada: true },
    ip,
  });
  return { ok: true };
}

/**
 * Crea un rebut a partir de pagaments ja registrats de l'estada (els seleccionats):
 * les línies són aquests pagaments i s'hi assignen (facturaId). Com que ja estan
 * cobrats, queda COBRADA. Els no seleccionats es queden a compte (retornables).
 */
export async function createFacturaSeleccio(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FacturaSeleccioSchema.parse(raw);

  return prisma.$transaction(async (tx) => {
    const estancia = await tx.estancia.findUniqueOrThrow({ where: { id: estanciaId }, select: { dataEntrada: true } });
    const pagaments = await tx.cobrament.findMany({
      where: { id: { in: input.pagamentIds }, estanciaId, facturaId: null },
    });
    const fiances = input.fiancaIds.length > 0
      ? await tx.diposit.findMany({ where: { id: { in: input.fiancaIds }, estanciaId } })
      : [];

    if (pagaments.length + fiances.length === 0) throw new Error('Cap element seleccionat');

    // Data del document: la del PAGAMENT seleccionat (o la més recent si n'hi ha
    // diversos). Així un rebut d'un resident de llarga estada porta la data d'aquell
    // pagament (p. ex. la mensualitat), no la de l'entrada original. Si només hi ha
    // fiança, s'usa la seva data; en últim cas, l'entrada de l'estada.
    const totesDates: Date[] = [
      ...pagaments.map((p) => p.data),
      ...fiances.map((f) => f.data),
    ].filter((d): d is Date => !!d);
    const dataFactura =
      input.data ?? // data indicada manualment al diàleg (té prioritat)
      (totesDates.length > 0
        ? totesDates.reduce((a, b) => (a > b ? a : b))
        : estancia.dataEntrada ?? new Date());

    const esFiscal = input.tipusDocument === 'FACTURA';
    const totalPag = round2(pagaments.reduce((a, p) => a + Number(p.import), 0));
    const totalFi = round2(fiances.reduce((a, f) => a + Number(f.import), 0));
    // La fiança compta al total si és FISCAL (sempre) o si a la simplificada s'ha
    // triat "amb fiança". Si no, la fiança va a part (document "amb fiança").
    const incloureFianca = esFiscal || input.ambFianca === true;
    const total = incloureFianca ? round2(totalPag + totalFi) : totalPag;

    let numero: string;
    if (input.numero?.trim()) {
      const exist = await tx.factura.findFirst({ where: { numero: input.numero.trim() } });
      if (exist) {
        throw new Error(
          `Validación fallida: el número de factura "${input.numero.trim()}" ja existeix. Canvia'l o deixa'l buit per generar-ne un de nou.`,
        );
      }
      numero = input.numero.trim();
    } else if (esFiscal) {
      // Sèrie fiscal contínua: 01/26, 02/26…
      numero = await proximNumeroFacturaFiscal(tx, dataFactura.getFullYear());
    } else {
      // Simplificada: número basat en el contracte de l'estada (26004, 26004.1…).
      numero =
        (await proximNumeroFacturaContracte(tx, estanciaId)) ||
        (await proximNumeroFactura(tx, dataFactura.getFullYear()));
    }

    const descAllot = input.descripcioAllotjament?.trim() || CONCEPTE_LINIA_LABELS.ALLOTJAMENT;
    const factura = await tx.factura.create({
      data: {
        estanciaId,
        numero,
        data: dataFactura,
        base: total,
        iva: 0,
        total,
        estat: 'COBRADA',
        tipusDocument: input.tipusDocument ?? 'RECIBO',
        fiancaInclosa: totalFi > 0 ? incloureFianca : undefined,
        // Una sola línia d'allotjament amb el TOTAL (si s'inclou la fiança, ja hi
        // està sumada; no es fa una línia de fiança a part).
        linies:
          total > 0
            ? { create: [{ concepte: 'ALLOTJAMENT' as const, descripcio: descAllot, import: total }] }
            : undefined,
      },
    });

    await tx.cobrament.updateMany({
      where: { id: { in: pagaments.map((p) => p.id) } },
      data: { facturaId: factura.id },
    });

    if (fiances.length > 0) {
      await tx.diposit.updateMany({
        where: { id: { in: fiances.map((f) => f.id) } },
        data: { facturaId: factura.id },
      });
    }

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'CREACIO',
        entitat: 'factura',
        entitatId: factura.id,
        detall: { numero, total, pagaments: pagaments.length, fiances: fiances.length, perSeleccio: true },
        ip,
      },
      tx,
    );

    return factura;
  });
}

/** L'estada original d'un tram (puja per les ampliacions; màx. 8 nivells). */
async function arrelEstada(tx: Prisma.TransactionClient, id: string): Promise<string> {
  let actual = id;
  for (let i = 0; i < 8; i++) {
    const e = await tx.estancia.findUnique({ where: { id: actual }, select: { estanciaOrigenId: true } });
    if (!e?.estanciaOrigenId) break;
    actual = e.estanciaOrigenId;
  }
  return actual;
}

/** Els dos trams són de la mateixa estada (la mateixa o estada + ampliacions). */
async function mateixaEstada(tx: Prisma.TransactionClient, a: string, b: string): Promise<boolean> {
  return a === b || (await arrelEstada(tx, a)) === (await arrelEstada(tx, b));
}

/**
 * Crea una FACTURA RECTIFICATIVA (reducció) d'una factura simplificada anterior:
 * una nova factura simplificada amb import NEGATIU i una única línia que explica
 * el motiu ("Reducció de la factura simplificada núm. … Motiu: …"). El número va
 * a la sèrie pròpia de rectificatives (R26-001…) i queda enllaçada a l'original
 * (rectificaId). NO crea cap cobrament: la
 * devolució de diners ja s'ha registrat com a cobrament negatiu a part, així que
 * l'ingrés no es toca; aquesta factura és només el document fiscal de la reducció.
 */
export async function createFacturaRectificativa(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FacturaRectificativaSchema.parse(raw);

  return prisma.$transaction(async (tx) => {
    // La factura original pot ser d'un ALTRE tram de la mateixa estada (p. ex. es
    // rectifica la factura del contracte 26011 des de l'ampliació 26011_1).
    const original = await tx.factura.findFirst({
      where: { id: input.facturaOriginalId, deletedAt: null },
      select: { numero: true, tipusDocument: true, estanciaId: true },
    });
    if (!original || !(await mateixaEstada(tx, original.estanciaId, estanciaId))) {
      throw new Error('Validación fallida: factura original no trobada');
    }

    // Data d'expedició: el dia que es fa la rectificativa (no la d'entrada de
    // l'estada, que la podia fer caure en un trimestre anterior).
    const dataFactura = input.data ?? new Date();

    // Import negatiu (reducció) i text del motiu.
    const imp = -Math.abs(round2(input.import));
    const motiu = input.motiu?.trim() || 'reducció de l’estada';
    const tipusOriginal = original.tipusDocument === 'FACTURA' ? 'factura' : 'factura simplificada';
    const descripcio = `Reducció de la ${tipusOriginal} núm. ${original.numero}. Motiu: ${motiu}`;

    // Número: el següent de la sèrie de rectificatives de l'any (R26-001…). Es
    // pot forçar amb input.numero.
    let numero: string;
    if (input.numero?.trim()) {
      const exist = await tx.factura.findFirst({ where: { numero: input.numero.trim() } });
      if (exist) {
        throw new Error(
          `Validación fallida: el número de factura "${input.numero.trim()}" ja existeix. Canvia'l o deixa'l buit per generar-ne un de nou.`,
        );
      }
      numero = input.numero.trim();
    } else {
      numero = await proximNumeroRectificativa(tx, dataFactura.getFullYear());
    }

    const factura = await tx.factura.create({
      data: {
        estanciaId,
        numero,
        data: dataFactura,
        base: imp,
        iva: 0,
        total: imp,
        estat: 'COBRADA',
        tipusDocument: 'FACTURA_SIMPLIFICADA',
        rectificaId: input.facturaOriginalId,
        linies: { create: [{ concepte: 'ALLOTJAMENT' as const, descripcio, import: imp }] },
      },
    });

    // Vincula les devolucions (cobraments negatius, encara sense factura) que
    // aquesta rectificativa cobreix: així deixen de sortir com "a compte sense
    // factura" al panell de pagaments, ja que ara les representa aquest document.
    if (input.cobramentIds.length > 0) {
      await tx.cobrament.updateMany({
        where: { id: { in: input.cobramentIds }, estanciaId, facturaId: null, import: { lt: 0 } },
        data: { facturaId: factura.id },
      });
    }

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'CREACIO',
        entitat: 'factura',
        entitatId: factura.id,
        detall: { numero, total: imp, rectificaNumero: original.numero, rectificativa: true, cobraments: input.cobramentIds.length },
        ip,
      },
      tx,
    );

    return factura;
  });
}

/**
 * Crea ALHORA una factura FISCAL (va a Veri*Factu) i una SIMPLIFICADA (còpia pel
 * client, NO va a Veri*Factu), amb el MATEIX import (inclou la fiança). Els
 * pagaments/fiances només es vinculen a la fiscal; l'ingrés es compta un sol cop
 * (els ingressos surten dels cobraments, no de les factures).
 */
export async function createFacturaDupla(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FacturaSeleccioSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const estancia = await tx.estancia.findUniqueOrThrow({ where: { id: estanciaId }, select: { dataEntrada: true } });
    const pagaments = await tx.cobrament.findMany({
      where: { id: { in: input.pagamentIds }, estanciaId, facturaId: null },
    });
    const fiances = input.fiancaIds.length > 0
      ? await tx.diposit.findMany({ where: { id: { in: input.fiancaIds }, estanciaId } })
      : [];
    if (pagaments.length + fiances.length === 0) throw new Error('Cap element seleccionat');

    const total = round2(
      pagaments.reduce((a, p) => a + Number(p.import), 0) +
      fiances.reduce((a, f) => a + Number(f.import), 0),
    );
    const teFianca = fiances.length > 0;
    const descAllot = input.descripcioAllotjament?.trim() || CONCEPTE_LINIA_LABELS.ALLOTJAMENT;
    // Data del document: la del PAGAMENT seleccionat (o la més recent si n'hi ha
    // diversos), igual que la factura normal. Si només hi ha fiança, la seva data;
    // en últim cas, l'entrada de l'estada.
    const totesDates: Date[] = [
      ...pagaments.map((p) => p.data),
      ...fiances.map((f) => f.data),
    ].filter((d): d is Date => !!d);
    const dataFactura =
      input.data ?? // data indicada manualment al diàleg (té prioritat)
      (totesDates.length > 0
        ? totesDates.reduce((a, b) => (a > b ? a : b))
        : estancia.dataEntrada ?? new Date());
    const year = dataFactura.getFullYear();
    const liniaData = () =>
      total > 0
        ? { create: [{ concepte: 'ALLOTJAMENT' as const, descripcio: descAllot, import: total }] }
        : undefined;

    const numFiscal = await proximNumeroFacturaFiscal(tx, year);
    const fiscal = await tx.factura.create({
      data: {
        estanciaId, numero: numFiscal, data: dataFactura, base: total, iva: 0, total,
        estat: 'COBRADA', tipusDocument: 'FACTURA',
        fiancaInclosa: teFianca ? true : undefined, linies: liniaData(),
      },
    });

    const numSimple =
      (await proximNumeroFacturaContracte(tx, estanciaId)) || (await proximNumeroFactura(tx, year));
    const simple = await tx.factura.create({
      data: {
        estanciaId, numero: numSimple, data: dataFactura, base: total, iva: 0, total,
        estat: 'COBRADA', tipusDocument: 'FACTURA_SIMPLIFICADA',
        // La simplificada apunta a la fiscal: al Llibre d'IVA surten en UNA fila
        // (la fiscal no compta a part) i no es duplica la base ni l'IVA.
        facturaFiscalId: fiscal.id,
        fiancaInclosa: teFianca ? true : undefined, linies: liniaData(),
      },
    });

    // Vincle només a la fiscal (l'oficial): l'ingrés no es duplica.
    if (pagaments.length > 0) {
      await tx.cobrament.updateMany({ where: { id: { in: pagaments.map((p) => p.id) } }, data: { facturaId: fiscal.id } });
    }
    if (fiances.length > 0) {
      await tx.diposit.updateMany({ where: { id: { in: fiances.map((f) => f.id) } }, data: { facturaId: fiscal.id } });
    }

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'CREACIO',
        entitat: 'factura',
        entitatId: fiscal.id,
        detall: { fiscal: fiscal.numero, simple: simple.numero, total, dupla: true },
        ip,
      },
      tx,
    );

    return { fiscal, simple };
  });
}

/**
 * Crea una factura FISCAL a partir d'una o més factures SIMPLIFICADES existents
 * (l'hoste ha demanat factura fiscal). La fiscal agrupa l'import de les
 * simplificades i cada simplificada hi queda VINCULADA (facturaFiscalId). Les
 * simplificades es conserven; al Llibre d'IVA surten en la mateixa fila que la
 * fiscal (a la columna "F.") i NO es duplica la base ni l'IVA. No toca els
 * pagaments/fiances (segueixen vinculats a les simplificades).
 */
export async function createFacturaFiscalDeSimples(
  estanciaId: string,
  raw: unknown,
  actor: { id: string } | null,
  ip: string | null,
) {
  const input = FacturaFiscalDeSimplesSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const simples = await tx.factura.findMany({
      where: { id: { in: input.simplesIds }, deletedAt: null, tipusDocument: 'FACTURA_SIMPLIFICADA' },
      select: { id: true, total: true, data: true, facturaFiscalId: true },
    });
    if (simples.length === 0) throw new Error('Validación fallida: cap factura simplificada vàlida seleccionada');
    if (simples.some((s) => s.facturaFiscalId)) {
      throw new Error('Validación fallida: alguna de les simplificades ja té una factura fiscal vinculada');
    }

    const total = round2(simples.reduce((a, s) => a + Number(s.total), 0));
    const dates = simples.map((s) => s.data).filter((d): d is Date => !!d);
    const dataFactura =
      input.data ?? (dates.length > 0 ? dates.reduce((a, b) => (a > b ? a : b)) : new Date());
    const year = dataFactura.getFullYear();

    let numero: string;
    if (input.numero?.trim()) {
      const exist = await tx.factura.findFirst({ where: { numero: input.numero.trim() } });
      if (exist) {
        throw new Error(`Validación fallida: el número "${input.numero.trim()}" ja existeix. Tria'n un altre.`);
      }
      numero = input.numero.trim();
    } else {
      numero = await proximNumeroFacturaFiscal(tx, year);
    }

    const descAllot = input.descripcioAllotjament?.trim() || CONCEPTE_LINIA_LABELS.ALLOTJAMENT;
    const fiscal = await tx.factura.create({
      data: {
        estanciaId,
        numero,
        data: dataFactura,
        base: total,
        iva: 0,
        total,
        estat: 'COBRADA',
        tipusDocument: 'FACTURA',
        linies:
          total !== 0
            ? { create: [{ concepte: 'ALLOTJAMENT' as const, descripcio: descAllot, import: total }] }
            : undefined,
      },
    });

    // Vincula les simplificades a la nova fiscal (es conserven com a document).
    await tx.factura.updateMany({
      where: { id: { in: simples.map((s) => s.id) } },
      data: { facturaFiscalId: fiscal.id },
    });

    await audit(
      {
        usuariId: actor?.id ?? null,
        accio: 'CREACIO',
        entitat: 'factura',
        entitatId: fiscal.id,
        detall: { fiscalDeSimples: simples.map((s) => s.id), numero, total },
        ip,
      },
      tx,
    );

    return fiscal;
  });
}
