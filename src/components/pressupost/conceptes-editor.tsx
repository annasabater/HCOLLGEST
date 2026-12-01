'use client';

import { Plus, Trash2, Copy, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { formatEur } from '@/lib/utils';
import { cn } from '@/lib/utils';

export interface LiniaEditable {
  descripcio: string;
  import: string;
}

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const importNum = (s: string) => parseFloat(s.replace(',', '.')) || 0;

export function totalsDe(linies: LiniaEditable[], ivaPercent: number) {
  const base = r2(linies.reduce((a, l) => a + importNum(l.import), 0));
  const iva = r2((base * (Number(ivaPercent) || 0)) / 100);
  return { base, iva, total: r2(base + iva) };
}

/**
 * Llista de conceptes d'una de les dues versions del pressupost (detall per a
 * nosaltres / el que s'envia al client), amb els totals. El % d'IVA és el mateix
 * per a les dues: només s'edita on `onIva` arriba.
 */
export function ConceptesEditor({
  titol,
  subtitol,
  versio,
  linies,
  onChange,
  ivaPercent,
  onIva,
  copia,
  peu,
  onImprimir,
  imprimintDesant = false,
}: {
  titol: string;
  subtitol: string;
  versio: 'detall' | 'client';
  linies: LiniaEditable[];
  onChange: (linies: LiniaEditable[]) => void;
  ivaPercent: number;
  onIva?: (pct: number) => void;
  copia?: { label: string; onClick: () => void };
  peu?: React.ReactNode;
  onImprimir?: () => void;
  imprimintDesant?: boolean;
}) {
  const totals = totalsDe(linies, ivaPercent);
  const setLinia = (i: number, patch: Partial<LiniaEditable>) => onChange(linies.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  return (
    <Card
      id={versio}
      className={cn(
        'scroll-mt-20 border-t-4',
        // El del client, del lila del pressupost imprès; el detall, gris (és intern).
        versio === 'client' ? 'border-t-[#574B90]' : 'border-t-slate-400',
      )}
    >
      <CardHeader className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle>
            <span className={versio === 'client' ? 'text-[#574B90]' : undefined}>{titol}</span>
          </CardTitle>
          <p className="text-xs text-slate-500">{subtitol}</p>
        </div>
        {onImprimir && (
          <Button type="button" variant="outline" size="sm" onClick={onImprimir} disabled={imprimintDesant} title="Desa i obre el full per imprimir o fer el PDF">
            <Printer className="h-4 w-4" /> {imprimintDesant ? 'Desant…' : 'Imprimir / PDF'}
          </Button>
        )}
      </CardHeader>
      <CardBody className="space-y-3">
        {linies.map((l, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_120px_auto]">
            <Field label={i === 0 ? 'Descripció' : undefined}>
              <Input value={l.descripcio} onChange={(e) => setLinia(i, { descripcio: e.target.value })} placeholder="Concepte…" />
            </Field>
            <Field label={i === 0 ? 'Import (€)' : undefined}>
              <Input inputMode="decimal" value={l.import} onChange={(e) => setLinia(i, { import: e.target.value })} placeholder="0,00" className="text-right" />
            </Field>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(linies.filter((_, k) => k !== i))} disabled={linies.length <= 1}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...linies, { descripcio: '', import: '' }])}>
            <Plus className="h-4 w-4" /> Afegir concepte
          </Button>
          {copia && (
            <Button type="button" variant="ghost" size="sm" onClick={copia.onClick}>
              <Copy className="h-4 w-4" /> {copia.label}
            </Button>
          )}
        </div>

        <div className="ml-auto w-full max-w-xs space-y-1 border-t border-slate-100 pt-3 text-sm">
          <div className="flex justify-between"><span className="text-slate-500">Base</span><span>{formatEur(totals.base)}</span></div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-slate-500">
              IVA
              {onIva ? (
                <>
                  <input
                    inputMode="decimal"
                    value={String(ivaPercent)}
                    onChange={(e) => onIva(Number(e.target.value.replace(',', '.')) || 0)}
                    className="w-12 rounded border border-slate-300 px-1 text-right"
                  />
                  %
                </>
              ) : (
                <span>({ivaPercent}%)</span>
              )}
            </span>
            <span>{formatEur(totals.iva)}</span>
          </div>
          <div className="flex justify-between border-t border-slate-100 pt-1 text-base font-semibold text-slate-900">
            <span>Total</span><span>{formatEur(totals.total)}</span>
          </div>
          {peu}
        </div>
      </CardBody>
    </Card>
  );
}
