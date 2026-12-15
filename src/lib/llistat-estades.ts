/**
 * Llistat d'estades per imprimir (Estades → «Imprimir / PDF»). Pur i testejat; el servei
 * llegeix la BD. Per defecte una fila per estada (cada ampliació a part), com la llista
 * d'Estades; amb `agrupar`, una per CONTRACTE: l'estada i totes les seves ampliacions
 * (cadena `estanciaOrigenId`), amb la primera entrada, l'última sortida i les nits de tots. L'estat i el color són els mateixos que a la llista d'Estades:
 * blau reserva · verd hi és · turquesa hi és amb dipòsit · taronja hi és amb fiança ·
 * vermell ja no hi és.
 */

export type EstatLlistat = 'RESERVA' | 'EN_CURS' | 'DIPOSIT' | 'FIANCA' | 'FINALITZADA' | 'CANCELLADA';
/** Els filtres «Quines» (dipòsit i fiança compten com a «En curs»). */
export type FiltreEstat = 'RESERVA' | 'EN_CURS' | 'FINALITZADA' | 'CANCELLADA';
export type OrdreLlistat = 'entrada' | 'contracte' | 'habitacio' | 'nom';

export const ESTATS_FILTRE: FiltreEstat[] = ['EN_CURS', 'RESERVA', 'FINALITZADA', 'CANCELLADA'];
export const ORDRES: OrdreLlistat[] = ['entrada', 'contracte', 'habitacio', 'nom'];

export interface TramLlistat {
  id: string;
  origenId: string | null;
  numContracte: string | null;
  habitacio: string | null;
  entrada: string | null; // YYYY-MM-DD
  sortida: string | null;
  /** Estat guardat a la BD. */
  estat: 'RESERVA' | 'EN_CURS' | 'FINALITZADA' | 'CANCELLADA';
  viatgers: { id: string; nom: string; telefon: string | null; document: string | null; esTitular: boolean }[];
  /** Cobrat (cobraments, sense fiances ni dipòsits). */
  cobrat: number;
  /** Té alguna FIANÇA encara guardada (la que es torna en marxar). */
  fiancaEnCustodia: boolean;
  /** Té algun DIPÒSIT (documentat, `esDiposit`) encara guardat. */
  dipositEnCustodia?: boolean;
}

export interface FilaLlistat {
  clau: string;
  numero: string | null;
  habitacions: string[];
  persones: { id: string; nom: string; telefon: string | null; document: string | null }[];
  entrada: string | null;
  sortida: string | null;
  nits: number;
  estat: EstatLlistat;
  cobrat: number;
}

export interface OpcionsLlistat {
  /** Avui, YYYY-MM-DD. */
  avui: string;
  /** Període (inclusiu); sense → totes. Surten les estades que s'hi solapen. */
  desde?: string | null;
  fins?: string | null;
  /** Quines; per defecte totes menys les cancel·lades. */
  estats?: FiltreEstat[];
  ordre?: OrdreLlistat;
  /** Només aquestes claus (les triades a la llista). */
  claus?: string[];
  /** O bé: totes menys aquestes (les tretes de la llista; URL més curta). */
  excloses?: string[];
  /**
   * Ajunta cada estada amb les seves ampliacions en una sola fila. Per defecte NO: una
   * fila per estada, com la llista d'Estades (decisió de l'Anna: que surti el mateix).
   */
  agrupar?: boolean;
}

const DIA = 86_400_000;
const nitsEntre = (a: string | null, b: string | null) =>
  a && b && b > a ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DIA) : 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** L'estat d'un contracte, com el calcula la llista d'Estades (per dates, no només el guardat). */
export function estatContracte(
  t: { entrada: string | null; sortida: string | null; totesCancellades: boolean; finalitzada: boolean; fianca: boolean; diposit?: boolean; reservaGuardada?: boolean },
  avui: string,
): EstatLlistat {
  if (t.totesCancellades) return 'CANCELLADA';
  // Com a Estades: una estada desada com a RESERVA continua sent reserva.
  if (t.reservaGuardada) return 'RESERVA';
  if (t.entrada && t.entrada > avui) return 'RESERVA';
  if (t.finalitzada || (t.sortida && t.sortida <= avui)) return 'FINALITZADA';
  if (!t.entrada) return 'RESERVA';
  // Si en té de les dues, mana la fiança (taronja).
  return t.fianca ? 'FIANCA' : t.diposit ? 'DIPOSIT' : 'EN_CURS';
}

const filtreDe = (e: EstatLlistat): FiltreEstat => (e === 'FIANCA' || e === 'DIPOSIT' ? 'EN_CURS' : e);

