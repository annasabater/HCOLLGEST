'use client';

import { useEffect, useState } from 'react';
import { getJSON, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { CapMuse, Navegador } from './navegador';
import { avuiMadrid, dc, dies, diaSetmana, dillunsDe, sumaDies } from './util';

interface Mov { id: string; dia: string; habitacio: string | null; nom: string | null; marca?: 'probable' | 'oficial' | null }
interface Neteja { id: string; dia: string; habitacio: string | null; tipus: 'CANVI_COMPLET' | 'REPAS'; estat: string; nota: string | null }
interface Dades {
  entrades: Mov[];
  sortides: Mov[];
  neteja: Neteja[];
  serveis: { id: string; dia: string; activitat: string }[];
  notes: { id: string; dia: string; ambit: string; text: string }[];
}

const hab = (m: { habitacio: string | null; nom: string | null }) => [m.nom, m.habitacio ? `Hab. ${m.habitacio}` : 'Sense habitació'].filter(Boolean).join(' · ');
const ESTAT_NETEJA: Record<string, { txt: string; cls: string }> = {
  FETA: { txt: 'Feta', cls: 'bg-green-100 text-green-800' },
  PENDENT: { txt: 'Pendent', cls: 'bg-amber-100 text-amber-900' },
  PLANIFICADA: { txt: 'Planificada', cls: 'bg-slate-100 text-slate-700' },
};

/** Setmana a setmana: el calendari (entrades, sortides, serveis) o la neteja (habitacions per dia). */
export function SetmanaMuse({ vista }: { vista: 'calendari' | 'neteja' }) {
  const avui = avuiMadrid();
  const [dilluns, setDilluns] = useState(() => dillunsDe(avui));
  const [dades, setDades] = useState<Dades | null>(null);
  const [error, setError] = useState<string | null>(null);
  const diumenge = sumaDies(dilluns, 6);

  useEffect(() => {
    let cancel = false;
    setDades(null);
    getJSON<Dades>(`/api/muse/calendari?desde=${dilluns}&fins=${diumenge}`)
      .then((d) => { if (!cancel) setDades(d); })
      .catch((e) => { if (!cancel) setError(e instanceof ApiError ? e.message : 'No s’ha pogut carregar'); });
    return () => { cancel = true; };
  }, [dilluns, diumenge]);

  const delDia = <T extends { dia: string }>(xs: T[] | undefined, d: string) => (xs ?? []).filter((x) => x.dia === d);
  const notesSetmana = (dades?.notes ?? []).filter((n) => n.ambit === 'SETMANA');

  return (
    <div className="space-y-4">
      <CapMuse titol={vista === 'calendari' ? 'Calendari' : 'Neteja'}>
        <Navegador
          text={`${dc(dilluns)} – ${dc(diumenge)}`}
          onAnterior={() => setDilluns(sumaDies(dilluns, -7))}
          onSeguent={() => setDilluns(sumaDies(dilluns, 7))}
          onAvui={() => setDilluns(dillunsDe(avui))}
        />
      </CapMuse>
      {vista === 'neteja' && (
        <p className="text-xs text-slate-500">Sortida = canvi complet de l’habitació · Manteniment = repàs. No hi surt qui la fa.</p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!dades && !error && <p className="text-sm text-slate-500">Carregant…</p>}

      {dades && vista === 'neteja' && notesSetmana.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Observacions de la setmana:</strong> {notesSetmana.map((n) => n.text).join(' · ')}
        </div>
      )}

      {dades && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {dies(dilluns, diumenge).map((d) => {
            const entren = delDia(dades.entrades, d);
            const surten = delDia(dades.sortides, d);
            const neteja = delDia(dades.neteja, d).sort((a, b) => (a.habitacio ?? '').localeCompare(b.habitacio ?? '', 'ca', { numeric: true }));
            const serveis = delDia(dades.serveis, d);
            const notes = delDia(dades.notes, d).filter((n) => n.ambit !== 'SETMANA');
            const buit = vista === 'calendari' ? !entren.length && !surten.length && !serveis.length && !notes.length : !neteja.length && !notes.length;
            return (
              <section key={d} className={cn('rounded-xl border bg-white p-3 text-sm', d === avui ? 'border-brand-600 ring-1 ring-brand-200' : 'border-[#ece4da]')}>
                <h2 className="mb-2 font-semibold text-slate-800">
                  {diaSetmana(d)} {dc(d)} {d === avui && <span className="text-xs font-medium text-brand-700">· avui</span>}
                </h2>
                {buit && <p className="text-xs text-slate-400">Res</p>}
                {vista === 'calendari' ? (
                  <ul className="space-y-1">
                    {entren.map((m) => <li key={`e${m.id}`}><span className="font-semibold text-green-700">Entra</span> · {hab(m)}</li>)}
                    {surten.map((m) => (
                      <li key={`s${m.id}${m.marca ?? ''}`}>
                        <span className="font-semibold text-red-700">Surt</span> · {hab(m)}
                        {m.marca === 'probable' && <span className="text-xs text-slate-500"> (ha dit que marxa abans)</span>}
                        {m.marca === 'oficial' && <span className="text-xs text-slate-500"> (la del contracte)</span>}
                      </li>
                    ))}
                    {serveis.map((s) => <li key={s.id}><span className="font-semibold text-indigo-700">Servei</span> · {s.activitat}</li>)}
                    {notes.map((n) => <li key={n.id} className="text-slate-600">Nota: {n.text}</li>)}
                  </ul>
                ) : (
                  <ul className="space-y-1.5">
                    {neteja.map((t) => {
                      const e = ESTAT_NETEJA[t.estat] ?? ESTAT_NETEJA.PLANIFICADA!;
                      return (
                        <li key={t.id} className="flex flex-wrap items-center gap-2">
                          <strong>Hab. {t.habitacio ?? '—'}</strong>
                          <span>{t.tipus === 'CANVI_COMPLET' ? 'Sortida' : 'Manteniment'}</span>
                          <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', e.cls)}>{e.txt}</span>
                          {t.nota && <span className="w-full text-xs text-slate-500">{t.nota}</span>}
                        </li>
                      );
                    })}
                    {notes.map((n) => <li key={n.id} className="text-slate-600">Nota: {n.text}</li>)}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
