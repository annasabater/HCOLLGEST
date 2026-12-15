/**
 * Enquesta de neteja (pur i testejat): l'enllaç i el text del WhatsApp que rep
 * l'hoste després d'una neteja. Com la de benvinguda, però l'enllaç porta només
 * un CODI (cap nom ni id): hostalcoll.com/neteja.html?c=…&lang=…
 */

export type IdiomaEnquesta = 'ca' | 'es' | 'en' | 'fr';
export const IDIOMES_ENQUESTA: readonly IdiomaEnquesta[] = ['ca', 'es', 'en', 'fr'];

export const URL_ENQUESTA_NETEJA = 'https://hostalcoll.com/neteja.html';

/** Idioma vàlid (per defecte, castellà, com la pàgina de benvinguda). */
export function idiomaEnquesta(v: string | null | undefined): IdiomaEnquesta {
  return (IDIOMES_ENQUESTA as readonly string[]).includes(v ?? '') ? (v as IdiomaEnquesta) : 'es';
}

export function urlEnquestaNeteja(codi: string, idioma: string | null | undefined): string {
  return `${URL_ENQUESTA_NETEJA}?c=${encodeURIComponent(codi)}&lang=${idiomaEnquesta(idioma)}`;
}

/** Nom de pila amb majúscula inicial («MARTA LUCIA» → «Marta»). */
export function nomDePila(nom: string | null | undefined): string {
  const primer = (nom ?? '').trim().split(/\s+/)[0] ?? '';
  if (!primer) return '';
  return primer.charAt(0).toLocaleUpperCase('ca') + primer.slice(1).toLocaleLowerCase('ca');
}

const TEXTOS: Record<IdiomaEnquesta, (nom: string, url: string) => string> = {
  ca: (n, u) => `Hola${n ? `, ${n}` : ''}! Avui hem netejat la teva habitació. Ens diries com l’has trobada? Només és un minut: ${u} Gràcies!`,
  es: (n, u) => `¡Hola${n ? `, ${n}` : ''}! Hoy hemos limpiado tu habitación. ¿Nos dices cómo la has encontrado? Solo es un minuto: ${u} ¡Gracias!`,
  en: (n, u) => `Hi${n ? ` ${n}` : ''}! We cleaned your room today. Could you tell us how you found it? It only takes a minute: ${u} Thank you!`,
  fr: (n, u) => `Bonjour${n ? ` ${n}` : ''} ! Nous avons fait le ménage de votre chambre aujourd’hui. Pouvez-vous nous dire comment vous l’avez trouvée ? Ça ne prend qu’une minute : ${u} Merci !`,
};

/** Text del WhatsApp, en l'idioma de l'hoste. */
export function textEnquestaNeteja(idioma: string | null | undefined, nom: string | null | undefined, url: string): string {
  return TEXTOS[idiomaEnquesta(idioma)](nomDePila(nom), url);
}

/** Dies que es considera «recent» un enviament (per avisar abans d'enviar-ne un altre). */
export const DIES_AVIS_REENVIAMENT = 7;

/** Cert si l'última enquesta es va enviar fa menys de DIES_AVIS_REENVIAMENT dies. */
export function enviadaFaPoc(enviadaAt: string | Date | null | undefined, ara: Date = new Date()): boolean {
  if (!enviadaAt) return false;
  const t = new Date(enviadaAt).getTime();
  return ara.getTime() - t < DIES_AVIS_REENVIAMENT * 86_400_000;
}
