'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Link2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface Hit {
  id: string;
  label: string;
  sub: string;
}

/**
 * Des de l'estada (també esborranys i reserves): enllaça-hi un pressupost que JA
 * existeix (p. ex. el que es va fer amb la calculadora). Sense escriure res proposa
 * els no enllaçats de les mateixes dates o amb el nom del titular; si no, busca
 * pel número o el nom del client. Desa l'enllaç a l'instant (PATCH …/estada).
 */
export function EnllacarPressupostEstada({ estanciaId }: { estanciaId: string }) {
  const router = useRouter();
  const [obert, setObert] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [proposta, setProposta] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!obert) return;
    let cancel = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ estanciaId, ...(q.trim() ? { q: q.trim() } : {}) });
        const res = await fetch(`/api/pressupostos/per-enllacar?${params.toString()}`);
        const d = (await res.json()) as { hits?: Hit[]; proposta?: boolean; error?: string };
        if (!res.ok) throw new Error(d.error || 'No s’han pogut carregar els pressupostos');
        if (!cancel) {
          setHits(d.hits ?? []);
          setProposta(!!d.proposta);
        }
      } catch (e) {
        if (!cancel) setErr(e instanceof Error ? e.message : 'Error');
      } finally {
        if (!cancel) setLoading(false);
      }
    }, 250);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [obert, q, estanciaId]);

  async function enllaca(h: Hit) {
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch(`/api/pressupostos/${h.id}/estada`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estanciaId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((d as { error?: string }).error || 'No s’ha pogut enllaçar');
      setObert(false);
      setQ('');
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No s’ha pogut enllaçar');
    } finally {
      setSaving(false);
    }
  }

  if (!obert) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setObert(true)}>
        <Link2 className="h-4 w-4" /> Enllaçar-ne un que ja tinc
      </Button>
    );
  }

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-slate-200 p-2">
      <div className="flex items-center gap-2">
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número del pressupost o nom del client…" disabled={saving} />
        <Button variant="ghost" size="sm" onClick={() => { setObert(false); setQ(''); }} title="Tancar">
          <X className="h-4 w-4" />
        </Button>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
      {proposta && hits.length > 0 && <p className="text-xs font-medium text-slate-500">Potser és algun d’aquests:</p>}
      {loading ? (
        <p className="px-1 text-sm text-slate-400">Cercant…</p>
      ) : hits.length === 0 ? (
        <p className="px-1 text-sm text-slate-400">{q.trim() ? 'Cap pressupost trobat.' : 'No hi ha cap pressupost sense enllaçar.'}</p>
      ) : (
        <div className="max-h-64 overflow-y-auto">
          {hits.map((h) => (
            <button
              key={h.id}
              type="button"
              disabled={saving}
              onClick={() => enllaca(h)}
              className="flex w-full flex-wrap items-center justify-between gap-x-3 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <span className="font-medium text-slate-800">{h.label}</span>
              <span className="text-xs text-slate-500">{h.sub}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
