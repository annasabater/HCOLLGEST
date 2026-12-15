'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { getJSON } from '@/lib/api';
import { EnquestaNetejaBoto } from '@/components/neteja/enquesta-neteja-boto';

interface HosteAra {
  estanciaId: string;
  habitacio: string | null;
  nom: string;
  neteja: { data: string; treballador: string | null } | null;
}
interface Enviada {
  id: string;
  estanciaId: string;
  hoste: string;
  enviadaAt: string;
  puntuacio: number | null;
  comentari: string | null;
  respostaAt: string | null;
  habitacio: string | null;
  treballador: string | null;
}
interface Panell {
  hostes: HosteAra[];
  enviades: Enviada[];
  mitjana: number | null;
  respostes: number;
}

const DIES = ['dg', 'dl', 'dt', 'dc', 'dj', 'dv', 'ds'];
/** «dl 14/12» a partir d'un dia ISO (yyyy-mm-dd). */
const diaCurt = (iso: string) => {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return `${DIES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
};
const dataCurta = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const estrelles = (n: number) => '★★★★★☆☆☆☆☆'.slice(5 - n, 10 - n);

/**
 * Neteja → «Enquestes»: els hostes que hi són ara (per enviar o recordar
 * l'enquesta quan es vulgui) i totes les enquestes enviades, també les que esperen.
 */
export function EnquestesPanell() {
  const [panell, setPanell] = useState<Panell | null>(null);
  const [error, setError] = useState(false);

  const carrega = useCallback(() => {
    getJSON<Panell>('/api/neteja/enquestes?panell=1')
      .then((p) => {
        setPanell(p);
        setError(false);
      })
      .catch(() => setError(true));
  }, []);
  useEffect(() => carrega(), [carrega]);

  if (error) return <p className="text-sm text-red-600">No s’han pogut carregar les enquestes.</p>;
  if (!panell) return <p className="text-sm text-slate-500">Carregant…</p>;

  const esperant = panell.enviades.filter((e) => e.puntuacio == null).length;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Hostes que hi són ara</CardTitle>
        </CardHeader>
        <CardBody className="p-0">
          {panell.hostes.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">Ara mateix no hi ha cap hoste.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {panell.hostes.map((h) => (
                <li key={h.estanciaId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <Link href={`/estancies/${h.estanciaId}`} className="min-w-48 text-sm font-semibold text-slate-800 hover:text-brand-700">
                    Hab. {h.habitacio ?? '—'} · {h.nom}
                  </Link>
                  <span className="min-w-56 text-xs text-slate-500">
                    {h.neteja
                      ? `neteja feta ${diaCurt(h.neteja.data)}${h.neteja.treballador ? ` (${h.neteja.treballador})` : ''}`
                      : 'cap neteja els últims 7 dies'}
                  </span>
                  <span className="ml-auto">
                    <EnquestaNetejaBoto estanciaId={h.estanciaId} onEnviada={carrega} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Enviades</CardTitle>
          <span className="text-xs text-slate-600">
            {panell.mitjana != null && (
              <>
                Mitjana: <b className="text-amber-700">{panell.mitjana.toFixed(1).replace('.', ',')} ★</b> ·{' '}
              </>
            )}
            {panell.respostes} {panell.respostes === 1 ? 'resposta' : 'respostes'}
            {esperant > 0 && <> · {esperant} esperant</>}
          </span>
        </CardHeader>
        <CardBody className="p-0">
          {panell.enviades.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">Encara no n’has enviat cap.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {panell.enviades.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
                  <span className="w-12 text-xs tabular-nums text-slate-500">{dataCurta(e.enviadaAt)}</span>
                  <Link href={`/estancies/${e.estanciaId}`} className="min-w-44 text-slate-800 hover:text-brand-700">
                    Hab. {e.habitacio ?? '—'} · {e.hoste}
                  </Link>
                  <span className="min-w-20 text-xs text-slate-500">{e.treballador ?? ''}</span>
                  {e.puntuacio != null ? (
                    <span className="font-semibold text-amber-700">{estrelles(e.puntuacio)}</span>
                  ) : (
                    <span className="text-xs text-slate-500">esperant</span>
                  )}
                  {e.comentari && <span className="basis-full pl-16 text-xs italic text-slate-600 sm:basis-auto sm:pl-0">«{e.comentari}»</span>}
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-slate-100 px-5 py-3 text-right">
            <Link href="/valoracions?tab=neteja" className="text-xs font-bold text-brand-700 hover:underline">
              Veure les respostes a Valoracions →
            </Link>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
