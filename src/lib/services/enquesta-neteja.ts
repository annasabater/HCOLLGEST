/**
 * Enquesta de neteja: es crea en enviar-la (Neteja → Full del dia o fitxa de
 * l'estada), l'hoste respon des de hostalcoll.com/neteja.html amb el codi de
 * l'enllaç, i la resposta surt a «Valoracions» (pestanya Neteja) i al pop-up.
 * Mai es posa el telèfon ni el text a l'auditoria.
 */
import 'server-only';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db';
import { audit } from '../audit';
import { diaMadrid } from '../recordatoris';
import { avisAlMoment } from '../push';
import { idiomaEnquesta, nomDePila, textEnquestaNeteja, urlEnquestaNeteja } from '../enquesta-neteja';
import { habitacioEnData, SELECT_CANVIS } from '../habitacio-trams';
import { nomPropi } from '../nom-propi';

type Actor = { id: string } | null;

/** Error amb missatge per a la persona (les rutes el tornen com a 400). */
export class EnquestaError extends Error {}

const DIA = 86_400_000;
const ALFABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Codi aleatori de 12 caràcters (sense lletres que es confonen). */
function nouCodi(): string {
  const bytes = randomBytes(12);
  return Array.from(bytes, (b) => ALFABET[b % ALFABET.length]).join('');
}

export interface HosteEnquesta {
  estanciaId: string;
  nom: string;
  telefon: string | null;
  idioma: string;
  habitacio: string | null;
}

export interface EnquestaVista {
  id: string;
  enviadaAt: string;
  puntuacio: number | null;
  comentari: string | null;
  respostaAt: string | null;
  habitacio: string | null;
  treballador: string | null;
  dataNeteja: string | null;
}

const vistaEnquesta = (e: {
  id: string;
  enviadaAt: Date;
  puntuacio: number | null;
  comentari: string | null;
  respostaAt: Date | null;
  habitacio: string | null;
  treballador: string | null;
  dataNeteja: Date | null;
}): EnquestaVista => ({
  id: e.id,
  enviadaAt: e.enviadaAt.toISOString(),
  puntuacio: e.puntuacio,
  comentari: e.comentari,
  respostaAt: e.respostaAt?.toISOString() ?? null,
  habitacio: e.habitacio,
  treballador: e.treballador,
  dataNeteja: e.dataNeteja ? diaMadrid(e.dataNeteja) : null,
});

const ESTADA_SELECT = {
  id: true,
  idioma: true,
  habitacio: { select: { nom: true } },
  viatgers: {
    orderBy: { esTitular: 'desc' as const },
    select: { esTitular: true, huesped: { select: { nom: true, telefon: true } } },
  },
};

function hosteDe(e: {
  id: string;
  idioma: string | null;
  habitacio: { nom: string } | null;
  viatgers: { esTitular: boolean; huesped: { nom: string; telefon: string | null } }[];
}): HosteEnquesta {
  // El titular; si no té telèfon, el primer que en tingui.
  const titular = e.viatgers[0]?.huesped;
  const ambTel = e.viatgers.find((v) => v.huesped.telefon)?.huesped;
  const qui = titular?.telefon ? titular : (ambTel ?? titular);
  return {
    estanciaId: e.id,
    nom: qui?.nom ?? '',
    telefon: qui?.telefon ?? null,
    idioma: idiomaEnquesta(e.idioma),
    habitacio: e.habitacio?.nom ?? null,
  };
}

/** L'estada que ocupa l'habitació de la tasca aquell dia (no la que en surt). */
async function estadaDeTasca(tascaId: string) {
  const t = await prisma.tascaNeteja.findUnique({
    where: { id: tascaId },
    select: { id: true, data: true, habitacioId: true, vinculadaSortidaId: true, treballador: { select: { nom: true } }, habitacio: { select: { nom: true } } },
  });
  if (!t) throw new EnquestaError('Tasca no trobada');
  if (!t.habitacioId) return { tasca: t, estada: null };
  const dia = diaMadrid(t.data);
  const candidates = await prisma.estancia.findMany({
    where: {
      deletedAt: null,
      estat: { not: 'CANCELLADA' },
      habitacioId: t.habitacioId,
      dataEntrada: { lte: new Date(t.data.getTime() + DIA) },
      dataSortida: { gte: new Date(t.data.getTime() - DIA) },
    },
    select: { ...ESTADA_SELECT, dataEntrada: true, dataSortida: true },
  });
  // Hi és aquell dia i NO marxa aquell dia (la neteja de sortida és per al següent).
  const estada =
    candidates.find((e) => e.dataEntrada && e.dataSortida && diaMadrid(e.dataEntrada) <= dia && diaMadrid(e.dataSortida) > dia) ?? null;
  return { tasca: t, estada };
}

