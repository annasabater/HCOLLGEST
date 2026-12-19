/**
 * Pantalles de NOMÉS LECTURA del compte de Muse: Balanç (totals), Calendari,
 * Neteja, Ocupació i Estades en curs.
 *
 * Regla: cada funció copia a mà NOMÉS els camps permesos (llista blanca). Mai hi
 * surten cognoms, documents, telèfons, correus, números de contracte, qui neteja
 * ni el que cobra cada treballadora, ni textos lliures que puguin portar noms
 * (notes de la pròrroga, conceptes). Dels hostes, com a molt el nom de pila, i
 * només si l'interruptor de /config ho permet.
 */
import 'server-only';
import { prisma } from '../db';
import { nomPilaMuse } from '../auth/assistent';
import { diaMadrid } from '../recordatoris';
import { SELECT_CANVIS, tramsSolapats, whereTocaHabitacio } from '../habitacio-trams';
import { occurrencesInRange } from './serveis-recurrents';
import type { FrequenciaServeiValue } from '../validation/servei';
import { getBalanc, getBalancDetall, type CriteriBalanc } from './dashboard';
import { getEstadesEnCurs } from './prorrogues';

const r2 = (n: number) => Math.round(n * 100) / 100;
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

/** El titular (només el nom; el cognom no es llegeix mai). */
const TITULAR_NOM = { viatgers: { where: { esTitular: true }, take: 1, select: { huesped: { select: { nom: true } } } } } as const;
const nomDe = (e: { viatgers: { huesped: { nom: string } }[] }, nomPila: boolean) =>
  nomPila ? nomPilaMuse(e.viatgers[0]?.huesped.nom) : null;

// ── Balanç (només totals) ────────────────────────────────────────────────────

export async function balancMuse(start: Date, end: Date, criteri: CriteriBalanc) {
  const b = await getBalancDetall(start, end, { criteri });
  return {
    criteri,
    ingressos: b.ingressos,
    retencions: b.retencions,
    despeses: b.despeses,
    despesesFianca: b.despesesFianca,
    personal: b.personal,
    benefici: b.benefici,
    ingressosPerMetode: Object.fromEntries(Object.entries(b.ingressosPerMetode).map(([k, v]) => [k, r2(v)])),
    despesesPerCategoria: b.despesesPerCategoria.map((d) => ({ categoria: d.categoria, import: r2(d.import) })),
    indicadors: {
      ocupacio: b.indicadors.ocupacio,
      nitsOcupades: b.indicadors.nitsOcupades,
      nitsDisponibles: b.indicadors.nitsDisponibles,
      preuMitjaNit: b.indicadors.preuMitjaNit,
      costPerNit: b.indicadors.costPerNit,
      beneficiPerNit: b.indicadors.beneficiPerNit,
      duradaMitjana: b.indicadors.duradaMitjana,
    },
  };
}

/** Totals mes a mes d'un any (gener–desembre). */
export async function mesosMuse(any: number, criteri: CriteriBalanc) {
  const mesos = [];
  for (let m = 0; m < 12; m++) {
    const b = await getBalanc(new Date(any, m, 1), new Date(any, m + 1, 0, 23, 59, 59, 999), { criteri });
    mesos.push({ mes: m + 1, ingressos: b.ingressos, despeses: b.despeses, personal: b.personal, benefici: b.benefici, retencions: b.retencions });
  }
  return mesos;
}

// ── Calendari i neteja ───────────────────────────────────────────────────────

export async function calendariMuse(desde: string, fins: string, nomPila: boolean) {
  const range = { gte: new Date(desde), lte: new Date(fins) };
  const selEstada = {
    id: true,
    dataEntrada: true,
    dataSortida: true,
    sortidaProbable: true,
    sortidaAnticipada: true,
    dataSortidaPrevista: true,
    habitacio: { select: { nom: true } },
    ...TITULAR_NOM,
  } as const;
  const [entrades, sortides, tasques, serveisActius, plansRaw, notesRaw] = await Promise.all([
    prisma.estancia.findMany({
      where: { deletedAt: null, estat: { not: 'CANCELLADA' }, dataEntrada: range },
      select: selEstada,
      orderBy: { dataEntrada: 'asc' },
    }),
    prisma.estancia.findMany({
      where: {
        deletedAt: null,
        estat: { not: 'CANCELLADA' },
        OR: [{ dataSortida: range }, { sortidaProbable: range, sortidaAnticipada: false }],
      },
      select: selEstada,
      orderBy: { dataSortida: 'asc' },
    }),
    // Neteja: habitació, tipus i estat. Qui la fa i el que cobra, NO.
    prisma.tascaNeteja.findMany({
      where: { data: range },
      select: { id: true, data: true, tipus: true, estat: true, habitacioId: true, habitacio: { select: { nom: true } } },
      orderBy: { data: 'asc' },
    }),
    prisma.serveiRecurrent.findMany({
      where: { deletedAt: null, actiu: true },
      select: { id: true, activitat: true, properaData: true, frequencia: true },
    }),
    prisma.netejaPlanificada.findMany({
      where: { data: range },
      select: { id: true, data: true, tipus: true, habitacioId: true, nota: true, habitacio: { select: { nom: true } } },
      orderBy: { data: 'asc' },
    }),
    prisma.notaNeteja.findMany({ where: { data: range }, select: { id: true, data: true, ambit: true, text: true } }),
  ]);

  const dins = (d: Date | null) => !!d && d >= range.gte && d <= range.lte;
  const jaTasca = new Set(tasques.map((t) => `${diaIso(t.data)}|${t.habitacioId}`));
  const desdeD = new Date(desde);
  const finsD = new Date(fins);

  return {
    entrades: entrades
      .filter((e) => e.dataEntrada)
      .map((e) => ({ id: e.id, dia: diaIso(e.dataEntrada!), habitacio: e.habitacio?.nom ?? null, nom: nomDe(e, nomPila) })),
    sortides: sortides.flatMap((e) => {
      const base = { id: e.id, habitacio: e.habitacio?.nom ?? null, nom: nomDe(e, nomPila) };
      const probable = e.sortidaProbable && !e.sortidaAnticipada ? e.sortidaProbable : null;
      return [
        ...(probable && dins(probable) ? [{ ...base, dia: diaIso(probable), marca: 'probable' as const }] : []),
        ...(dins(e.dataSortida) ? [{ ...base, dia: diaIso(e.dataSortida!), marca: probable ? ('oficial' as const) : null }] : []),
      ];
    }),
    neteja: [
      ...tasques.map((t) => ({ id: t.id, dia: diaIso(t.data), habitacio: t.habitacio?.nom ?? null, tipus: t.tipus, estat: t.estat as string, nota: null as string | null })),
      ...plansRaw
        .filter((p) => !jaTasca.has(`${diaIso(p.data)}|${p.habitacioId}`))
        .map((p) => ({ id: p.id, dia: diaIso(p.data), habitacio: p.habitacio.nom, tipus: p.tipus, estat: 'PLANIFICADA', nota: p.nota ?? null })),
    ],
    serveis: serveisActius.flatMap((s) =>
      occurrencesInRange(s.properaData, s.frequencia as FrequenciaServeiValue, desdeD, finsD).map((d) => ({
        id: `${s.id}-${diaIso(d)}`,
        dia: diaIso(d),
        activitat: s.activitat,
      })),
    ),
    notes: notesRaw.map((n) => ({ id: n.id, dia: diaIso(n.data), ambit: n.ambit, text: n.text })),
  };
}