/** «26014_1» → 26014 (el número del contracte, sense l'ampliació). */
const base = (n: string) => n.split(/[_.]/)[0]!;

export function construeixLlistat(trams: TramLlistat[], o: OpcionsLlistat): FilaLlistat[] {
  const perId = new Map(trams.map((t) => [t.id, t]));
  const arrel = (t: TramLlistat): string => {
    let c = t;
    const vistos = new Set<string>();
    while (c.origenId && perId.has(c.origenId) && !vistos.has(c.id)) {
      vistos.add(c.id);
      c = perId.get(c.origenId)!;
    }
    return c.origenId && !perId.has(c.origenId) ? c.origenId : c.id;
  };

  // Un DIPÒSIT encara guardat val per a tota l'estada (ampliacions incloses), no com la fiança.
  const ambDiposit = new Set(trams.filter((t) => t.dipositEnCustodia && t.estat !== 'CANCELLADA').map(arrel));

  const grups = new Map<string, TramLlistat[]>();
  for (const t of trams) {
    const k = o.agrupar ? arrel(t) : t.id;
    grups.set(k, [...(grups.get(k) ?? []), t]);
  }

  const estats = new Set(o.estats ?? ESTATS_FILTRE.filter((e) => e !== 'CANCELLADA'));
  const claus = o.claus?.length ? new Set(o.claus) : null;
  const excloses = new Set(o.excloses ?? []);
  const out: FilaLlistat[] = [];

  for (const [clau, tots] of grups) {
    if ((claus && !claus.has(clau)) || excloses.has(clau)) continue;
    const totesCancellades = tots.every((t) => t.estat === 'CANCELLADA');
    // Les ampliacions cancel·lades no compten (si en queda alguna de viva).
    const vius = (totesCancellades ? tots : tots.filter((t) => t.estat !== 'CANCELLADA'))
      .sort((a, b) => (a.entrada ?? '').localeCompare(b.entrada ?? ''));

    const entrades = vius.map((t) => t.entrada).filter((d): d is string => !!d);
    const sortides = vius.map((t) => t.sortida).filter((d): d is string => !!d);
    const entrada = entrades.length ? entrades.reduce((a, b) => (b < a ? b : a)) : null;
    const sortida = sortides.length ? sortides.reduce((a, b) => (b > a ? b : a)) : null;

    // Període: les que s'hi solapen. Sense dates, només surten a «Totes».
    if (o.desde || o.fins) {
      if (!entrada) continue;
      if (o.fins && entrada > o.fins) continue;
      if (o.desde && (sortida ?? entrada) < o.desde) continue;
    }

    const ultim = vius.at(-1)!;
    // La fiança, només la del tram d'ARA (l'últim que ja ha començat), no la de trams
    // anteriors: si el primer mes en tenia i ara ja no, surt verd (decisió de l'Anna).
    const actual = [...vius].reverse().find((t) => !!t.entrada && t.entrada <= o.avui) ?? ultim;
    const estat = estatContracte(
      {
        entrada,
        sortida,
        totesCancellades,
        finalitzada: ultim.estat === 'FINALITZADA',
        fianca: actual.fiancaEnCustodia,
        diposit: !!actual.dipositEnCustodia || ambDiposit.has(arrel(actual)),
        reservaGuardada: actual.estat === 'RESERVA',
      },
      o.avui,
    );
    if (!estats.has(filtreDe(estat))) continue;

    const persones: FilaLlistat['persones'] = [];
    for (const t of vius) {
      for (const v of [...t.viatgers].sort((a, b) => Number(b.esTitular) - Number(a.esTitular))) {
        const ja = persones.find((p) => p.id === v.id);
        if (ja) {
          ja.telefon = ja.telefon ?? v.telefon;
          ja.document = ja.document ?? v.document;
        } else persones.push({ id: v.id, nom: v.nom, telefon: v.telefon, document: v.document });
      }
    }

    const numeros = vius.map((t) => t.numContracte?.trim()).filter((n): n is string => !!n);
    out.push({
      clau,
      numero: numeros[0] ? (o.agrupar ? base(numeros[0]) : numeros[0]) : null,
      habitacions: [...new Set(vius.map((t) => t.habitacio).filter((h): h is string => !!h))],
      persones,
      entrada,
      sortida,
      nits: vius.reduce((a, t) => a + nitsEntre(t.entrada, t.sortida), 0),
      estat,
      cobrat: r2(vius.reduce((a, t) => a + t.cobrat, 0)),
    });
  }

  const ordre = o.ordre ?? 'entrada';
  const perEntrada = (a: FilaLlistat, b: FilaLlistat) => (b.entrada ?? '').localeCompare(a.entrada ?? '');
  return out.sort((a, b) => {
    if (ordre === 'contracte') {
      // Els que tenen número, del més alt al més baix; els sense número, al final.
      if (!!a.numero !== !!b.numero) return a.numero ? -1 : 1;
      return (b.numero ?? '').localeCompare(a.numero ?? '', 'ca', { numeric: true }) || perEntrada(a, b);
    }
    if (ordre === 'habitacio') {
      return (a.habitacions[0] ?? '~').localeCompare(b.habitacions[0] ?? '~', 'ca', { numeric: true }) || perEntrada(a, b);
    }
    if (ordre === 'nom') {
      return (a.persones[0]?.nom ?? '').localeCompare(b.persones[0]?.nom ?? '', 'ca', { sensitivity: 'base' }) || perEntrada(a, b);
    }
    return perEntrada(a, b) || (b.numero ?? '').localeCompare(a.numero ?? '', 'ca', { numeric: true });
  });
}

