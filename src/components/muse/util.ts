/** Petites ajudes de dates per a les pantalles de Muse (dies «YYYY-MM-DD»). */

export const DIES_SETMANA = ['Dg', 'Dl', 'Dt', 'Dc', 'Dj', 'Dv', 'Ds'];
export const MESOS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const sumaDies = (d: string, n: number) => new Date(ms(d) + n * 86_400_000).toISOString().slice(0, 10);
export const diesEntre = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000);
export const dc = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const diaSetmana = (d: string) => DIES_SETMANA[new Date(ms(d)).getUTCDay()]!;

/** Avui a Madrid. */
export function avuiMadrid(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Dilluns de la setmana del dia. */
export function dillunsDe(d: string): string {
  const dow = new Date(ms(d)).getUTCDay();
  return sumaDies(d, dow === 0 ? -6 : 1 - dow);
}

/** Primer i últim dia del mes (`YYYY-MM`). */
export function mesRang(ym: string): { desde: string; fins: string } {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const fins = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { desde: `${ym}-01`, fins };
}

export function sumaMesos(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export const nomMes = (ym: string) => `${MESOS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** Llista de dies [desde, fins]. */
export function dies(desde: string, fins: string): string[] {
  const n = diesEntre(desde, fins);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => sumaDies(desde, i));
}
