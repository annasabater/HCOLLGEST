import { authorizeMuse, museVeuNomPila } from '@/lib/auth/guard-muse';
import { ok, badRequest, handleApiError } from '@/lib/http';
import { calcularPreu } from '@/lib/services/calcul-preu';
import { GRUP_TARIFA, type GrupTarifa } from '@/lib/validation/tarifa-tipus';
import { blocDe } from '@/lib/preu-estada';

// GET /api/muse/calcular — com /api/tarifes-tipus/calcular (mateixos paràmetres),
// però per al compte de Muse: qui ocupa cada habitació surt com «Ocupada» (o
// només el nom de pila, si l'interruptor de /config ho permet).
export async function GET(req: Request) {
  try {
    const auth = await authorizeMuse();
    if (auth instanceof Response) return auth;

    const url = new URL(req.url);
    const grup = url.searchParams.get('grup') as GrupTarifa | null;
    const entradaStr = url.searchParams.get('entrada');
    const sortidaStr = url.searchParams.get('sortida');
    const mensualStr = url.searchParams.get('mensual');
    const mensual = mensualStr === '1' ? true : mensualStr === '0' ? false : undefined;
    const nitsEstada = Number(url.searchParams.get('nitsEstada')) || undefined;
    const bloc = blocDe(url.searchParams.get('bloc'));

    if (!grup || !GRUP_TARIFA.includes(grup)) return badRequest('Tipus d\'habitació no vàlid');
    if (!entradaStr || !sortidaStr) return badRequest('Cal data d\'entrada i de sortida');
    const entrada = new Date(entradaStr);
    const sortida = new Date(sortidaStr);
    if (Number.isNaN(entrada.getTime()) || Number.isNaN(sortida.getTime())) return badRequest('Dates no vàlides');

    const noms = (await museVeuNomPila()) ? 'pila' : 'cap';
    return ok(await calcularPreu({ grup, entrada, sortida, mensual, nitsEstada, bloc, noms }));
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
