'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, FileText, X } from 'lucide-react';
import { getJSON } from '@/lib/api';
import { toISODate } from '@/lib/dates';
import { rangPeriode, type TipusPeriode } from '@/lib/periode';
import { nomPropi } from '@/lib/nom-propi';
import { classePdf } from '@/components/ui/boto-pdf';
import { Input } from '@/components/ui/input';
import { Segmentat } from '@/components/ui/navegador-periode';
import { cn } from '@/lib/utils';
import { ESTAT_LLISTAT, type EstatLlistat, type FiltreEstat, type OrdreLlistat } from '@/lib/llistat-estades';

interface Fila {
  clau: string;
  numero: string | null;
  habitacions: string[];
  persones: string[];
  entrada: string | null;
  sortida: string | null;
  estat: EstatLlistat;
}

type Tipus = 'tot' | TipusPeriode | 'per';

const TIPUS: { valor: Tipus; label: string }[] = [
  { valor: 'tot', label: 'Totes' },
  { valor: 'any', label: 'Any' },
  { valor: 'tri', label: 'Trimestre' },
  { valor: 'mes', label: 'Mes' },
  { valor: 'per', label: 'Des de – fins a' },
];
const ESTATS: { valor: FiltreEstat; label: string }[] = [
  { valor: 'EN_CURS', label: 'En curs' },
  { valor: 'RESERVA', label: 'Reserves' },
  { valor: 'FINALITZADA', label: 'Finalitzades' },
  { valor: 'CANCELLADA', label: 'Cancel·lades' },
];
const ORDRES: { valor: OrdreLlistat; label: string }[] = [
  { valor: 'entrada', label: "Per data d'entrada" },
  { valor: 'contracte', label: 'Per número de contracte' },
  { valor: 'habitacio', label: 'Per habitació' },
  { valor: 'nom', label: 'Per nom del client' },
];

const dc = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—');

/** Període sencer (fins a l'últim dia natural, no fins avui: així hi surten les reserves). */
function rangSencer(t: TipusPeriode, off: number, avui: string) {
  const r = rangPeriode(t, off, avui);
  const [y, m] = r.desde.split('-').map(Number) as [number, number];
  const mesos = t === 'mes' ? 1 : t === 'tri' ? 3 : 12;
  const fins = new Date(Date.UTC(y, m - 1 + mesos, 0)).toISOString().slice(0, 10);
  return { desde: r.desde, fins, etiqueta: r.etiqueta };
}

const Titol = ({ children }: { children: ReactNode }) => (
  <span className="ui-label text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-500">{children}</span>
);

/**
 * Botó «Imprimir / PDF» de la llista d'Estades: obre un panell per triar el període
 * (totes, any, trimestre, mes o des de – fins a), quines (en curs, reserves…), què hi
 * surt, l'ordre i les estades una a una. Fa el full A4 de `/imprimir/estades`.
 * Les estades que es treuen NO es recorden: només valen per a aquesta impressió.
 */
