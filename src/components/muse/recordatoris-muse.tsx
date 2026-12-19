'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { getJSON, patchJSON, postJSON, putJSON, ApiError } from '@/lib/api';
import { dataCurta, textQuan, diesEntre, DIES_ABANS_PROPOSATS } from '@/lib/recordatoris';
import { cn } from '@/lib/utils';

interface Rec {
  id: string;
  titol: string;
  notes: string | null;
  data: string;
  hora: string | null;
  repeticioCada: number | null;
  repeticioUnitat: string | null;
  repeticio: string;
  diesAbans: number[];
  avisos: string;
  ajornatFins: string | null;
  fet: boolean;
  tocaAra: boolean;
  lligat: boolean;
  queFer: string | null;
  estadaFins: string | null;
}
interface Dades { avui: string; pendents: Rec[]; fets: Rec[] }

interface Form {
  id: string | null;
  titol: string;
  notes: string;
  data: string;
  hora: string;
  repeteix: boolean;
  cada: string;
  unitat: 'SETMANES' | 'MESOS' | 'ANYS';
  diesAbans: number[];
}

const buit = (avui: string): Form => ({ id: null, titol: '', notes: '', data: avui, hora: '', repeteix: false, cada: '1', unitat: 'MESOS', diesAbans: [1] });

