/**
 * Les dues versions d'un pressupost: el del CLIENT (`linies`, base/iva/total) i
 * el DETALL (`liniesDetall`, *Detall). Es pot imprimir, fer el PDF i enviar per
 * WhatsApp la que es vulgui (decisió de l'Anna, des. 2026). Pur i testejat.
 */
export type VersioPressupost = 'client' | 'detall';

export const versioDe = (v: string | null | undefined): VersioPressupost => (v === 'detall' ? 'detall' : 'client');

export const NOM_VERSIO: Record<VersioPressupost, string> = { client: 'el del client', detall: 'el detall' };

interface AmbDues<L, D> {
  linies: L[];
  liniesDetall: L[];
  base: D;
  iva: D;
  total: D;
  baseDetall: D;
  ivaDetall: D;
  totalDetall: D;
}

/** El pressupost amb `linies`/base/iva/total de la versió triada (la resta igual). */
export function ambVersio<L, D, P extends AmbDues<L, D>>(p: P, versio: VersioPressupost): P {
  if (versio === 'client') return p;
  return { ...p, linies: p.liniesDetall, base: p.baseDetall, iva: p.ivaDetall, total: p.totalDetall };
}
