'use client';

import { useEffect, useState } from 'react';
import { getJSON, ApiError } from '@/lib/api';
import { formatEur, cn } from '@/lib/utils';
import { METODE_COBRAMENT_LABELS } from '@/lib/validation/enums';
import { CapMuse, Navegador } from './navegador';
import { avuiMadrid, mesRang, MESOS, nomMes, sumaMesos } from './util';

interface Balanc {
  ingressos: number;
  retencions: number;
  despeses: number;
  despesesFianca: number;
  personal: number;
  benefici: number;
  ingressosPerMetode: Record<string, number>;
  despesesPerCategoria: { categoria: string; import: number }[];
  indicadors: { ocupacio: number; nitsOcupades: number; nitsDisponibles: number; preuMitjaNit: number; costPerNit: number; beneficiPerNit: number; duradaMitjana: number };
}
interface Mes { mes: number; ingressos: number; despeses: number; personal: number; benefici: number }
type Tipus = 'mes' | 'any';
type Criteri = 'dies' | 'caixa';

/** Balanç per a Muse: només totals (sense cobraments amb nom ni el de cada treballadora). */
export function BalancMuse() {
  const avui = avuiMadrid();
  const [tipus, setTipus] = useState<Tipus>('mes');
  const [mes, setMes] = useState(() => avui.slice(0, 7));
  const [any, setAny] = useState(() => Number(avui.slice(0, 4)));
  const [criteri, setCriteri] = useState<Criteri>('dies');
  const [dades, setDades] = useState<Balanc | null>(null);
  const [mesos, setMesos] = useState<Mes[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rang = tipus === 'mes' ? mesRang(mes) : { desde: `${any}-01-01`, fins: `${any}-12-31` };
  // Com al Balanç: el període d'ara s'acaba avui.
  const fins = rang.fins > avui && rang.desde <= avui ? avui : rang.fins;

  useEffect(() => {
    let cancel = false;
    setDades(null);
    setError(null);
    getJSON<Balanc>(`/api/muse/balanc?desde=${rang.desde}&fins=${fins}&criteri=${criteri}`)
      .then((d) => { if (!cancel) setDades(d); })
      .catch((e) => { if (!cancel) setError(e instanceof ApiError ? e.message : 'No s’ha pogut carregar'); });
    return () => { cancel = true; };
  }, [rang.desde, fins, criteri]);

  useEffect(() => {
    if (tipus !== 'any') return;
    let cancel = false;
    setMesos(null);
    getJSON<{ mesos: Mes[] }>(`/api/muse/balanc?any=${any}&criteri=${criteri}`)
      .then((d) => { if (!cancel) setMesos(d.mesos); })
      .catch(() => { if (!cancel) setMesos([]); });
    return () => { cancel = true; };
  }, [tipus, any, criteri]);

  const seg = (actiu: boolean) => cn('min-h-10 rounded-md px-3 text-sm', actiu ? 'bg-brand-700 font-medium text-white' : 'text-slate-600 hover:text-slate-800');

  return (
    <div className="space-y-4">
      <CapMuse titol="Balanç">
        <Navegador
          text={tipus === 'mes' ? nomMes(mes) : String(any)}
          onAnterior={() => (tipus === 'mes' ? setMes(sumaMesos(mes, -1)) : setAny(any - 1))}
          onSeguent={() => (tipus === 'mes' ? setMes(sumaMesos(mes, 1)) : setAny(any + 1))}
          onAvui={() => { setMes(avui.slice(0, 7)); setAny(Number(avui.slice(0, 4))); }}
        />
      </CapMuse>

      <div className="flex flex-wrap gap-3">
        <div role="group" aria-label="Període" className="ui-segmentat flex gap-1 rounded-lg bg-slate-100 p-1">
          <button type="button" aria-pressed={tipus === 'mes'} className={seg(tipus === 'mes')} onClick={() => setTipus('mes')}>Mes</button>
          <button type="button" aria-pressed={tipus === 'any'} className={seg(tipus === 'any')} onClick={() => setTipus('any')}>Any</button>
        </div>
        <div role="group" aria-label="Com es compten els ingressos" className="ui-segmentat flex gap-1 rounded-lg bg-slate-100 p-1">
          <button type="button" aria-pressed={criteri === 'dies'} className={seg(criteri === 'dies')} onClick={() => setCriteri('dies')}>Per dies</button>
          <button type="button" aria-pressed={criteri === 'caixa'} className={seg(criteri === 'caixa')} onClick={() => setCriteri('caixa')}>Per dia de pagament</button>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        {criteri === 'dies'
          ? 'Per dies: cada pagament es reparteix entre les nits que paga (com el «Balanç per dies»).'
          : 'Per dia de pagament: cada pagament compta el dia que entra (com el «Balanç fiscal»).'}
        {fins !== rang.fins && ` Fins avui (${fins.slice(8, 10)}/${fins.slice(5, 7)}).`}
      </p>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!dades && !error && <p className="text-sm text-slate-500">Carregant…</p>}
      {dades && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Ingressos', dades.ingressos, 'text-green-700'],
              ['Despeses', dades.despeses, 'text-red-700'],
              ['Personal', dades.personal, 'text-red-700'],
              ['Benefici', dades.benefici, dades.benefici >= 0 ? 'text-brand-800' : 'text-red-700'],
            ].map(([t, v, c]) => (
              <div key={t as string} className="rounded-xl border border-[#ece4da] bg-white p-4">
                <span className="ui-label text-xs font-medium text-slate-500">{t}</span>
                <span className={cn('block font-serif text-2xl font-bold', c as string)}>{formatEur(v as number)}</span>
              </div>
            ))}
          </div>
          {(dades.retencions > 0 || dades.despesesFianca > 0) && (
            <p className="text-xs text-slate-600">
              A part (no compten al benefici): fiances rebudes en custòdia {formatEur(dades.retencions)} · fiances pagades {formatEur(dades.despesesFianca)}.
            </p>
          )}

          <div className="grid gap-3 lg:grid-cols-3">
            <section className="rounded-xl border border-[#ece4da] bg-white p-4 text-sm">
              <h2 className="ui-card-title mb-2 text-xs font-bold uppercase tracking-wide text-brand-700">Ingressos per forma de cobrament</h2>
              <ul className="space-y-1">
                {Object.entries(dades.ingressosPerMetode).filter(([, v]) => v !== 0).map(([k, v]) => (
                  <li key={k} className="flex justify-between gap-2"><span>{METODE_COBRAMENT_LABELS[k as keyof typeof METODE_COBRAMENT_LABELS] ?? k}</span><strong>{formatEur(v)}</strong></li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl border border-[#ece4da] bg-white p-4 text-sm">
              <h2 className="ui-card-title mb-2 text-xs font-bold uppercase tracking-wide text-brand-700">Despeses per categoria</h2>
              {dades.despesesPerCategoria.length === 0 && <p className="text-xs text-slate-400">Cap</p>}
              <ul className="space-y-1">
                {dades.despesesPerCategoria.map((d) => (
                  <li key={d.categoria} className="flex justify-between gap-2"><span>{d.categoria}</span><strong>{formatEur(d.import)}</strong></li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl border border-[#ece4da] bg-white p-4 text-sm">
              <h2 className="ui-card-title mb-2 text-xs font-bold uppercase tracking-wide text-brand-700">L’hostal en xifres</h2>
              <ul className="space-y-1">
                <li className="flex justify-between"><span>Ocupació</span><strong>{dades.indicadors.ocupacio} %</strong></li>
                <li className="flex justify-between"><span>Nits ocupades</span><strong>{dades.indicadors.nitsOcupades} de {dades.indicadors.nitsDisponibles}</strong></li>
                <li className="flex justify-between"><span>Preu mitjà per nit</span><strong>{formatEur(dades.indicadors.preuMitjaNit)}</strong></li>
                <li className="flex justify-between"><span>Cost per nit</span><strong>{formatEur(dades.indicadors.costPerNit)}</strong></li>
                <li className="flex justify-between"><span>Benefici per nit</span><strong>{formatEur(dades.indicadors.beneficiPerNit)}</strong></li>
                <li className="flex justify-between"><span>Estada mitjana</span><strong>{dades.indicadors.duradaMitjana} nits</strong></li>
              </ul>
            </section>
          </div>
        </>
      )}

      {tipus === 'any' && (
        <section className="overflow-x-auto rounded-xl border border-[#ece4da] bg-white p-4 text-sm">
          <h2 className="ui-card-title mb-2 text-xs font-bold uppercase tracking-wide text-brand-700">Mes a mes</h2>
          {!mesos ? <p className="text-xs text-slate-500">Carregant…</p> : (
            <table className="w-full min-w-[520px]">
              <thead className="text-left text-xs text-slate-500">
                <tr><th className="py-1 font-medium">Mes</th><th className="text-right font-medium">Ingressos</th><th className="text-right font-medium">Despeses</th><th className="text-right font-medium">Personal</th><th className="text-right font-medium">Benefici</th></tr>
              </thead>
              <tbody>
                {mesos.map((m) => (
                  <tr key={m.mes} className="border-t border-slate-100">
                    <td className="py-1 capitalize">{MESOS[m.mes - 1]}</td>
                    <td className="text-right">{formatEur(m.ingressos)}</td>
                    <td className="text-right">{formatEur(m.despeses)}</td>
                    <td className="text-right">{formatEur(m.personal)}</td>
                    <td className={cn('text-right font-semibold', m.benefici < 0 && 'text-red-700')}>{formatEur(m.benefici)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
