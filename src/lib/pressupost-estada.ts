/**
 * Etiqueta d'una estada per enllaçar-hi un pressupost (pur i testejat): el
 * número de contracte si en té («Sense número» si no) + el nom del titular, i si
 * és una reserva o un esborrany. Així es poden triar també les estades sense número.
 */
import { nomPropi } from '@/lib/nom-propi';

export interface EstadaPerEtiqueta {
  numContracte: string;
  anyContracte: number;
  esBorrany: boolean;
  estat: string; // EstatEstancia
}

/**
 * Si el que s'ha escrit al cercador és una data («15/12», «15/12/2026», «15-12-26»),
 * la retorna en ISO (sense any → el de `avui`). Si no ho és, null.
 */
export function dataDeCerca(q: string, avui: Date): string | null {
  const m = q.trim().match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[2]);
  const any = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : avui.getFullYear();
  const dt = new Date(Date.UTC(any, mes - 1, d));
  if (dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== d) return null; // 31/02, 13/13…
  return dt.toISOString().slice(0, 10);
}

export function etiquetaEstada(
  e: EstadaPerEtiqueta,
  titular: { nom: string; cognom1: string | null } | null,
): string {
  const num = e.numContracte.trim() ? `Contracte ${e.numContracte.trim()}/${e.anyContracte}` : 'Sense número';
  const nom = titular ? nomPropi([titular.nom, titular.cognom1].filter(Boolean).join(' ').trim()) : '';
  const extra = [e.estat === 'RESERVA' ? 'reserva' : null, e.esBorrany ? 'esborrany' : null].filter(Boolean).join(', ');
  return [num, nom].filter(Boolean).join(' · ') + (extra ? ` (${extra})` : '');
}
