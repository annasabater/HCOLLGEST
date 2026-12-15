'use client';

import { useCallback, useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApiError, getJSON, postJSON } from '@/lib/api';
import { enviaWhatsApp } from '@/lib/plantilles';
import { enviadaFaPoc } from '@/lib/enquesta-neteja';

interface Vista {
  id: string;
  enviadaAt: string;
  puntuacio: number | null;
  respostaAt: string | null;
}
interface Estat {
  hoste: { nom: string; telefon: string | null } | null;
  enquestes: Vista[];
  darrera: Vista | null;
}

const dm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const hm = (iso: string) => new Date(iso).toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' });
const estrelles = (n: number) => '★★★★★☆☆☆☆☆'.slice(5 - n, 10 - n);

function textEstat(v: Vista): string {
  return v.puntuacio != null
    ? `${estrelles(v.puntuacio)} ${v.puntuacio}/5`
    : `Enviada el ${dm(v.enviadaAt)} a les ${hm(v.enviadaAt)} · esperant`;
}

/**
 * «Enviar enquesta» de neteja: per a una tasca (Neteja → Full del dia) o per a una
 * estada (fitxa). Obre el WhatsApp amb el text i l'enllaç, en l'idioma de l'hoste.
 * Si ja n'hi ha una de fa menys d'una setmana, pregunta: recordar la mateixa o una de nova.
 */
export function EnquestaNetejaBoto({
  tascaNetejaId,
  estanciaId,
  onEnviada,
}: {
  tascaNetejaId?: string;
  estanciaId?: string;
  /** Avisa quan se n'ha preparat una (p. ex. per refrescar la llista d'enviades). */
  onEnviada?: () => void;
}) {
  const [estat, setEstat] = useState<Estat | null>(null);
  const [triant, setTriant] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const carrega = useCallback(() => {
    const q = tascaNetejaId ? `tasca=${tascaNetejaId}` : `estada=${estanciaId}`;
    getJSON<Estat>(`/api/neteja/enquestes?${q}`)
      .then(setEstat)
      .catch(() => setEstat(null));
  }, [tascaNetejaId, estanciaId]);
  useEffect(() => carrega(), [carrega]);

  if (!estat) return null;
  if (!estat.hoste) {
    return tascaNetejaId ? <span className="text-xs text-slate-500">Enquesta: no hi ha cap hoste</span> : null;
  }
  // A Neteja, l'estat d'aquesta neteja; a la fitxa, l'última de l'estada.
  const actual = tascaNetejaId ? (estat.enquestes[0] ?? null) : estat.darrera;
  const recent = estat.darrera && enviadaFaPoc(estat.darrera.enviadaAt) ? estat.darrera : null;

  async function envia(body: Record<string, string>) {
    setBusy(true);
    setError(null);
    try {
      const r = await postJSON<{ text: string; telefon: string | null; nomHoste: string }>('/api/neteja/enquestes', body);
      setTriant(false);
      if (!r.telefon) setError('L’hoste no té telèfon: copia l’enllaç del missatge a mà.');
      enviaWhatsApp(r.telefon, r.text, r.nomHoste || undefined);
      carrega();
      onEnviada?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut preparar l’enquesta');
    } finally {
      setBusy(false);
    }
  }
  const nova = () => envia(tascaNetejaId ? { tascaNetejaId } : { estanciaId: estanciaId! });

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {actual && (
        <span className={`text-xs ${actual.puntuacio != null ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>{textEstat(actual)}</span>
      )}
      {triant && recent ? (
        <span className="inline-flex flex-wrap items-center gap-1.5 border border-slate-200 bg-white px-2 py-1">
          <span className="text-xs text-slate-700">
            Ja n’hi vas enviar una el {dm(recent.enviadaAt)}
            {recent.puntuacio != null ? ` (va respondre ${recent.puntuacio}/5)` : ' (encara no ha respost)'}.
          </span>
          {recent.puntuacio == null && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => envia({ reutilitzaId: recent.id })}>
              Recordar-li la mateixa
            </Button>
          )}
          <Button size="sm" disabled={busy} onClick={nova} className="bg-emerald-700 hover:bg-emerald-800">
            Enviar-ne una de nova
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setTriant(false)}>
            Cancel·lar
          </Button>
        </span>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => (recent ? setTriant(true) : nova())}
          className="border-emerald-700 text-emerald-800 hover:bg-emerald-50"
          title="Envia per WhatsApp l’enquesta «Com has trobat l’habitació?»"
        >
          <MessageCircle className="h-4 w-4" /> {busy ? 'Preparant…' : 'Enquesta neteja'}
        </Button>
      )}
      {error && <span className="w-full text-xs text-red-600">{error}</span>}
    </span>
  );
}