/** Estat per a una tasca de neteja: l'hoste (si n'hi ha) i les enquestes enviades. */
export async function estatPerTasca(tascaId: string) {
  const { estada } = await estadaDeTasca(tascaId);
  const [deTasca, darrera] = await Promise.all([
    prisma.enquestaNeteja.findMany({ where: { tascaNetejaId: tascaId, deletedAt: null }, orderBy: { enviadaAt: 'desc' } }),
    estada
      ? prisma.enquestaNeteja.findFirst({ where: { estanciaId: estada.id, deletedAt: null }, orderBy: { enviadaAt: 'desc' } })
      : null,
  ]);
  return {
    hoste: estada ? hosteDe(estada) : null,
    enquestes: deTasca.map(vistaEnquesta),
    darrera: darrera ? vistaEnquesta(darrera) : null,
  };
}

/** Estat per a una estada (fitxa): l'hoste i l'última enquesta. */
export async function estatPerEstada(estanciaId: string) {
  const e = await prisma.estancia.findFirst({ where: { id: estanciaId, deletedAt: null }, select: ESTADA_SELECT });
  if (!e) throw new EnquestaError('Estada no trobada');
  const darrera = await prisma.enquestaNeteja.findFirst({ where: { estanciaId, deletedAt: null }, orderBy: { enviadaAt: 'desc' } });
  return { hoste: hosteDe(e), enquestes: [] as EnquestaVista[], darrera: darrera ? vistaEnquesta(darrera) : null };
}

const CreaSchema = z
  .object({
    tascaNetejaId: z.string().min(1).optional(),
    estanciaId: z.string().min(1).optional(),
    /** «Recordar-li la mateixa»: torna l'enllaç d'aquesta enquesta, sense crear-ne cap. */
    reutilitzaId: z.string().min(1).optional(),
  })
  .refine((v) => v.tascaNetejaId || v.estanciaId || v.reutilitzaId, 'Falta la neteja o l’estada');

/**
 * Crea l'enquesta (o reutilitza'n una) i torna l'enllaç i el text per al WhatsApp.
 * Des de la fitxa (sense tasca), s'enllaça amb l'última neteja feta de l'habitació
 * dels últims 7 dies, si n'hi ha (per saber qui la va fer).
 */
export async function creaEnquesta(raw: unknown, actor: Actor, ip: string | null) {
  const v = CreaSchema.parse(raw);

  if (v.reutilitzaId) {
    const e = await prisma.enquestaNeteja.findFirst({
      where: { id: v.reutilitzaId, deletedAt: null },
      include: { estancia: { select: ESTADA_SELECT } },
    });
    if (!e) throw new EnquestaError('Aquesta enquesta ja no existeix');
    const h = hosteDe(e.estancia);
    const url = urlEnquestaNeteja(e.codi, e.idioma ?? h.idioma);
    await audit({ usuariId: actor?.id ?? null, accio: 'ENVIAMENT', entitat: 'enquesta_neteja', entitatId: e.id, detall: { recordatori: true }, ip });
    return { id: e.id, url, text: textEnquestaNeteja(e.idioma ?? h.idioma, h.nom, url), telefon: h.telefon, nomHoste: nomDePila(h.nom) };
  }

  let estadaId: string;
  let tasca: { id: string; data: Date; treballador: { nom: string } | null; habitacio: { nom: string } | null } | null = null;
  if (v.tascaNetejaId) {
    const r = await estadaDeTasca(v.tascaNetejaId);
    if (!r.estada) throw new EnquestaError('Aquell dia no hi ha cap hoste a l’habitació');
    estadaId = r.estada.id;
    tasca = r.tasca;
  } else {
    estadaId = v.estanciaId!;
    const e = await prisma.estancia.findFirst({ where: { id: estadaId, deletedAt: null }, select: { habitacioId: true } });
    if (!e) throw new EnquestaError('Estada no trobada');
    if (e.habitacioId) {
      tasca = await prisma.tascaNeteja.findFirst({
        where: { habitacioId: e.habitacioId, estat: 'FETA', data: { gte: new Date(Date.now() - 7 * DIA) } },
        orderBy: { data: 'desc' },
        select: { id: true, data: true, treballador: { select: { nom: true } }, habitacio: { select: { nom: true } } },
      });
    }
  }

  const estada = await prisma.estancia.findUniqueOrThrow({ where: { id: estadaId }, select: ESTADA_SELECT });
  const h = hosteDe(estada);
  const e = await prisma.enquestaNeteja.create({
    data: {
      codi: nouCodi(),
      estanciaId: estadaId,
      tascaNetejaId: tasca?.id ?? null,
      habitacio: tasca?.habitacio?.nom ?? h.habitacio,
      treballador: tasca?.treballador?.nom ?? null,
      dataNeteja: tasca?.data ?? null,
      nom: nomDePila(h.nom) || null,
      idioma: h.idioma,
    },
  });
  await audit({ usuariId: actor?.id ?? null, accio: 'CREACIO', entitat: 'enquesta_neteja', entitatId: e.id, detall: { estanciaId: estadaId, tascaNetejaId: tasca?.id ?? null }, ip });
  const url = urlEnquestaNeteja(e.codi, h.idioma);
  return { id: e.id, url, text: textEnquestaNeteja(h.idioma, h.nom, url), telefon: h.telefon, nomHoste: nomDePila(h.nom) };
}

