/**
 * Estat i color d'una estada i d'un client, el MATEIX a tot arreu (llista d'Estades,
 * Clients, fitxa del client). Pur i testejat.
 *  - Estada: verd hi és · turquesa hi és amb dipòsit · taronja hi és amb fiança ·
 *    vermell no hi és (l'etiqueta: Reserva en blau, Cancel·lada en gris).
 *  - Client: verd · taronja (fiança) · mixt (part oficial i part amb fiança) ·
 *    turquesa (dipòsit; NO és una fiança) · fora.
 */

export type EstatGuardat = 'RESERVA' | 'EN_CURS' | 'FINALITZADA' | 'CANCELLADA';
export type ColorEstada = 'verd' | 'turquesa' | 'taronja' | 'vermell';
export type ToEstada = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'custodia';

export interface EstadaPerEstat {
  estat: EstatGuardat;
  dataEntrada: Date | null;
  dataSortida: Date | null;
  /** Fiances i dipòsits encara EN CUSTÒDIA d'aquesta estada. */
  diposits: { esDiposit: boolean }[];
}

/** Hi és ara: ha entrat i encara no ha marxat (o estada oberta), i no està cancel·lada. */
export const hiEsAra = (e: EstadaPerEstat, now: Date) =>
  e.estat !== 'CANCELLADA' && !!e.dataEntrada && e.dataEntrada <= now && (!e.dataSortida || e.dataSortida > now);

// ─── Dipòsit de tota l'estada ─────────────────────────────────────────────
// Un DIPÒSIT encara guardat val per a tota l'estada, ampliacions incloses (la Gema el
// va deixar al primer contracte i ara és a l'ampliació). La FIANÇA, en canvi, només
// compta la del tram d'ara (decisió de l'Anna: la d'en Daniel era només del primer mes).

const DIPOSITS_GUARDATS = { where: { estat: 'EN_CUSTODIA', esDiposit: true }, select: { esDiposit: true, estat: true } } as const;

/** `select` de l'estada ORIGINAL (les ampliacions en pengen totes, germanes). */
export const SELECT_DIPOSIT_CADENA = {
  diposits: DIPOSITS_GUARDATS,
  ampliacions: { where: { deletedAt: null }, select: { diposits: DIPOSITS_GUARDATS } },
} as const;

type DipositCadena = { esDiposit: boolean; estat: string };

/** Els dipòsits/fiances del tram + els dipòsits guardats a la resta de l'estada. */
export function ambDipositsCadena<D extends { esDiposit: boolean }>(e: {
  diposits: D[];
  origen?: { diposits: DipositCadena[]; ampliacions: { diposits: DipositCadena[] }[] } | null;
}): (D | DipositCadena)[] {
  const o = e.origen;
  return o ? [...e.diposits, ...o.diposits, ...o.ampliacions.flatMap((a) => a.diposits)] : e.diposits;
}

/** Si en té de les dues, mana la fiança. */
export function colorEstada(e: EstadaPerEstat, now: Date): ColorEstada {
  if (!hiEsAra(e, now)) return 'vermell';
  if (e.diposits.some((d) => !d.esDiposit)) return 'taronja';
  if (e.diposits.some((d) => d.esDiposit)) return 'turquesa';
  return 'verd';
}

/**
 * Estat EFECTIU (per dates): un tram EN_CURS amb la sortida ja passada ha finalitzat; un
 * amb l'entrada encara futura (p. ex. una ampliació que arrenca més endavant) és una reserva.
 */
export function estatEfectiu(e: Pick<EstadaPerEstat, 'estat' | 'dataEntrada' | 'dataSortida'>, now: Date): EstatGuardat {
  if (e.estat === 'EN_CURS' && !!e.dataSortida && e.dataSortida <= now) return 'FINALITZADA';
  if (e.estat === 'EN_CURS' && !!e.dataEntrada && e.dataEntrada > now) return 'RESERVA';
  return e.estat;
}

export const ETIQUETA_ESTAT: Record<EstatGuardat, string> = {
  RESERVA: 'Reserva',
  EN_CURS: 'En curs',
  FINALITZADA: 'Finalitzada',
  CANCELLADA: 'Cancel·lada',
};

/** Color de l'etiqueta, coordinat amb el de l'estada. */
export function toEstada(efectiu: EstatGuardat, color: ColorEstada): ToEstada {
  if (efectiu === 'RESERVA') return 'info';
  if (efectiu === 'CANCELLADA') return 'neutral';
  return color === 'verd' ? 'success' : color === 'taronja' ? 'warning' : color === 'turquesa' ? 'custodia' : 'danger';
}

// ─── Client ────────────────────────────────────────────────────────────────

export type EstatClient = 'verd' | 'taronja' | 'mixt' | 'turquesa' | 'fora';

export const TEXT_CLIENT: Record<Exclude<EstatClient, 'fora'>, string> = {
  verd: 'Hi és',
  taronja: 'Hi és amb fiança',
  mixt: 'Hi és · part amb fiança',
  turquesa: 'Hi és amb dipòsit',
};

/**
 * Com es paga l'estada d'ara (les que cobreixen avui): fiança (no `esDiposit`) → taronja;
 * fiança + cobrament oficial → mixt; dipòsit en custòdia → turquesa; si no, verd.
 */
export function estatClient(
  estadesAra: { diposits: { esDiposit: boolean; estat: string }[]; teCobraments: boolean }[],
): EstatClient {
  if (estadesAra.length === 0) return 'fora';
  const fianca = estadesAra.some((e) => e.diposits.some((d) => !d.esDiposit));
  const diposit = estadesAra.some((e) => e.diposits.some((d) => d.esDiposit && d.estat === 'EN_CUSTODIA'));
  const oficial = estadesAra.some((e) => e.teCobraments);
  if (fianca && oficial) return 'mixt';
  if (fianca) return 'taronja';
  if (diposit) return 'turquesa';
  return 'verd';
}
