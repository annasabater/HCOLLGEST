import { authorize } from '@/lib/auth/guard';
import { teVistaRestringida } from '@/lib/auth/restriccions';
import { ok, handleApiError } from '@/lib/http';
import { opcionsDeParams } from '@/lib/llistat-estades';
import { getLlistatEstades } from '@/lib/services/llistat-estades';

// GET /api/estancies/llistat?desde=&fins=&estats=&ordre=[&agrupa=1] — les estades (una per fila com a Estades, o per contracte)
// que sortiran al full d'«Imprimir estades», per triar-les al panell.
export async function GET(req: Request) {
  try {
    const auth = await authorize();
    if (auth instanceof Response) return auth;
    const avui = new Date().toISOString().slice(0, 10);
    const { desde, fins, estats, ordre, agrupar } = opcionsDeParams(new URL(req.url).searchParams, avui);
    const files = await getLlistatEstades(teVistaRestringida(auth), { avui, desde, fins, estats, ordre, agrupar });
    return ok(
      files.map((f) => ({
        clau: f.clau,
        numero: f.numero,
        habitacions: f.habitacions,
        persones: f.persones.map((p) => p.nom),
        entrada: f.entrada,
        sortida: f.sortida,
        estat: f.estat,
      })),
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