/** Etiqueta i colors (els de la llista d'Estades). */
export const ESTAT_LLISTAT: Record<EstatLlistat, { label: string; fons: string; text: string; punt: string }> = {
  RESERVA: { label: 'Reserva', fons: '#e0f2fe', text: '#0369a1', punt: '#38bdf8' },
  EN_CURS: { label: 'En curs', fons: '#d1fae5', text: '#047857', punt: '#34d399' },
  DIPOSIT: { label: 'En curs', fons: '#ccfbf1', text: '#0f766e', punt: '#14b8a6' },
  FIANCA: { label: 'En curs', fons: '#fef3c7', text: '#b45309', punt: '#fbbf24' },
  FINALITZADA: { label: 'Finalitzada', fons: '#ffe4e6', text: '#be123c', punt: '#fb7185' },
  CANCELLADA: { label: 'Cancel·lada', fons: '#f1f5f9', text: '#64748b', punt: '#cbd5e1' },
};

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Opcions des de la URL (`/api/estancies/llistat` i `/imprimir/estades`):
 * desde, fins (sense = totes), estats=EN_CURS,RESERVA…, ordre, contractes=clau,clau
 * («-» = cap triada → full buit) o treure=clau,clau (totes menys aquestes).
 */
export function opcionsDeParams(sp: URLSearchParams, avui: string): OpcionsLlistat & { buit: boolean } {
  const d = sp.get('desde');
  const f = sp.get('fins');
  const desde = d && RE_DIA.test(d) ? d : null;
  const fins = f && RE_DIA.test(f) ? f : null;
  const estatsP = sp.get('estats');
  const estats = estatsP === null ? undefined : estatsP.split(',').filter((e): e is FiltreEstat => (ESTATS_FILTRE as string[]).includes(e));
  const o = sp.get('ordre');
  const ordre = ORDRES.includes(o as OrdreLlistat) ? (o as OrdreLlistat) : 'entrada';
  const c = sp.get('contractes');
  const llista = (v: string | null) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : undefined);
  const claus = c !== '-' ? llista(c) : undefined;
  return {
    avui, desde, fins: desde && fins && fins < desde ? desde : fins, estats, ordre, claus,
    excloses: llista(sp.get('treure')), agrupar: sp.get('agrupa') === '1', buit: c === '-',
  };
}

export interface ColumnesLlistat {
  telefon?: boolean;
  document?: boolean;
  imports?: boolean;
}

/** CSV per a Excel (sense BOM: s'hi posa amb `csvFitxer`). */
export function csvLlistat(files: FilaLlistat[], c: ColumnesLlistat, nomPropi: (s: string) => string): string {
  const cel = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const dia = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');
  const cap = ['Habitació', 'Contracte', 'Clients', ...(c.telefon ? ['Telèfon'] : []), ...(c.document ? ['Document'] : []), 'Entrada', 'Sortida', 'Nits', 'Estat', ...(c.imports ? ['Cobrat'] : [])];
  const fila = (f: FilaLlistat) => [
    f.habitacions.join('/'),
    f.numero ?? '',
    f.persones.map((p) => nomPropi(p.nom)).join(', '),
    ...(c.telefon ? [f.persones.map((p) => p.telefon).filter(Boolean).join(', ')] : []),
    ...(c.document ? [f.persones.map((p) => p.document).filter(Boolean).join(', ')] : []),
    dia(f.entrada),
    dia(f.sortida),
    f.nits,
    ESTAT_LLISTAT[f.estat].label + (f.estat === 'FIANCA' ? ' (fiança)' : f.estat === 'DIPOSIT' ? ' (dipòsit)' : ''),
    ...(c.imports ? [f.cobrat.toFixed(2).replace('.', ',')] : []),
  ];
  return [cap, ...files.map(fila)].map((r) => r.map(cel).join(';')).join('\r\n');
}