/** Recordatoris de Muse: veure, crear, editar, «Fet» i «Recorda-m'ho en 3 dies». No pot esborrar. */
export function RecordatorisMuse() {
  const [dades, setDades] = useState<Dades | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [fent, setFent] = useState(false);

  const carrega = useCallback(async () => {
    try {
      setDades(await getJSON<Dades>('/api/muse/recordatoris'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No s’han pogut carregar');
    }
  }, []);
  useEffect(() => { void carrega(); }, [carrega]);

  async function fes(fn: () => Promise<unknown>) {
    setFent(true);
    setError(null);
    try {
      await fn();
      await carrega();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No s’ha pogut fer');
      return false;
    } finally {
      setFent(false);
    }
  }

  async function desa() {
    if (!form) return;
    const body = {
      titol: form.titol,
      notes: form.notes || null,
      data: form.data,
      hora: form.hora || null,
      repeticioCada: form.repeteix ? Number(form.cada) || 1 : null,
      repeticioUnitat: form.repeteix ? form.unitat : null,
      diesAbans: form.diesAbans,
    };
    const ok = await fes(() => (form.id ? putJSON(`/api/muse/recordatoris/${form.id}`, body) : postJSON('/api/muse/recordatoris', body)));
    if (ok) setForm(null);
  }

  function edita(r: Rec) {
    setForm({
      id: r.id,
      titol: r.titol,
      notes: r.notes ?? '',
      data: r.data,
      hora: r.hora ?? '',
      repeteix: !!r.repeticioCada,
      cada: String(r.repeticioCada ?? 1),
      unitat: (r.repeticioUnitat as Form['unitat']) ?? 'MESOS',
      diesAbans: r.diesAbans,
    });
  }

  if (!dades) return <p className="text-sm text-slate-500">{error ?? 'Carregant…'}</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="ui-page-title font-serif text-3xl font-semibold">Recordatoris</h1>
        {!form && <Button onClick={() => setForm(buit(dades.avui))}>+ Nou recordatori</Button>}
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {form && (
        <section className="space-y-3 rounded-xl border border-brand-200 bg-white p-4">
          <h2 className="ui-card-title text-xs font-bold uppercase tracking-wide text-brand-700">{form.id ? 'Editar el recordatori' : 'Nou recordatori'}</h2>
          <label className="block text-sm">
            <span className="ui-label mb-1 block text-xs font-medium text-slate-500">Què s’ha de recordar</span>
            <Input value={form.titol} maxLength={200} onChange={(e) => setForm({ ...form, titol: e.target.value })} />
          </label>
          <label className="block text-sm">
            <span className="ui-label mb-1 block text-xs font-medium text-slate-500">Notes (opcional)</span>
            <textarea
              value={form.notes}
              maxLength={2000}
              rows={2}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="text-sm">
              <span className="ui-label mb-1 block text-xs font-medium text-slate-500">Dia</span>
              <Input type="date" value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} />
            </label>
            <label className="text-sm">
              <span className="ui-label mb-1 block text-xs font-medium text-slate-500">Hora (opcional)</span>
              <Input type="time" value={form.hora} onChange={(e) => setForm({ ...form, hora: e.target.value })} />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex min-h-10 items-center gap-2">
              <input type="checkbox" checked={form.repeteix} onChange={(e) => setForm({ ...form, repeteix: e.target.checked })} />
              Es repeteix
            </label>
            {form.repeteix && (
              <>
                <label>
                  <span className="ui-label mb-1 block text-xs font-medium text-slate-500">Cada</span>
                  <Input type="number" min={1} max={120} className="w-20" value={form.cada} onChange={(e) => setForm({ ...form, cada: e.target.value })} />
                </label>
                <label>
                  <span className="sr-only">Unitat</span>
                  <Select value={form.unitat} onChange={(e) => setForm({ ...form, unitat: e.target.value as Form['unitat'] })}>
                    <option value="SETMANES">setmanes</option>
                    <option value="MESOS">mesos</option>
                    <option value="ANYS">anys</option>
                  </Select>
                </label>
              </>
            )}
          </div>
          <fieldset className="text-sm">
            <legend className="ui-label mb-1 text-xs font-medium text-slate-500">Avisar</legend>
            <div className="flex flex-wrap gap-2">
              {DIES_ABANS_PROPOSATS.map((d) => {
                const on = form.diesAbans.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setForm({ ...form, diesAbans: on ? form.diesAbans.filter((x) => x !== d) : [...form.diesAbans, d] })}
                    className={cn('min-h-10 rounded-lg border px-3', on ? 'border-brand-700 bg-brand-50 font-semibold text-brand-800' : 'border-slate-300 text-slate-600')}
                  >
                    {d === 0 ? 'el mateix dia' : `${d} ${d === 1 ? 'dia' : 'dies'} abans`}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button onClick={desa} disabled={fent || !form.titol.trim()}>Desar</Button>
            <Button variant="outline" onClick={() => setForm(null)} disabled={fent}>Cancel·lar</Button>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-xl border border-[#ece4da] bg-white">
        <h2 className="ui-card-title border-b border-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-wide text-brand-700">Pendents</h2>
        {dades.pendents.length === 0 && <p className="px-4 py-3 text-sm text-slate-500">No n’hi ha cap.</p>}
        <ul>
          {dades.pendents.map((r) => {
            const dies = diesEntre(dades.avui, r.ajornatFins ?? r.data);
            return (
              <li key={r.id} className={cn('flex flex-wrap items-center gap-3 border-b border-slate-50 px-4 py-3 text-sm', r.tocaAra && 'bg-amber-50/60')}>
                <span className="w-28 shrink-0 text-slate-500">
                  {dataCurta(r.data).slice(0, 5)}{r.hora ? ` ${r.hora}` : ''}
                  <span className="block text-xs">{textQuan(dies)}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="font-semibold">{r.titol}</strong>
                  <span className="block text-xs text-slate-500">
                    {r.lligat
                      ? [r.queFer, r.estadaFins ? `estada fins al ${dataCurta(r.estadaFins).slice(0, 5)}` : null].filter(Boolean).join(' · ')
                      : [r.repeticio, `avís ${r.avisos}`, r.notes].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {r.lligat ? (
                  <span className="text-xs text-slate-400">D’una estada: només es pot veure</span>
                ) : (
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => edita(r)} disabled={fent}>Editar</Button>
                    <Button size="sm" variant="outline" onClick={() => fes(() => patchJSON(`/api/muse/recordatoris/${r.id}`, { accio: 'AJORNA', dies: 3 }))} disabled={fent}>
                      D’aquí a 3 dies
                    </Button>
                    <Button size="sm" onClick={() => fes(() => patchJSON(`/api/muse/recordatoris/${r.id}`, { accio: 'FET' }))} disabled={fent}>Fet</Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {dades.fets.length > 0 && (
        <details className="rounded-xl border border-[#ece4da] bg-white px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-slate-600">Fets últimament ({dades.fets.length})</summary>
          <ul className="mt-2 space-y-1 text-slate-600">
            {dades.fets.map((r) => (
              <li key={r.id}>{dataCurta(r.data).slice(0, 5)} · {r.titol}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
