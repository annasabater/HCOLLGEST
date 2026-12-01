'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Trash2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CrearPressupostEstada } from '@/components/pressupost/crear-pressupost-estada';
import { EnllacarPressupostEstada } from '@/components/pressupost/enllacar-pressupost-estada';
import { delJSON, ApiError } from '@/lib/api';
import { formatEur, formatDate } from '@/lib/utils';

interface Item {
  id: string;
  numero: string;
  data: string; // ISO
  total: number; // el que s'envia al client
  totalDetall: number; // el detall, per a nosaltres
  enviatVersio: 'client' | 'detall' | null; // quina s'ha enviat per WhatsApp
}

/**
 * Llista de pressupostos enllaçats a una estada (o reserva). Cada pressupost té
 * les DUES versions: el detall (per a nosaltres) i el que s'ha enviat al client,
 * cadascuna amb el seu total, el seu enllaç per editar-la i per imprimir-la, i
 * la marca de quina s'ha enviat per WhatsApp.
 */
export function PressupostosEstadaList({ estanciaId, items }: { estanciaId: string; items: Item[] }) {
  const router = useRouter();
  const [del, setDel] = useState<{ id: string; numero: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function elimina() {
    if (!del) return;
    try {
      await delJSON(`/api/pressupostos/${del.id}`);
      setDel(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'No s’ha pogut eliminar');
      setDel(null);
    }
  }

  return (
    <div className="space-y-2">
      {err && <p className="text-sm text-red-600">{err}</p>}
      {items.length === 0 ? (
        <p className="text-sm text-slate-400">Cap pressupost enllaçat a aquesta estada.</p>
      ) : (
        items.map((p) => (
          <div key={p.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <span className="font-medium text-slate-800">Pressupost {p.numero}</span>
                <span className="ml-2 text-slate-500">{formatDate(p.data)}</span>
              </div>
              <Link href={`/pressupostos/${p.id}`} title="Editar">
                <Button variant="ghost" size="sm">
                  <Pencil className="h-4 w-4" />
                </Button>
              </Link>
              <Button
                variant="ghost"
                size="sm"
                className="text-red-600"
                title="Eliminar"
                onClick={() => setDel({ id: p.id, numero: p.numero })}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {(['detall', 'client'] as const).map((k) => (
                <div
                  key={k}
                  className={
                    k === 'client'
                      ? 'flex items-center gap-1 rounded-md border-l-4 border-[#574B90] bg-[#F2F0F7] pl-2'
                      : 'flex items-center gap-1 rounded-md border-l-4 border-slate-400 bg-slate-50 pl-2'
                  }
                >
                  <Link href={`/pressupostos/${p.id}#${k}`} className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1 hover:underline">
                    <span className={k === 'client' ? 'text-[#574B90]' : 'text-slate-600'}>
                      {k === 'client' ? 'Al client' : 'Detall · per a tu'}
                      {p.enviatVersio === k && <span className="ml-1.5 text-xs font-medium text-emerald-700">✓ enviat</span>}
                    </span>
                    <span className="font-medium text-slate-800">{formatEur(k === 'client' ? p.total : p.totalDetall)}</span>
                  </Link>
                  <a
                    href={`/imprimir/pressupost/${p.id}${k === 'detall' ? '?versio=detall' : ''}`}
                    target="_blank"
                    rel="noreferrer"
                    title={k === 'client' ? 'Imprimir / PDF el del client' : 'Imprimir / PDF el detall'}
                  >
                    <Button variant="ghost" size="sm">
                      <Printer className="h-4 w-4" />
                    </Button>
                  </a>
                </div>
              ))}
            </div>
          </div>
        ))
      )}

      <div className="pt-1">
        <CrearPressupostEstada estanciaId={estanciaId} />
        <EnllacarPressupostEstada estanciaId={estanciaId} />
      </div>

      <ConfirmDialog
        open={!!del}
        title="Eliminar pressupost"
        message={`Segur que vols eliminar el pressupost ${del?.numero ?? ''}? S’esborren les dues versions i el número queda lliure.`}
        onConfirm={elimina}
        onCancel={() => setDel(null)}
      />
    </div>
  );
}
