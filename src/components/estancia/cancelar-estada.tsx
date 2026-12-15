'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ApiError, patchJSON } from '@/lib/api';
import { formatEur } from '@/lib/utils';

/**
 * «Cancel·lar l'ampliació / la reserva»: per a una estada que encara no ha
 * començat. La marca com a CANCEL·LADA (deixa lliure l'habitació) i NO toca les
 * factures ni els cobraments (≠ «Eliminar», que les esborra). Si ha pagat i no
 * s'ha tornat, ho avisa abans: els diners es tornen amb «Tornar diners».
 */
export function CancelarEstada({
  id,
  esAmpliacio,
  pagatNet,
  comunicada,
}: {
  id: string;
  esAmpliacio: boolean;
  /** Cobrat menys tornat d'aquesta estada (€). */
  pagatNet: number;
  /** Ja s'ha comunicat a Mossos: cal anul·lar-la també al portal. */
  comunicada: boolean;
}) {
  const router = useRouter();
  const [obert, setObert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const que = esAmpliacio ? 'l’ampliació' : 'la reserva';

  let missatge = `Quedarà com a cancel·lada i l’habitació es queda lliure aquests dies. Les factures i els pagaments no es toquen.`;
  if (pagatNet > 0.005)
    missatge += ` ⚠ Té ${formatEur(pagatNet)} pagats que no s’han tornat: si li tornes, fes-ho amb «Tornar diners» (a Pagaments).`;
  if (comunicada) missatge += ` ⚠ Ja s’ha comunicat a Mossos: cal anul·lar-la també al portal.`;

  async function confirma() {
    setBusy(true);
    setError(null);
    try {
      await patchJSON(`/api/estancies/${id}`, { estat: 'CANCELLADA' });
      setObert(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut cancel·lar');
      setObert(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => setObert(true)}
        title={`Cancel·la ${que} (encara no ha començat) sense esborrar les factures`}
      >
        <Ban className="h-4 w-4 text-amber-700" /> Cancel·lar {que}
      </Button>
      {error && <span className="text-xs text-red-600">{error}</span>}
      <ConfirmDialog
        open={obert}
        title={`Cancel·lar ${que}?`}
        message={missatge}
        confirmLabel={busy ? 'Cancel·lant…' : `Sí, cancel·la ${que}`}
        danger
        onConfirm={confirma}
        onCancel={() => setObert(false)}
      />
    </>
  );
}