// ── Pàgina pública (hostalcoll.com/neteja.html) ─────────────────────────────

const CODI = z.string().regex(/^[A-Za-z0-9]{8,32}$/);

/** El que veu l'hoste: només el nom de pila, l'habitació i la seva resposta (si n'hi ha). */
export async function enquestaPublica(codi: string) {
  if (!CODI.safeParse(codi).success) return null;
  const e = await prisma.enquestaNeteja.findFirst({ where: { codi, deletedAt: null } });
  if (!e) return null;
  return { nom: e.nom, habitacio: e.habitacio, idioma: e.idioma, puntuacio: e.puntuacio, comentari: e.comentari };
}

export const RespostaSchema = z.object({
  puntuacio: z.coerce.number().int().min(1).max(5),
  comentari: z.string().trim().max(1000).optional().nullable(),
  idioma: z.enum(['ca', 'es', 'en', 'fr']).optional(),
});

/** Desa (o canvia) la resposta de l'hoste i avisa al mòbil. */
export async function respon(codi: string, raw: unknown): Promise<boolean> {
  if (!CODI.safeParse(codi).success) return false;
  const v = RespostaSchema.parse(raw);
  const e = await prisma.enquestaNeteja.findFirst({ where: { codi, deletedAt: null } });
  if (!e) return false;
  await prisma.enquestaNeteja.update({
    where: { id: e.id },
    data: { puntuacio: v.puntuacio, comentari: v.comentari || null, respostaAt: new Date(), vista: false, ...(v.idioma ? { idioma: v.idioma } : {}) },
  });
  await audit({ usuariId: null, accio: 'MODIFICACIO', entitat: 'enquesta_neteja', entitatId: e.id, detall: { resposta: v.puntuacio, canvi: e.respostaAt != null } });
  await avisAlMoment({
    title: `Neteja · ${v.puntuacio}/5`,
    body: [`Hab. ${e.habitacio ?? '?'}`, v.comentari].filter(Boolean).join(': ').slice(0, 160),
    url: '/valoracions?tab=neteja',
    tag: `enquesta-neteja-${e.id}`,
  });
  return true;
}

// ── Neteja → pestanya «Enquestes» ───────────────────────────────────────────

export interface HosteAra {
  estanciaId: string;
  habitacio: string | null;
  nom: string;
  /** Última neteja feta de la seva habitació (últims 7 dies). */
  neteja: { data: string; treballador: string | null } | null;
}

export interface EnquestaEnviada extends EnquestaVista {
  estanciaId: string;
  hoste: string;
}

/**
 * Tot el que cal per a la pestanya «Enquestes»: els hostes que hi són ara (amb
 * l'habitació d'avui, tenint en compte els canvis d'habitació) i totes les enviades.
 */
