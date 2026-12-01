/**
 * «Recorda-m'ho d'aquí 1 h» dels pop-ups del tauler: es recorda al navegador
 * (localStorage) fins quan s'ha posposat. Si la pàgina continua oberta, el pop-up
 * torna a sortir sol a l'hora; si no, en tornar a entrar.
 */
export const UNA_HORA = 60 * 60 * 1000;

/** Fins quan està posposat (ms); 0 si no ho està. */
export function posposatFins(key: string): number {
  try {
    const n = Number(window.localStorage.getItem(key));
    return Number.isFinite(n) && n > Date.now() ? n : 0;
  } catch {
    return 0;
  }
}

export function posposa(key: string, ms: number = UNA_HORA): void {
  try {
    window.localStorage.setItem(key, String(Date.now() + ms));
  } catch {
    /* sense localStorage: es tanca i prou */
  }
}

/** Treu el posposat (p. ex. en tancar-lo per avui). */
export function treuPosposat(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* res */
  }
}
