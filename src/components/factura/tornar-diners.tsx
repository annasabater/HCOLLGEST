'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { ApiError, postJSON } from '@/lib/api';
import { formatEur } from '@/lib/utils';
import { toISODate } from '@/lib/dates';
import { METODE_COBRAMENT_LABELS, metodeCobramentValues } from '@/lib/validation/enums';

/**
 * «Tornar diners» (Pagaments i fiances): torna diners a l'hoste sense que hagi
 * marxat, p. ex. perquè entra més tard. Queda com a devolució (pagament negatiu)
 * i a «Facturació» surt «Factura rectificativa». Si marxa abans, millor «Ha marxat».
 */
export function TornarDiners({
  estanciaId,
  pagaments,
}: {
  estanciaId: string;
  pagaments: { import: number; data: string }[];
}) {
  const router = useRouter();
  const [obert, setObert] = useState(false);
  const [importVal, setImportVal] = useState('');
  const [metode, setMetode] = useState<string>('EFECTIU');
  const [motiu, setMotiu] = useState('canvi de dates de l’estada');
  const [dia, setDia] = useState(() => toISODate(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const net = pagaments.reduce((a, p) => a + p.import, 0);
  const valor = Number(importVal.replace(',', '.'));
  const massa = valor > net + 0.005;

  if (net <= 0) return null; // no hi ha res per tornar

  async function desa(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJSON(`/api/estancies/${estanciaId}/devolucio`, { import: valor, metode, motiu, data: dia });
      setObert(false);
      setImportVal('');
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut desar la devolució');
    } finally {
      setBusy(false);
    }
  }

  if (!obert) {
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setError(null);
          setDia(toISODate(new Date()));
          setObert(true);
        }}
        title="Li tornes diners sense que hagi marxat (p. ex. entra més tard). Si marxa abans, fes «Ha marxat»."
      >
        <Undo2 className="h-4 w-4" /> Tornar diners
      </Button>
    );
  }

  return (
    <form onSubmit={desa} className="w-full space-y-3 rounded-lg border border-amber-300 bg-amber-50/40 p-3">
      <p className="text-sm font-semibold text-slate-800">Tornar diners</p>
      <p className="text-xs text-slate-600">
        Per quan li tornes una part sense que hagi marxat (p. ex. entra més tard). Si marxa abans, fes-ho amb «Ha marxat».
        Ha pagat <b>{formatEur(net)}</b> en total.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Import que tornes (€)
          <Input
            inputMode="decimal"
            className="h-9 w-32 text-right"
            value={importVal}
            onChange={(e) => setImportVal(e.target.value.replace(/[^\d.,]/g, ''))}
            placeholder="0,00"
            autoFocus
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Com li tornes
          <Select className="h-9 w-40" value={metode} onChange={(e) => setMetode(e.target.value)}>
            {metodeCobramentValues.map((m) => (
              <option key={m} value={m}>
                {METODE_COBRAMENT_LABELS[m]}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-slate-600">
          Dia que li tornes
          <Input type="date" className="h-9 w-40" value={dia} onChange={(e) => setDia(e.target.value)} />
        </label>
        <label className="grid min-w-48 flex-1 gap-1 text-xs font-medium text-slate-600">
          Motiu
          <Input className="h-9" value={motiu} onChange={(e) => setMotiu(e.target.value)} maxLength={200} />
        </label>
      </div>
      {massa && <p className="text-xs text-red-600">No pots tornar més del que ha pagat ({formatEur(net)}).</p>}
      <p className="text-xs text-slate-500">
        Es desa com a pagament negatiu amb el dia que li tornes. Al balanç per mesos es reparteix igual que el pagament,
        així cada mes queda net. Després, a «Facturació», fes «Factura rectificativa».
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !(valor > 0) || massa || !dia}>
          {busy ? 'Desant…' : 'Desar devolució'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setObert(false)}>
          Cancel·lar
        </Button>
      </div>
    </form>
  );
}
