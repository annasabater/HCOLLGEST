/**
 * Compte de l'assistent (Muse de Meta): rol `ASSISTENT`.
 *
 * Funciona amb LLISTA BLANCA: només pot obrir les pàgines de `/muse` (recordatoris
 * i calculadora d'estades) i les seves APIs `/api/muse/*`. Tota la resta de gestió
 * (hostes, documents, factures, Mossos…) li és prohibida, també el que s'afegeixi
 * en el futur: el middleware el fa fora abans d'arribar a cap pàgina o API, i a més
 * `ASSISTENT` no és a `ROLES_ALL`, així que cap `authorize()` existent el deixa passar.
 *
 * Pur i sense dependències de servidor: el fa servir el middleware (edge).
 */

export const ROL_ASSISTENT = 'ASSISTENT' as const;

/** Adreça del compte (no rep correu: només serveix per entrar). */
export const EMAIL_MUSE = 'muse@hostalcoll.com';

/** On va en entrar (i quan prova d'obrir una pàgina que no és seva). */
export const INICI_MUSE = '/muse/recordatoris';

export function esAssistent(user: { role?: string | null } | null | undefined): boolean {
  return user?.role === ROL_ASSISTENT;
}

const dins = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Cert si el compte de Muse pot obrir aquesta ruta (pàgina o API). */
export function rutaPermesaAssistent(pathname: string): boolean {
  // Sense trucs de camí: res de «..», barres dobles ni codificacions.
  if (pathname.includes('..') || pathname.includes('//') || pathname.includes('%')) return false;
  return dins(pathname, '/muse') || dins(pathname, '/api/muse');
}

/** Cert si la ruta és de l'àrea de Muse (els altres comptes no hi tenen res a fer). */
export function esRutaMuse(pathname: string): boolean {
  return dins(pathname, '/muse') || dins(pathname, '/api/muse');
}

/**
 * Nom de pila per mostrar a Muse (si l'interruptor de /config ho permet): només
 * la primera paraula del nom, mai el cognom. Ex.: «DANIEL JOSÉ» → «Daniel».
 */
export function nomPilaMuse(nom: string | null | undefined): string | null {
  const primer = (nom ?? '').trim().split(/\s+/)[0] ?? '';
  if (!primer) return null;
  return primer.charAt(0).toLocaleUpperCase('ca') + primer.slice(1).toLocaleLowerCase('ca');
}

/** Quins noms d'hostes surten: tots (gestió), només el de pila o cap (Muse). */
export type NomsHostes = 'complet' | 'pila' | 'cap';

/** Text de qui ocupa una habitació, segons `noms`. Sense nom → «Ocupada». */
export function nomOcupant(h: { nom: string; cognom1: string } | null | undefined, noms: NomsHostes = 'complet'): string {
  if (!h || noms === 'cap') return 'Ocupada';
  if (noms === 'pila') return nomPilaMuse(h.nom) ?? 'Ocupada';
  return `${h.nom} ${h.cognom1}`;
}

/** Títol d'un recordatori tal com el veu Muse: «[Nom · ]Hab. X · títol». */
export function titolMuse(titol: string, habitacio: string | null, nomPila: string | null): string {
  const parts = [nomPila, habitacio ? `Hab. ${habitacio}` : null, titol].filter((p): p is string => !!p);
  return parts.join(' · ');
}