export function ImprimirEstades({ potDocument }: { potDocument: boolean }) {
  const avui = toISODate(new Date());
  const [obert, setObert] = useState(false);
  const [tipus, setTipus] = useState<Tipus>('any');
  const [off, setOff] = useState(0);
  const [rang, setRang] = useState({ desde: `${avui.slice(0, 4)}-01-01`, fins: avui });
  const [estats, setEstats] = useState<FiltreEstat[]>(['EN_CURS', 'RESERVA', 'FINALITZADA']);
  const [ordre, setOrdre] = useState<OrdreLlistat>('entrada');
  const [col, setCol] = useState({ tel: false, doc: false, imp: false });
  const [agrupar, setAgrupar] = useState(false);
  const [files, setFiles] = useState<Fila[]>([]);
  const [tretes, setTretes] = useState<Set<string>>(new Set());
  const [carregant, setCarregant] = useState(false);

  const periode = useMemo(() => {
    if (tipus === 'tot') return { desde: null, fins: null, etiqueta: 'Totes' };
    if (tipus === 'per') return { ...rang, etiqueta: '' };
    return rangSencer(tipus, off, avui);
  }, [tipus, off, rang, avui]);

  useEffect(() => {
    if (!obert) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setObert(false); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [obert]);

  const filtres = useMemo(() => {
    const q = new URLSearchParams();
    if (periode.desde) q.set('desde', periode.desde);
    if (periode.fins) q.set('fins', periode.fins);
    q.set('estats', estats.join(','));
    q.set('ordre', ordre);
    if (agrupar) q.set('agrupa', '1');
    return q;
  }, [periode.desde, periode.fins, estats, ordre, agrupar]);

  useEffect(() => {
    if (!obert) return;
    let viu = true;
    setCarregant(true);
    getJSON<Fila[]>(`/api/estancies/llistat?${filtres.toString()}`)
      .then((r) => { if (viu) { setFiles(r); setTretes(new Set()); } })
      .catch(() => viu && setFiles([]))
      .finally(() => viu && setCarregant(false));
    return () => { viu = false; };
  }, [obert, filtres]);

  const triades = files.length - files.filter((f) => tretes.has(f.clau)).length;
  const url = useMemo(() => {
    const q = new URLSearchParams(filtres);
    const fora = files.filter((f) => tretes.has(f.clau)).map((f) => f.clau);
    if (fora.length && triades > 0) {
      // La llista més curta: les triades o les tretes.
      if (triades < fora.length) q.set('contractes', files.filter((f) => !tretes.has(f.clau)).map((f) => f.clau).join(','));
      else q.set('treure', fora.join(','));
    }
    if (col.tel) q.set('tel', '1');
    if (col.doc && potDocument) q.set('doc', '1');
    if (col.imp) q.set('imp', '1');
    return `/imprimir/estades?${q.toString()}`;
  }, [filtres, files, tretes, triades, col, potDocument]);

  const imprimeix = () => {
    // Al mòbil (i a l'app de la pantalla d'inici) s'obre a la mateixa finestra.
    const tactil = window.matchMedia('(pointer: coarse)').matches;
    if (tactil) window.location.href = `${url}&auto=1`;
    else window.open(`${url}&auto=1`, '_blank');
  };

  const alternaEstat = (e: FiltreEstat) =>
    setEstats((v) => (v.includes(e) ? v.filter((x) => x !== e) : ESTATS.map((x) => x.valor).filter((x) => x === e || v.includes(x))));
  const alterna = (clau: string) =>
    setTretes((s) => { const n = new Set(s); if (n.has(clau)) n.delete(clau); else n.add(clau); return n; });
  const totes = tretes.size === 0;

  const fletxa = 'grid w-9 place-items-center text-slate-700 hover:bg-slate-50 hover:text-brand-700';

  return (
    <div className="relative">
      <button type="button" onClick={() => setObert((o) => !o)} aria-expanded={obert} className={classePdf('md')}>
        <FileText className="h-4 w-4" /> Imprimir / PDF
      </button>

      {obert && (
        // Finestra centrada sobre la pantalla (no penjada del botó): així no la talla el menú lateral.
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-3 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) setObert(false); }}>
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Imprimir estades"
          className="ui-card my-auto w-full max-w-5xl border border-slate-300 bg-white text-left shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="ui-card-title text-[11.5px] font-bold uppercase tracking-[0.14em] text-brand-700">Imprimir estades</h2>
            <button type="button" onClick={() => setObert(false)} aria-label="Tancar" className="grid h-9 w-9 place-items-center text-slate-500 hover:bg-slate-50 hover:text-slate-900">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-7 p-5">
            <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-5">
              <div className="flex flex-col gap-2">
                <Titol>Període</Titol>
                <div className="max-w-full self-start overflow-x-auto">
                  <Segmentat etiqueta="Període" opcions={TIPUS} valor={tipus} onChange={(t) => { setTipus(t); setOff(0); }} />
                </div>
                {(tipus === 'any' || tipus === 'tri' || tipus === 'mes') && (
                  <div className="flex h-10 items-stretch self-start overflow-hidden rounded-lg border border-slate-300 bg-white ui-card">
                    <button type="button" aria-label="Període anterior" onClick={() => setOff((o) => o - 1)} className={cn(fletxa, 'border-r border-slate-200')}>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => setOff(0)} className="min-w-[10rem] px-3 text-sm font-bold text-slate-900 hover:bg-slate-50" title="Tornar al període actual">
                      {periode.etiqueta}
                    </button>
                    <button type="button" aria-label="Període següent" onClick={() => setOff((o) => o + 1)} className={cn(fletxa, 'border-l border-slate-200')}>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
                {tipus === 'per' ? (
                  <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
                    <label className="flex items-center gap-1.5">Des de
                      <Input type="date" value={rang.desde} max={rang.fins} onChange={(e) => e.target.value && setRang((r) => ({ ...r, desde: e.target.value }))} className="h-10 w-40" />
                    </label>
                    <label className="flex items-center gap-1.5">fins a
                      <Input type="date" value={rang.fins} min={rang.desde} onChange={(e) => e.target.value && setRang((r) => ({ ...r, fins: e.target.value }))} className="h-10 w-40" />
                    </label>
                  </div>
                ) : (
                  <p className="text-[13px] text-slate-500">
                    {periode.desde && periode.fins ? `Del ${dc(periode.desde)} al ${dc(periode.fins)}` : 'Totes les estades, des de la primera'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-x-8 gap-y-4">
                <fieldset className="flex min-w-[10rem] flex-col gap-1">
                  <legend className="mb-1"><Titol>Quines</Titol></legend>
                  {ESTATS.map((e) => (
                    <label key={e.valor} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm text-slate-800">
                      <input type="checkbox" checked={estats.includes(e.valor)} onChange={() => alternaEstat(e.valor)} className="h-4 w-4 accent-brand-700" />
                      {e.label}
                    </label>
                  ))}
                </fieldset>
                <fieldset className="flex min-w-[12rem] flex-col gap-1">
                  <legend className="mb-1"><Titol>Què hi surt</Titol></legend>
                  <span className="flex min-h-8 items-center text-sm text-slate-500">Tots els clients de l&apos;estada</span>
                  <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm text-slate-800">
                    <input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)} className="h-4 w-4 accent-brand-700" /> Ajunta les ampliacions en una fila
                  </label>
                  <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm text-slate-800">
                    <input type="checkbox" checked={col.tel} onChange={(e) => setCol((c) => ({ ...c, tel: e.target.checked }))} className="h-4 w-4 accent-brand-700" /> Telèfon
                  </label>
                  {potDocument && (
                    <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm text-slate-800">
                      <input type="checkbox" checked={col.doc} onChange={(e) => setCol((c) => ({ ...c, doc: e.target.checked }))} className="h-4 w-4 accent-brand-700" /> Document (DNI / passaport)
                    </label>
                  )}
                  <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm text-slate-800">
                    <input type="checkbox" checked={col.imp} onChange={(e) => setCol((c) => ({ ...c, imp: e.target.checked }))} className="h-4 w-4 accent-brand-700" /> Import cobrat
                  </label>
                </fieldset>
                <label className="flex min-w-[11rem] flex-col gap-2">
                  <Titol>Ordre</Titol>
                  <select value={ordre} onChange={(e) => setOrdre(e.target.value as OrdreLlistat)} className="h-10 border border-slate-300 bg-white px-2 text-sm">
                    {ORDRES.map((o) => <option key={o.valor} value={o.valor}>{o.label}</option>)}
                  </select>
                </label>
              </div>
            </div>

            <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <Titol>Estades del període</Titol>
                <button
                  type="button"
                  disabled={files.length === 0}
                  onClick={() => setTretes(totes ? new Set(files.map((f) => f.clau)) : new Set())}
                  className="text-[13px] font-semibold text-brand-700 hover:underline disabled:opacity-40"
                >
                  {totes ? 'Treu-les totes' : 'Tria-les totes'}
                </button>
              </div>
              <span className="text-[12.5px] text-slate-500">{carregant ? 'Carregant…' : `${files.length} estades · ${triades} triades`}</span>
              <ul className="max-h-[min(22rem,45vh)] overflow-y-auto border border-slate-200">
                {files.map((f) => {
                  const e = ESTAT_LLISTAT[f.estat];
                  return (
                    <li key={f.clau} className="border-b border-slate-100 last:border-b-0">
                      <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-slate-50">
                        <input type="checkbox" checked={!tretes.has(f.clau)} onChange={() => alterna(f.clau)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-700" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: e.punt }} />
                            <span className="truncate">{f.persones.map(nomPropi).join(', ') || '—'}</span>
                          </span>
                          <span className="block text-xs text-slate-500">
                            {e.label}{f.estat === 'FIANCA' ? ' (fiança)' : f.estat === 'DIPOSIT' ? ' (dipòsit)' : ''} · {f.numero ? `Contracte ${f.numero}` : 'Sense contracte'}
                            {f.habitacions.length ? ` · Hab. ${f.habitacions.join('/')}` : ''} · {dc(f.entrada)} → {dc(f.sortida)}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
                {!carregant && files.length === 0 && <li className="px-3 py-4 text-sm text-slate-400">Cap estada amb aquests filtres.</li>}
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50 px-5 py-3">
            <span className="mr-auto text-[13px] text-slate-600">
              {triades} {triades === 1 ? 'estada' : 'estades'}
              {periode.desde && periode.fins ? ` · del ${dc(periode.desde)} al ${dc(periode.fins)}` : ' · totes'}
            </span>
            <a
              href={url}
              target="_blank"
              rel="noopener"
              aria-disabled={triades === 0}
              className={cn('inline-flex h-10 items-center border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50', triades === 0 && 'pointer-events-none opacity-50')}
            >
              Veure el PDF
            </a>
            <a
              href={`${url}&format=csv`}
              aria-disabled={triades === 0}
              className={cn('inline-flex h-10 items-center border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50', triades === 0 && 'pointer-events-none opacity-50')}
            >
              Excel
            </a>
            <button type="button" onClick={imprimeix} disabled={triades === 0} className="inline-flex h-10 items-center gap-1.5 bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
              <FileText className="h-4 w-4" /> Imprimir / desar PDF
            </button>
          </div>
        </section>
        </div>
      )}
    </div>
  );
}
