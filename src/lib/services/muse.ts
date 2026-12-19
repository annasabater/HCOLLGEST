/**
 * Dades de l'àrea de Muse (compte ASSISTENT): recordatoris i calculadora.
 *
 * Tot passa pel servidor ja NET: mai hi surt cap cognom, document, telèfon,
 * correu, número de contracte ni import. Dels hostes, com a molt el nom de pila
 * (només si l'interruptor de /config ho permet). Els recordatoris lligats a una
 * estada són només de lectura per a Muse (en marcar-los fets es poden apuntar
 * pagaments o la pròrroga de l'estada, i això no ho ha de tocar).
 */
import 'server-only';
import { z } from 'zod';
import { prisma } from '../db';
import { nomPilaMuse, titolMuse } from '../auth/assistent';
import {
  ACCIO_RECORDATORI_LABELS,
  UNITATS_REPETICIO,
  diaMadrid,
  textDiesAbans,
  textRepeticio,
  tocaAra,
  type AccioRecordatori,
} from '../recordatoris';
import { accioRecordatori, avancaRepeticions, creaRecordatori, editaRecordatori } from './recordatoris';

type Actor = { id: string };

const deData = (d: Date) => d.toISOString().slice(0, 10);

/** Només el que es pot ensenyar: sense cognoms (ni tan sols es llegeixen de la BD). */
const SELECT_MUSE = {
  id: true,
  titol: true,
  notes: true,
  tipus: true,
  data: true,
  hora: true,
  repeticioCada: true,
  repeticioUnitat: true,
  diesAbans: true,
  whatsapp: true,
  calendari: true,
  fix: true,
  ajornatFins: true,
  fetAt: true,
  estanciaId: true,
  accio: true,
  estancia: {
    select: {
      dataSortida: true,
      habitacio: { select: { nom: true } },
      viatgers: { where: { esTitular: true }, take: 1, select: { huesped: { select: { nom: true } } } },
    },
  },
} as const;

const pendentsMuse = () =>
  prisma.recordatori.findMany({ where: { deletedAt: null, fetAt: null }, orderBy: { data: 'asc' }, take: 300, select: SELECT_MUSE });
const fetsMuse = () =>
  prisma.recordatori.findMany({ where: { deletedAt: null, fetAt: { not: null } }, orderBy: { fetAt: 'desc' }, take: 30, select: SELECT_MUSE });

type FilaMuse = Awaited<ReturnType<typeof pendentsMuse>>[number];

export interface RecordatoriMuse {
  id: string;
  /** «[Nom · ]Hab. X · títol» si és d'una estada; si no, el títol. */
  titol: string;
  /** Les notes només dels que no són d'una estada. */
  notes: string | null;
  data: string;
  hora: string | null;
  repeticioCada: number | null;
  repeticioUnitat: string | null;
  repeticio: string;
  diesAbans: number[];
  avisos: string;
  ajornatFins: string | null;
  fet: boolean;
  tocaAra: boolean;
  /** És d'una estada: només es pot veure. */
  lligat: boolean;
  /** Què s'ha de fer (si és d'una estada): «M'ha de pagar»… */
  queFer: string | null;
  /** Fins quan és l'estada (si n'és). */
  estadaFins: string | null;
}

function vistaMuse(r: FilaMuse, nomPila: boolean, avui: string): RecordatoriMuse {
  const e = r.estancia;
  const lligat = !!r.estanciaId;
  const nom = lligat && nomPila ? nomPilaMuse(e?.viatgers[0]?.huesped.nom) : null;
  const data = deData(r.data);
  const ajornatFins = r.ajornatFins ? deData(r.ajornatFins) : null;
  return {
    id: r.id,
    titol: lligat ? titolMuse(r.titol, e?.habitacio?.nom ?? null, nom) : r.titol,
    notes: lligat ? null : r.notes,
    data,
    hora: r.hora,
    repeticioCada: r.repeticioCada,
    repeticioUnitat: r.repeticioUnitat,
    repeticio: textRepeticio(r.repeticioCada, r.repeticioUnitat),
    diesAbans: r.diesAbans,
    avisos: textDiesAbans(r.diesAbans),
    ajornatFins,
    fet: !!r.fetAt,
    tocaAra: tocaAra({ data, diesAbans: r.diesAbans, whatsapp: r.whatsapp, ajornatFins, fet: !!r.fetAt }, avui),
    lligat,
    queFer: lligat && r.accio ? (ACCIO_RECORDATORI_LABELS[r.accio as AccioRecordatori] ?? null) : null,
    estadaFins: lligat && e?.dataSortida ? diaMadrid(e.dataSortida) : null,
  };
}

export async function llistaRecordatorisMuse(nomPila: boolean) {
  const avui = diaMadrid();
  await avancaRepeticions(avui);
  const [pendents, fets] = await Promise.all([pendentsMuse(), fetsMuse()]);
  return {
    avui,
    pendents: pendents.map((r) => vistaMuse(r, nomPila, avui)),
    fets: fets.map((r) => vistaMuse(r, nomPila, avui)),
  };
}

/** El que Muse pot escriure d'un recordatori (res d'estades, accions ni imports). */
export const RecordatoriMuseSchema = z
  .object({
    titol: z.string().trim().min(1, 'Posa què s’ha de recordar').max(200),
    notes: z.string().trim().max(2000).nullish(),
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no vàlida'),
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora no vàlida').nullish(),
    repeticioCada: z.number().int().min(1).max(120).nullish(),
    repeticioUnitat: z.enum(UNITATS_REPETICIO).nullish(),
    diesAbans: z.array(z.number().int().min(0).max(365)).max(8).default([1]),
  })
  .strict();

/** Accions de Muse: només «Fet» i «Recorda-m'ho en X dies». */
export const AccioMuseSchema = z.discriminatedUnion('accio', [
  z.object({ accio: z.literal('FET') }).strict(),
  z.object({ accio: z.literal('AJORNA'), dies: z.number().int().min(1).max(30) }).strict(),
]);

export class ProhibitMuse extends Error {}

/** El recordatori existeix, no està esborrat i NO és d'una estada (si no, Muse no el toca). */
async function editablePerMuse(id: string) {
  const r = await prisma.recordatori.findFirst({ where: { id, deletedAt: null } });
  if (!r) throw new ProhibitMuse('Aquest recordatori no existeix');
  if (r.estanciaId || r.pagamentPrevistId) throw new ProhibitMuse('Aquest recordatori és d’una estada: només el pots veure.');
  return r;
}

export async function creaRecordatoriMuse(raw: unknown, actor: Actor, ip: string | null) {
  const v = RecordatoriMuseSchema.parse(raw);
  await creaRecordatori({ ...v, tipus: 'ALTRES', estanciaId: null, accio: null, import: null }, actor, ip);
  return { ok: true };
}

export async function editaRecordatoriMuse(id: string, raw: unknown, actor: Actor, ip: string | null) {
  const abans = await editablePerMuse(id);
  const v = RecordatoriMuseSchema.parse(raw);
  // El que Muse no veu (tipus, WhatsApp, Calendar, fix) es queda com estava.
  await editaRecordatori(
    id,
    { ...v, tipus: abans.tipus, whatsapp: abans.whatsapp, calendari: abans.calendari, fix: abans.fix, estanciaId: null, accio: null, import: null },
    actor,
    ip,
  );
  return { ok: true };
}

export async function accioRecordatoriMuse(id: string, raw: unknown, actor: Actor, ip: string | null) {
  await editablePerMuse(id);
  const a = AccioMuseSchema.parse(raw);
  await accioRecordatori(id, a, actor, ip);
  return { ok: true };
}