export async function panellEnquestes() {
  const ara = new Date();
  const avui = diaMadrid(ara);
  const [estades, habitacions, enviades, mitjana] = await Promise.all([
    prisma.estancia.findMany({
      where: {
        deletedAt: null,
        estat: { in: ['RESERVA', 'EN_CURS'] },
        dataEntrada: { lte: new Date(ara.getTime() + DIA) },
        dataSortida: { gte: new Date(ara.getTime() - DIA) },
      },
      select: {
        id: true,
        habitacioId: true,
        dataEntrada: true,
        dataSortida: true,
        ...SELECT_CANVIS,
        viatgers: {
          orderBy: { esTitular: 'desc' },
          take: 1,
          select: { huesped: { select: { nom: true, cognom1: true } } },
        },
      },
    }),
    prisma.habitacio.findMany({ select: { id: true, nom: true } }),
    prisma.enquestaNeteja.findMany({
      where: { deletedAt: null },
      orderBy: { enviadaAt: 'desc' },
      take: 200,
      include: {
        estancia: {
          select: { viatgers: { orderBy: { esTitular: 'desc' }, take: 1, select: { huesped: { select: { nom: true, cognom1: true } } } } },
        },
      },
    }),
    prisma.enquestaNeteja.aggregate({
      where: { deletedAt: null, respostaAt: { not: null } },
      _avg: { puntuacio: true },
      _count: { puntuacio: true },
    }),
  ]);

  const nomHab = new Map(habitacions.map((h) => [h.id, h.nom]));
  // Hi són avui i no marxen avui.
  const presents = estades
    .filter((e) => e.dataEntrada && e.dataSortida && diaMadrid(e.dataEntrada) <= avui && diaMadrid(e.dataSortida) > avui)
    .map((e) => ({ e, habId: habitacioEnData(e, ara) }));

  const habIds = [...new Set(presents.map((p) => p.habId).filter((x): x is string => !!x))];
  const neteges = habIds.length
    ? await prisma.tascaNeteja.findMany({
        where: { habitacioId: { in: habIds }, estat: 'FETA', data: { gte: new Date(ara.getTime() - 7 * DIA) } },
        orderBy: { data: 'desc' },
        select: { habitacioId: true, data: true, treballador: { select: { nom: true } } },
      })
    : [];
  const darreraNeteja = new Map<string, (typeof neteges)[number]>();
  for (const t of neteges) if (t.habitacioId && !darreraNeteja.has(t.habitacioId)) darreraNeteja.set(t.habitacioId, t);

  const nomHoste = (v: { huesped: { nom: string; cognom1: string | null } }[]) => {
    const h = v[0]?.huesped;
    return h ? nomPropi([h.nom, h.cognom1].filter(Boolean).join(' ')) : 'Hoste';
  };

  const hostes: HosteAra[] = presents
    .map(({ e, habId }) => {
      const t = habId ? darreraNeteja.get(habId) : undefined;
      return {
        estanciaId: e.id,
        habitacio: habId ? (nomHab.get(habId) ?? null) : null,
        nom: nomHoste(e.viatgers),
        neteja: t ? { data: diaMadrid(t.data), treballador: t.treballador?.nom ?? null } : null,
      };
    })
    .sort((a, b) => (a.habitacio ?? '').localeCompare(b.habitacio ?? '', 'ca', { numeric: true }));

  return {
    hostes,
    enviades: enviades.map(
      (e): EnquestaEnviada => ({ ...vistaEnquesta(e), estanciaId: e.estanciaId, hoste: nomHoste(e.estancia.viatgers) }),
    ),
    mitjana: mitjana._avg.puntuacio,
    respostes: mitjana._count.puntuacio,
  };
}

// ── Valoracions i pop-up ─────────────────────────────────────────────────────

/** Respostes rebudes (les més noves primer), per a «Valoracions» → Neteja. */
export async function respostesNeteja(take = 200) {
  return prisma.enquestaNeteja.findMany({
    where: { deletedAt: null, respostaAt: { not: null } },
    orderBy: { respostaAt: 'desc' },
    take,
    include: {
      estancia: {
        select: {
          id: true,
          numContracte: true,
          anyContracte: true,
          viatgers: { where: { esTitular: true }, take: 1, select: { huesped: { select: { id: true, nom: true, cognom1: true } } } },
        },
      },
    },
  });
}

export async function marcaVistes(ids: string[], actor: Actor, ip: string | null) {
  const r = await prisma.enquestaNeteja.updateMany({ where: { id: { in: ids }, vista: false }, data: { vista: true } });
  await audit({ usuariId: actor?.id ?? null, accio: 'MODIFICACIO', entitat: 'enquesta_neteja', detall: { vistes: r.count }, ip });
  return r.count;
}
