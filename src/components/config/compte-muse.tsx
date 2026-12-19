'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Power } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { getJSON, postJSON, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

interface Activitat { quan: string; accio: string; entitat: string; titol: string | null }
interface Estat { existeix: boolean; actiu: boolean; email: string; nomPila: boolean; activitat: Activitat[] }

const ACCIO_TXT: Record<string, string> = {
  LOGIN: 'Ha entrat',
  LOGOUT: 'Ha sortit',
  CREACIO: 'Ha creat',
  MODIFICACIO: 'Ha canviat',
  ACCES: 'Ha consultat',
};

const quan = (iso: string) =>
  new Intl.DateTimeFormat('ca-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** /config → «Compte de Muse»: el compte restringit de l'assistent i què pot veure. */
export function CompteMuse() {
  const [estat, setEstat] = useState<Estat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fent, setFent] = useState(false);
  const [contrasenya, setContrasenya] = useState<string | null>(null);
  const [copiada, setCopiada] = useState(false);
  const [confirmaNova, setConfirmaNova] = useState(false);

  const carrega = useCallback(async () => {
    try {
      setEstat(await getJSON<Estat>('/api/config/muse'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No s’ha pogut carregar');
    }
  }, []);
  useEffect(() => { void carrega(); }, [carrega]);

  async function fes(body: Record<string, unknown>) {
    setFent(true);
    setError(null);
    try {
      const r = await postJSON<{ contrasenya?: string }>('/api/config/muse', body);
      if (r.contrasenya) { setContrasenya(r.contrasenya); setCopiada(false); }
      await carrega();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No s’ha pogut fer');
    } finally {
      setFent(false);
    }
  }

  async function copia() {
    if (!contrasenya) return;
    try { await navigator.clipboard.writeText(contrasenya); setCopiada(true); } catch { /* el pots copiar a mà */ }
  }

  if (!estat) return <p className="text-sm text-slate-500">{error ?? 'Carregant…'}</p>;
  const ultimaEntrada = estat.activitat.find((a) => a.accio === 'LOGIN');

  return (
    <div className="space-y-5 text-sm">
      <p className="text-slate-600">
        Un compte a part perquè <strong>Muse</strong> (l’assistent de Meta) pugui entrar a gestió. Només veu
        <strong> Recordatoris</strong> i la <strong>Calculadora d’estades</strong>; la resta (hostes, documents,
        factures, Mossos…) li està prohibida al servidor. No pot esborrar res ni fer pressupostos.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* El compte */}
        <section className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <h3 className="ui-card-title text-xs font-bold uppercase tracking-wide text-brand-700">El compte</h3>
            {estat.existeix && (
              <span className={cn('ui-estat rounded-full px-2.5 py-0.5 text-xs font-semibold', estat.actiu ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700')}>
                {estat.actiu ? 'Actiu' : 'Desactivat'}
              </span>
            )}
          </div>

          {!estat.existeix ? (
            <>
              <p className="text-slate-600">Encara no existeix. En crear-lo et donaré una contrasenya llarga per posar al Muse.</p>
              <Button onClick={() => fes({ accio: 'CREA' })} disabled={fent}>
                <KeyRound className="h-4 w-4" /> Crear el compte de Muse
              </Button>
            </>
          ) : (
            <>
              <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5">
                <dt className="text-slate-500">Usuari</dt><dd className="font-medium">{estat.email}</dd>
                <dt className="text-slate-500">Última entrada</dt><dd>{ultimaEntrada ? quan(ultimaEntrada.quan) : 'encara no ha entrat'}</dd>
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setConfirmaNova(true)} disabled={fent}>
                  <KeyRound className="h-4 w-4" /> Canviar la contrasenya
                </Button>
                {estat.actiu ? (
                  <Button variant="danger" onClick={() => fes({ accio: 'DESACTIVA' })} disabled={fent}>
                    <Power className="h-4 w-4" /> Desactivar el compte ara
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => fes({ accio: 'ACTIVA' })} disabled={fent}>
                    <Power className="h-4 w-4" /> Tornar-lo a activar
                  </Button>
                )}
              </div>
            </>
          )}

          {contrasenya && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
              <p className="font-semibold text-amber-900">Contrasenya nova (només es mostra ara):</p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="select-all rounded bg-white px-2 py-1 font-mono text-base text-slate-900">{contrasenya}</code>
                <Button size="sm" variant="outline" onClick={copia}><Copy className="h-3.5 w-3.5" /> {copiada ? 'Copiada' : 'Copiar'}</Button>
              </div>
              <p className="text-xs text-amber-900">
                Posa-la al Muse amb l’usuari <strong>{estat.email}</strong> i l’adreça <strong>gestio.hostalcoll.com</strong>.
                No la guardis enlloc més. Si la perds, en fas una de nova.
              </p>
              <button type="button" className="text-xs text-amber-900 underline" onClick={() => setContrasenya(null)}>Ja l’he posada, amaga-la</button>
            </div>
          )}

          {estat.activitat.length > 0 && (
            <div>
              <p className="ui-label mb-1 text-xs font-medium text-slate-500">Què ha fet últimament</p>
              <ul className="space-y-0.5 text-xs text-slate-600">
                {estat.activitat.map((a, i) => (
                  <li key={i}>
                    <span className="text-slate-400">{quan(a.quan)}</span> · {ACCIO_TXT[a.accio] ?? a.accio}
                    {a.entitat === 'recordatori' ? ' un recordatori' : ''}{a.titol ? ` «${a.titol}»` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Què pot veure dels hostes */}
        <section className="space-y-3 rounded-xl border border-slate-200 p-4">
          <h3 className="ui-card-title text-xs font-bold uppercase tracking-wide text-brand-700">Què pot veure dels hostes</h3>
          <div className="flex items-center justify-between gap-4">
            <p>
              <strong>Muse pot veure el nom de pila dels hostes</strong>
              <span className="block text-xs text-slate-500">Mai el cognom, el document, el telèfon ni el correu.</span>
            </p>
            <div role="group" aria-label="Muse pot veure el nom de pila" className="ui-segmentat flex shrink-0 gap-1 rounded-lg bg-slate-100 p-1">
              {([[true, 'Sí'], [false, 'No']] as const).map(([v, txt]) => (
                <button
                  key={txt}
                  type="button"
                  aria-pressed={estat.nomPila === v}
                  disabled={fent}
                  onClick={() => estat.nomPila !== v && fes({ accio: 'NOM_PILA', valor: v })}
                  className={cn('min-h-10 rounded-md px-4 text-sm font-semibold', estat.nomPila === v ? 'bg-brand-700 text-white' : 'text-slate-600 hover:text-slate-800')}
                >
                  {txt}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className={cn('rounded-lg p-3', !estat.nomPila ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-slate-50')}>
              <span className="block text-xs text-slate-500">Amb «No»</span>
              <strong>Hab. 1 · Cobrar el mes</strong>
            </div>
            <div className={cn('rounded-lg p-3', estat.nomPila ? 'bg-brand-50 ring-1 ring-brand-200' : 'bg-slate-50')}>
              <span className="block text-xs text-slate-500">Amb «Sí»</span>
              <strong>Daniel · Hab. 1 · Cobrar el mes</strong>
            </div>
          </div>
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            Encén-lo només si la DPO et diu que sí: el que veu Muse arriba a Meta (cal contracte d’encarregat del
            tractament i que surti a la política de privacitat). I recorda: el que escriguis al text d’un recordatori,
            Muse ho llegirà.
          </p>
        </section>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <ConfirmDialog
        open={confirmaNova}
        title="Contrasenya nova per a Muse"
        message="L’actual deixarà de funcionar a l’instant i Muse haurà de tornar a entrar amb la nova."
        confirmLabel="Fer-ne una de nova"
        danger={false}
        onConfirm={() => { setConfirmaNova(false); void fes({ accio: 'CONTRASENYA' }); }}
        onCancel={() => setConfirmaNova(false)}
      />
    </div>
  );
}
