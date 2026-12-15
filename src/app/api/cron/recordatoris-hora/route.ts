import { handleApiError, ok, serverError } from '@/lib/http';
import { audit } from '@/lib/audit';
import { enviaRecordatorisAHora, enviaResumDiari } from '@/lib/services/resum-whatsapp';

export const maxDuration = 60;

/**
 * GET /api/cron/recordatoris-hora — avisa dels recordatoris amb hora pròpia quan
 * n'és l'hora. Vercel Hobby només permet un cron al dia, així que el crida cada
 * minut SUPABASE (pg_cron job «recordatoris-hora» + pg_net, clau a Vault
 * «cron_hora_secret») amb `Authorization: Bearer CRON_HORA_SECRET` (o CRON_SECRET).
 * El workflow `.github/workflows/recordatoris-hora.yml` queda només per engegar-lo a mà.
 */
export async function GET(req: Request) {
  try {
    const auth = req.headers.get('authorization');
    const secrets = [process.env.CRON_HORA_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s);
    if (!secrets.some((s) => auth === `Bearer ${s}`)) {
      return new Response(JSON.stringify({ error: 'No autoritzat' }), { status: 401, headers: { 'content-type': 'application/json' } });
    }
    try {
      const hora = await enviaRecordatorisAHora();
      // També el resum del matí: així arriba a les 9:00 de Madrid tot l'any (el cron
      // de Vercel és a les 8:00 UTC, que a l'estiu són les 10). Només surt un cop al dia.
      const resum = await enviaResumDiari().catch((err: unknown) => ({
        enviat: false,
        motiu: err instanceof Error ? err.message : 'error',
      }));
      if (resum.enviat) {
        await audit({ usuariId: null, accio: 'MODIFICACIO', entitat: 'whatsapp', detall: { resumDiari: 'elements' in resum ? resum.elements : null, perMinut: true } });
      }
      return ok({ ...hora, resum });
    } catch (err) {
      return serverError(err instanceof Error ? err.message : 'No s’han pogut enviar els recordatoris');
    }
  } catch (err) {
    return handleApiError(err);
  }
}

export const dynamic = 'force-dynamic';