// ── Ocupació per habitació ───────────────────────────────────────────────────

export async function ocupacioMuse(desde: string, fins: string, nomPila: boolean) {
  const entrada = new Date(`${desde}T00:00:00Z`);
  const sortida = new Date(`${fins}T00:00:00Z`);
  const habs = await prisma.habitacio.findMany({ where: { deletedAt: null }, select: { id: true, nom: true, tipus: true } });
  habs.sort((a, b) => a.nom.localeCompare(b.nom, 'ca', { numeric: true }));
  const estades = await prisma.estancia.findMany({
    where: {
      deletedAt: null,
      estat: { not: 'CANCELLADA' },
      ...whereTocaHabitacio(habs.map((h) => h.id)),
      dataEntrada: { lt: sortida },
      dataSortida: { gt: entrada },
    },
    select: { estat: true, habitacioId: true, dataEntrada: true, dataSortida: true, ...SELECT_CANVIS, ...TITULAR_NOM },
  });
  const perHab = new Map<string, { desde: string; fins: string; nom: string | null; reserva: boolean }[]>(habs.map((h) => [h.id, []]));
  for (const e of estades) {
    for (const t of tramsSolapats(e, entrada, sortida)) {
      if (!t.habitacioId || !t.desde || !t.fins) continue;
      perHab.get(t.habitacioId)?.push({ desde: diaIso(t.desde), fins: diaIso(t.fins), nom: nomDe(e, nomPila), reserva: e.estat === 'RESERVA' });
    }
  }
  return {
    desde,
    fins,
    habitacions: habs.map((h) => ({
      nom: h.nom,
      tipus: h.tipus,
      ocupacions: (perHab.get(h.id) ?? []).sort((a, b) => a.desde.localeCompare(b.desde)),
    })),
  };
}

// ── Estades en curs ──────────────────────────────────────────────────────────

const TIPUS_EVENT: Record<string, string> = {
  PREGUNTAT: 'Preguntat si allarga',
  NO_CONTESTA: 'No contesta',
  RECORDATORI: 'Recordatori de sortida enviat',
  APLACAT: 'Ho dirà més endavant',
  HO_DIRA: 'Ho dirà més endavant',
  SI: 'Ha dit que allarga',
  NO: 'Ha dit que marxa',
  AMPLIAT: 'Ha allargat',
};

export async function estadesMuse(nomPila: boolean) {
  const { avui, estades } = await getEstadesEnCurs();
  // Noms de pila, si cal: una sola consulta, sense cognoms.
  const noms = new Map<string, string | null>();
  if (nomPila && estades.length) {
    const rows = await prisma.estancia.findMany({ where: { id: { in: estades.map((e) => e.id) } }, select: { id: true, ...TITULAR_NOM } });
    for (const r of rows) noms.set(r.id, nomDe(r, true));
  }
  return {
    avui,
    estades: estades.map((e) => ({
      id: e.id,
      nom: noms.get(e.id) ?? null,
      habitacio: e.habitacio,
      canviHabitacio: e.canviHabitacio,
      entrada: e.entrada,
      sortida: e.sortida,
      sortidaProbable: e.sortidaProbable,
      nits: e.nits,
      diesFalten: e.diesFalten,
      persones: e.numViatgers,
      situacio: e.situacio,
      dataProposada: e.dataProposada,
      aplacatFins: e.aplacatFins,
      ampliacions: e.ampliacions,
      pagat: r2(e.cobraments.filter((c) => !c.diposit && !c.fianca).reduce((a, c) => a + c.import, 0)),
      pendents: e.pendents.map((p) => ({ dia: p.data, import: p.import })),
      // La línia del temps, sense el text lliure (pot portar noms o telèfons): només què i quan.
      passos: e.events
        .filter((ev) => TIPUS_EVENT[ev.tipus])
        .map((ev) => ({ dia: diaMadrid(new Date(ev.data)), que: TIPUS_EVENT[ev.tipus]! })),
    })),
  };
}
