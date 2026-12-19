'use client';

import { useEffect, useState } from 'react';
import { getJSON, ApiError } from '@/lib/api';
import { formatEur, cn } from '@/lib/utils';
import { CapMuse } from './navegador';
import { dc } from './util';

interface Estada {
  id: string;
  nom: string | null;
  habitacio: string | null;
  canviHabitacio: { dia: string; a: string | null } | null;
  entrada: string;
  sortida: string;
  sortidaProbable: string | null;
  nits: number;
  diesFalten: number;
  persones: number;
  situacio: 'ALLARGA' | 'MARXA' | 'APLACAT' | 'ESPERANT' | 'TOCA' | 'PER_PREGUNTAR';
  dataProposada: string;
  aplacatFins: string | null;
  ampliacions: string[];
  pagat: number;
  pendents: { dia: string; import: number }[];
  passos: { dia: string; que: string }[];
}

const SITUACIO: Record<Estada['situacio'], { txt: (e: Estada) => string; cls: string }> = {
  ALLARGA: { txt: () => 'Allarga', cls: 'bg-green-100 text-green-800' },
  MARXA: { txt: (e) => (e.sortidaProbable ? `Marxa abans, el ${dc(e.sortidaProbable)}` : 'Marxa'), cls: 'bg-slate-200 text-slate-800' },
  APLACAT: { txt: (e) => `Ho dirà el ${e.aplacatFins ? dc(e.aplacatFins) : '—'}`, cls: 'bg-sky-100 text-sky-900' },
  ESPERANT: { txt: () => 'Preguntat, esperant resposta', cls: 'bg-sky-100 text-sky-900' },
  TOCA: { txt: () => 'Toca preguntar si allarga', cls: 'bg-amber-100 text-amber-900' },
  PER_PREGUNTAR: { txt: (e) => `Preguntar el ${dc(e.dataProposada)}`, cls: 'bg-slate-100 text-slate-700' },
};

/** Estades en curs per habitació: dates, si allarga i el que queda per cobrar. */
export function EstadesMuse() {
  const [dades, setDades] = useState<{ avui: string; estades: Estada[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJSON<{ avui: string; estades: Estada[] }>('/api/muse/estades')
      .then(setDades)
      .catch((e) => setError(e instanceof ApiError ? e.message : 'No s’ha pogut carregar'));
  }, []);

  return (
    <div className="space-y-4">
      <CapMuse titol="Estades en curs" />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!dades && !error && <p className="text-sm text-slate-500">Carregant…</p>}
      {dades && dades.estades.length === 0 && <p className="text-sm text-slate-500">Ara no hi ha ningú.</p>}
      {dades && (
        <div className="grid gap-3 lg:grid-cols-2">
          {dades.estades.map((e) => {
            const s = SITUACIO[e.situacio];
            return (
              <section key={e.id} className="space-y-2 rounded-xl border border-[#ece4da] bg-white p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-800">
                    {e.nom ? `${e.nom} · ` : ''}Hab. {e.habitacio ?? '—'}
                    <span className="ml-2 text-xs font-normal text-slate-500">{e.persones} {e.persones === 1 ? 'persona' : 'persones'}</span>
                  </h2>
                  <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', s.cls)}>{s.txt(e)}</span>
                </div>
                <p className="text-slate-700">
                  Del {dc(e.entrada)} al {dc(e.sortida)} · {e.nits} nits · {e.diesFalten === 0 ? 'surt avui' : `en queden ${e.diesFalten}`}
                </p>
                {e.canviHabitacio && (
                  <p className="text-xs text-slate-600">Canvia a la Hab. {e.canviHabitacio.a ?? '—'} el {dc(e.canviHabitacio.dia)}</p>
                )}
                {e.ampliacions.length > 0 && (
                  <p className="text-xs text-slate-600">Ha allargat {e.ampliacions.length === 1 ? 'un cop' : `${e.ampliacions.length} cops`} (des del {e.ampliacions.map(dc).join(', ')})</p>
                )}
                <p className="text-xs text-slate-600">
                  Pagat: <strong>{formatEur(e.pagat)}</strong>
                  {e.pendents.length > 0 && <> · Per cobrar: {e.pendents.map((p) => `${formatEur(p.import)} el ${dc(p.dia)}`).join(', ')}</>}
                </p>
                {e.passos.length > 0 && (
                  <ul className="border-t border-slate-100 pt-2 text-xs text-slate-500">
                    {e.passos.map((p, i) => <li key={i}>{dc(p.dia)} · {p.que}</li>)}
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
