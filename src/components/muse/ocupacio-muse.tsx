'use client';

import { useEffect, useState } from 'react';
import { getJSON, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { CapMuse, Navegador } from './navegador';
import { avuiMadrid, dc, diesEntre, mesRang, nomMes, sumaDies, sumaMesos } from './util';

interface Ocup { desde: string; fins: string; nom: string | null; reserva: boolean }
interface Dades { desde: string; fins: string; habitacions: { nom: string; tipus: string | null; ocupacions: Ocup[] }[] }

/** Ocupació del mes per habitació: barres «Ocupada del … al …», sense noms (o el de pila). */
export function OcupacioMuse() {
  const avui = avuiMadrid();
  const [mes, setMes] = useState(() => avui.slice(0, 7));
  const [dades, setDades] = useState<Dades | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { desde, fins: ultim } = mesRang(mes);
  const fins = sumaDies(ultim, 1); // el dia després de l'últim (nits del mes)
  const total = diesEntre(desde, fins);

  useEffect(() => {
    let cancel = false;
    setDades(null);
    getJSON<Dades>(`/api/muse/ocupacio?desde=${desde}&fins=${fins}`)
      .then((d) => { if (!cancel) setDades(d); })
      .catch((e) => { if (!cancel) setError(e instanceof ApiError ? e.message : 'No s’ha pogut carregar'); });
    return () => { cancel = true; };
  }, [desde, fins]);

  const pos = (o: Ocup) => {
    const a = Math.max(0, diesEntre(desde, o.desde));
    const b = Math.min(total, diesEntre(desde, o.fins));
    return { left: `${(a / total) * 100}%`, width: `${(Math.max(0, b - a) / total) * 100}%` };
  };
  const avuiPct = avui >= desde && avui < fins ? `${(diesEntre(desde, avui) / total) * 100}%` : null;

  return (
    <div className="space-y-4">
      <CapMuse titol="Ocupació">
        <Navegador text={nomMes(mes)} onAnterior={() => setMes(sumaMesos(mes, -1))} onSeguent={() => setMes(sumaMesos(mes, 1))} onAvui={() => setMes(avui.slice(0, 7))} />
      </CapMuse>
      <div className="flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1"><span className="h-3 w-5 rounded-sm bg-brand-600" /> Ocupada</span>
        <span className="flex items-center gap-1"><span className="h-3 w-5 rounded-sm bg-brand-200" /> Reserva (encara no ha entrat)</span>
        <span className="flex items-center gap-1"><span className="h-3 w-5 rounded-sm border border-green-600 bg-green-100" /> Lliure</span>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!dades && !error && <p className="text-sm text-slate-500">Carregant…</p>}
      {dades && (
        <div className="overflow-x-auto rounded-xl border border-[#ece4da] bg-white p-4">
          <div className="min-w-[680px] space-y-2">
            {dades.habitacions.map((h) => {
              const lliureTot = h.ocupacions.length === 0;
              return (
                <div key={h.nom} className="grid grid-cols-[110px_1fr] items-center gap-3 text-sm">
                  <span>
                    <strong className="text-slate-800">Hab. {h.nom}</strong>
                    {h.tipus && <span className="block text-xs text-slate-500">{h.tipus}</span>}
                  </span>
                  <div className="relative h-8 overflow-hidden rounded-md border border-green-600/40 bg-green-50">
                    {avuiPct && <span aria-hidden="true" className="absolute inset-y-0 z-10 w-0.5 bg-slate-800/60" style={{ left: avuiPct }} />}
                    {h.ocupacions.map((o, i) => (
                      <span
                        key={i}
                        title={`${o.nom ? `${o.nom} · ` : ''}del ${dc(o.desde)} al ${dc(o.fins)}`}
                        className={cn('absolute inset-y-0 flex items-center overflow-hidden whitespace-nowrap border-r border-white px-1.5 text-xs', o.reserva ? 'bg-brand-200 text-brand-900' : 'bg-brand-600 text-white')}
                        style={pos(o)}
                      >
                        {o.nom ? `${o.nom} · ` : ''}fins al {dc(o.fins)}
                      </span>
                    ))}
                    {lliureTot && <span className="absolute inset-0 flex items-center px-2 text-xs text-green-800">Lliure tot el mes</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500">La línia fosca és avui. Passa per sobre d’una barra per veure les dates exactes.</p>
        </div>
      )}
    </div>
  );
}
