'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, Undo2, ShieldCheck, ChevronDown, Pencil, Check, X, CalendarRange, Banknote, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { getJSON, postJSON, patchJSON, delJSON, ApiError } from '@/lib/api';
import { formatEur, formatDate } from '@/lib/utils';
import { RepartirPagament } from './repartir-pagament';
import { TornarDiners } from './tornar-diners';
import {
  optionsFrom,
  metodeCobramentValues,
  METODE_COBRAMENT_LABELS,
  CONCEPTE_LINIA_LABELS,
} from '@/lib/validation/enums';

export interface PeriodeCobrament {
  dataInici: string;
  dataFi: string;
  import: number;
}

export interface Pagament {
  id: string;
  import: number;
  metode: keyof typeof METODE_COBRAMENT_LABELS;
  concepte: keyof typeof CONCEPTE_LINIA_LABELS;
  descripcio: string | null;
  observacions: string | null;
  data: string;
  facturaId: string | null;
  facturaNumero: string | null;
  periodes?: PeriodeCobrament[];
}

export interface Fianca {
  id: string;
  import: number;
  data: string;
  metode: keyof typeof METODE_COBRAMENT_LABELS;
  estat: 'EN_CUSTODIA' | 'TORNAT' | 'RETINGUT';
  motiu: string | null;
  notes: string | null;
  observacions: string | null;
  facturaId: string | null;
  facturaNumero: string | null;
  /** True si la "factura" vinculada és el document propi del dipòsit (26009.2). */
  facturaEsDiposit?: boolean;
  /** Dipòsit (no una fiança): es documenta a mà des de Facturació → «Factura de dipòsit». */
  esDiposit?: boolean;
  /** Quan s'ha tornat o retingut, com s'ha tornat i, si es reté una part, quant. */
  dataResolucio?: string | null;
  metodeResolucio?: keyof typeof METODE_COBRAMENT_LABELS | null;
  importRetingut?: number | null;
  periodes?: PeriodeCobrament[];
}

/** "5 jul – 31 jul: 700,00 € · 1 ago – 20 ago: 470,00 €" */
function periodesResum(periodes: PeriodeCobrament[] | undefined): string | null {
  if (!periodes || periodes.length === 0) return null;
  const fmt = (d: string) => formatDate(d).replace(/\/\d{4}$/, '');
  return periodes.map((p) => `${fmt(p.dataInici)} – ${fmt(p.dataFi)}: ${formatEur(p.import)}`).join(' · ');
}

const FIANCA_ESTAT_LABEL: Record<Fianca['estat'], string> = {
  EN_CUSTODIA: 'En custòdia',
  TORNAT: 'Tornada',
  RETINGUT: 'Retinguda (ingrés)',
};

/**
 * Diu si la línia és un pagament o una fiança, davant de l'import. El tipus no
 * depèn de cap text escrit a mà (l'etiqueta lliure de la fiança pot dir
 * qualsevol cosa, o res), així que es llegeix sempre igual a totes les llistes.
 */
function TipusPill({ tipus }: { tipus: 'PAGAMENT' | 'FIANCA' | 'DIPOSIT' }) {
  const estil =
    tipus === 'DIPOSIT'
      ? 'border-teal-300 bg-teal-50 text-teal-800'
      : tipus === 'FIANCA'
        ? 'border-amber-300 bg-amber-100 text-amber-800'
        : 'border-brand-200 bg-brand-50 text-brand-700';
  return (
    <span className={'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ' + estil}>
      {tipus === 'DIPOSIT' ? (
        <FileText className="h-3 w-3" />
      ) : tipus === 'FIANCA' ? (
        <ShieldCheck className="h-3 w-3" />
      ) : (
        <Banknote className="h-3 w-3" />
      )}
      {tipus === 'DIPOSIT' ? 'Dipòsit' : tipus === 'FIANCA' ? 'Fiança' : 'Pagament'}
    </span>
  );
}

/** Fiança o dipòsit (el dipòsit pot tenir la seva «Factura de dipòsit», p. ex. 26009.2). */
const tipusDeFianca = (f: { esDiposit?: boolean; facturaEsDiposit?: boolean }) =>
  f.esDiposit || f.facturaEsDiposit ? 'DIPOSIT' : 'FIANCA';

/** Dipòsit: «Tornat el 30/10/2026 · efectiu» / «Retingut 50,00 € el 30/10/2026 (tornats 100,00 €)». */
function resumResolucio(f: Fianca): string {
  if (f.estat === 'EN_CUSTODIA') return '';
  const quan = f.dataResolucio ? ` el ${formatDate(f.dataResolucio)}` : '';
  const com = f.metodeResolucio ? ` · ${METODE_COBRAMENT_LABELS[f.metodeResolucio].toLowerCase()}` : '';
  if (f.estat === 'TORNAT') return `Tornat${quan}${com}`;
  const retingut = f.importRetingut ?? f.import;
  const tornat = Math.round((f.import - retingut) * 100) / 100;
  return tornat > 0
    ? `Retingut ${formatEur(retingut)}${quan} (tornats ${formatEur(tornat)}${com})`
    : `Retingut${quan} · ingrés sense IVA`;
}

export function PagamentsPanel({
  estanciaId,
  pagaments,
  fiances,
  numContracte,
  facturesActuals,
  multiMes = false,
}: {
  estanciaId: string;
  pagaments: Pagament[];
  fiances: Fianca[];
  numContracte?: string | null;
  facturesActuals?: { id: string; numero: string }[];
  /** L'estada ocupa més d'un mes natural: avisa dels pagaments sense repartir. */
  multiMes?: boolean;
}) {
  const router = useRouter();

  // Form state
  const [open, setOpen] = useState(false);
  const [tipus, setTipus] = useState<'PAGAMENT' | 'FIANCA'>('PAGAMENT');
  // «Afegir dipòsit» el marca com a dipòsit (la seva factura es crea a mà des de
  // Facturació); «Afegir fiança» és la fiança de sempre.
  const [nouEsDiposit, setNouEsDiposit] = useState(false);
  // Diàlegs de l'app (el confirm()/prompt() del navegador fallen a la tauleta).
  const [aEliminar, setAEliminar] = useState<{ tipus: 'PAGAMENT' | 'DIPOSIT'; id: string; teDocument: boolean } | null>(null);
  // Tornar / retenir un dipòsit o fiança: data, com es torna, quant es reté i el motiu.
  const [resolent, setResolent] = useState<{ id: string; estat: 'TORNAT' | 'RETINGUT' } | null>(null);
  const [resData, setResData] = useState('');
  const [resMetode, setResMetode] = useState('EFECTIU');
  const [resImport, setResImport] = useState('');
  const [motiuRetencio, setMotiuRetencio] = useState('');
  const [desfentId, setDesfentId] = useState<string | null>(null);
  const [importVal, setImport] = useState('');
  const [metode, setMetode] = useState('EFECTIU');
  const [dataCobrament, setDataCobrament] = useState(() => new Date().toISOString().slice(0, 10));
  const [etapa, setEtapa] = useState<'A compte' | 'Cobro' | 'Total' | 'Altre'>('A compte');
  const [altreText, setAltreText] = useState('');
  const [observacions, setObservacions] = useState('');
  const [facturaIdDest, setFacturaIdDest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Desglossament manual per període d'estada (p. ex. un pagament que cobreix
  // juliol i agost es reparteix en 2 línies), perquè la comptabilitat mensual
  // compti l'ingrés en el mes que correspon i no en el dia que es cobra.
  const [desglossar, setDesglossar] = useState(false);
  // Es reparteix sol en desar: al formulari només hi ha un enllaç discret per fer-ho a mà.
  const [veureRepartir, setVeureRepartir] = useState(false);
  const [periodes, setPeriodes] = useState<{ dataInici: string; dataFi: string; import: string }[]>([]);
  const [proposant, setProposant] = useState(false);
  const [propostaMsg, setPropostaMsg] = useState<string | null>(null);
  const sumaPeriodes = periodes.reduce((a, p) => a + (Number(p.import) || 0), 0);

  // Proposa repartir l'import (el que has posat) entre els mesos de l'estada,
  // segons el pes de la calculadora de preus. Omple els períodes editables.
  async function proposarPerMesos() {
    const imp = Number(importVal);
    if (!imp || imp <= 0) { setError("Posa primer l'import a repartir."); return; }
    setProposant(true);
    setError(null);
    setPropostaMsg(null);
    try {
      const r = await getJSON<{
        ok: boolean; error?: string; nits: number; calculadoraTotal: number; coincideix: boolean; diferencia: number;
        periodes: { etiqueta: string; dataInici: string; dataFi: string; nits: number; import: number }[];
      }>(`/api/estancies/${estanciaId}/proposta-periodes?import=${encodeURIComponent(imp)}`);
      if (!r.ok || r.periodes.length === 0) { setError(r.error ?? 'No s\'ha pogut proposar el repartiment.'); return; }
      setDesglossar(true);
      setPeriodes(r.periodes.map((p) => ({ dataInici: p.dataInici, dataFi: p.dataFi, import: p.import.toFixed(2) })));
      const calc = r.calculadoraTotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      setPropostaMsg(
        r.coincideix
          ? `Repartit en ${r.periodes.length} mes(os) segons la calculadora (que dóna ${calc} €, quadra amb el que has posat).`
          : `Repartit en ${r.periodes.length} mes(os). Atenció: la calculadora donaria ${calc} € (${r.diferencia >= 0 ? '+' : ''}${r.diferencia.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € de diferència amb el que has posat). S'ha repartit EL TEU import; revisa'l si cal.`,
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Error proposant el repartiment');
    } finally {
      setProposant(false);
    }
  }
  const afegirPeriode = () => setPeriodes((p) => [...p, { dataInici: '', dataFi: '', import: '' }]);
  const actualitzaPeriode = (i: number, patch: Partial<{ dataInici: string; dataFi: string; import: string }>) =>
    setPeriodes((p) => p.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  const treuPeriode = (i: number) => setPeriodes((p) => p.filter((_, idx) => idx !== i));

  // Expanded fiances section
  const [fiancaOberta, setFiancaOberta] = useState(false);
  // Edit pagament inline
  const [editPagId, setEditPagId] = useState<string | null>(null);
  const [editPagImport, setEditPagImport] = useState('');
  const [editPagMetode, setEditPagMetode] = useState('EFECTIU');
  const [editPagData, setEditPagData] = useState('');
  const [editPagObservacions, setEditPagObservacions] = useState('');
  const [editPagBusy, setEditPagBusy] = useState(false);
  // Pagaments ja facturats: només se'n pot canviar la data (la factura no es toca).
  const [editDataId, setEditDataId] = useState<string | null>(null);
  const [editDataValor, setEditDataValor] = useState('');

  // Edit fiança inline
  const [editFiancaId, setEditFiancaId] = useState<string | null>(null);
  const [editFiancaImport, setEditFiancaImport] = useState('');
  const [editFiancaMetode, setEditFiancaMetode] = useState('EFECTIU');
  const [editFiancaData, setEditFiancaData] = useState('');
  const [editFiancaNotes, setEditFiancaNotes] = useState('');
  const [editFiancaFacturaId, setEditFiancaFacturaId] = useState<string>('');
  const [editFiancaBusy, setEditFiancaBusy] = useState(false);

  const aCompte = pagaments.filter((p) => !p.facturaId);
  const facturats = pagaments.filter((p) => p.facturaId);
  const totalACompte = aCompte.reduce((a, p) => a + p.import, 0);

  const fiancesCustodia = fiances.filter((f) => f.estat === 'EN_CUSTODIA' && (!f.facturaId || f.facturaEsDiposit));
  const fiancesFacturades = fiances.filter((f) => f.facturaId && !f.facturaEsDiposit);

  function obrir(t: 'PAGAMENT' | 'FIANCA' | 'DIPOSIT') {
    setNouEsDiposit(t === 'DIPOSIT');
    if (t === 'DIPOSIT') t = 'FIANCA';
    setTipus(t);
    setEtapa(t === 'PAGAMENT' ? 'A compte' : 'Cobro');
    setObservacions('');
    setImport('');
    setAltreText('');
    setDesglossar(false);
    setVeureRepartir(false);
    setPeriodes([]);
    setPropostaMsg(null);
    setError(null);
    setOpen(true);
  }

  // ── Edit pagament ──────────────────────────────────────────────────────────
  function startEditPag(p: Pagament) {
    setEditPagId(p.id);
    setEditPagImport(String(p.import));
    setEditPagMetode(p.metode);
    setEditPagData(p.data.slice(0, 10));
    setEditPagObservacions(p.observacions ?? '');
  }

  async function desarPagament(id: string) {
    setEditPagBusy(true);
    try {
      await patchJSON(`/api/cobraments/${id}`, {
        import: Number(editPagImport),
        metode: editPagMetode,
        data: editPagData || undefined,
        observacions: editPagObservacions.trim(),
      });
      setEditPagId(null);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Error desant');
    } finally {
      setEditPagBusy(false);
    }
  }

  async function desarData(id: string) {
    setEditPagBusy(true);
    try {
      await patchJSON(`/api/cobraments/${id}`, { data: editDataValor });
      setEditDataId(null);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Error desant');
    } finally {
      setEditPagBusy(false);
    }
  }

  // ── Edit fiança ────────────────────────────────────────────────────────────
  function startEditFianca(f: Fianca) {
    setEditFiancaId(f.id);
    setEditFiancaImport(String(f.import));
    setEditFiancaMetode(f.metode);
    setEditFiancaData(f.data.slice(0, 10));
    setEditFiancaNotes(f.notes ?? '');
    setEditFiancaFacturaId(f.facturaId ?? '');
  }

  async function desarFianca(id: string) {
    setEditFiancaBusy(true);
    try {
      await patchJSON(`/api/diposits/${id}`, {
        import: Number(editFiancaImport),
        metode: editFiancaMetode,
        data: editFiancaData || undefined,
        notes: editFiancaNotes || undefined,
        facturaId: editFiancaFacturaId || null,
      });
      setEditFiancaId(null);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Error desant');
    } finally {
      setEditFiancaBusy(false);
    }
  }

  // ── Afegir pagament / fiança ───────────────────────────────────────────────
  async function afegir(e: React.FormEvent) {
    e.preventDefault();
    const importFinal = desglossar ? sumaPeriodes : Number(importVal);
    if (!importFinal) return;
    if (desglossar) {
      if (periodes.length === 0) {
        setError('Afegeix almenys un període.');
        return;
      }
      if (periodes.some((p) => !p.dataInici || !p.dataFi || !p.import)) {
        setError('Cada període necessita data d\'inici, data de fi i import.');
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const notesVal = etapa === 'Altre' ? (altreText || undefined) : etapa;
      const periodesBody = desglossar
        ? periodes.map((p) => ({ dataInici: p.dataInici, dataFi: p.dataFi, import: Number(p.import) }))
        : undefined;
      if (tipus === 'FIANCA') {
        await postJSON(`/api/estancies/${estanciaId}/diposits`, {
          import: importFinal,
          metode,
          destinacio: 'CUSTODIA',
          notes: notesVal,
          observacions: observacions || undefined,
          data: dataCobrament || undefined,
          periodes: periodesBody,
          esDiposit: nouEsDiposit,
        });
      } else {
        await postJSON(`/api/estancies/${estanciaId}/pagaments`, {
          import: importFinal,
          metode,
          concepte: 'ALLOTJAMENT',
          descripcio: notesVal,
          observacions: observacions || undefined,
          data: dataCobrament || undefined,
          facturaId: facturaIdDest || undefined,
          periodes: periodesBody,
        });
      }
      setImport('');
      setAltreText('');
      setObservacions('');
      setFacturaIdDest('');
      setDataCobrament(new Date().toISOString().slice(0, 10));
      setDesglossar(false);
      setPeriodes([]);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error registrant');
    } finally {
      setBusy(false);
    }
  }

  async function eliminarPagament(id: string) {
    try {
      await delJSON(`/api/cobraments/${id}`);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "No s'ha pogut eliminar");
    }
  }

  // Dipòsit: tornar i retenir obren el diàleg (data, mètode, import).
  // Fiança (com sempre): tornar desa directament; retenir només demana el motiu.
  function resoldreFianca(id: string, estat: 'TORNAT' | 'RETINGUT' | 'EN_CUSTODIA') {
    const f = fiances.find((x) => x.id === id);
    const esFianca = !!f && tipusDeFianca(f) === 'FIANCA';
    // Dipòsit amb document: tornar-lo a custòdia esborra la devolució → es confirma abans.
    if (estat === 'EN_CUSTODIA' && f && !esFianca && f.facturaEsDiposit) {
      setDesfentId(id);
      return;
    }
    if (estat === 'EN_CUSTODIA' || (esFianca && estat === 'TORNAT')) {
      void desaResolucio(id, { estat });
      return;
    }
    setResData(new Date().toISOString().slice(0, 10));
    setResMetode(f?.metode ?? 'EFECTIU');
    setResImport(f ? String(f.import) : '');
    setMotiuRetencio('');
    setResolent({ id, estat });
  }

  async function desaResolucio(id: string, body: Record<string, unknown>) {
    try {
      await patchJSON(`/api/diposits/${id}`, body);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message.replace(/^Validación fallida:\s*/, '') : "No s'ha pogut actualitzar la fiança");
    }
  }

  const fResolent = resolent ? fiances.find((x) => x.id === resolent.id) : undefined;
  const fiancaResolent = !!fResolent && tipusDeFianca(fResolent) === 'FIANCA';
  const retencioParcial =
    !fiancaResolent && resolent?.estat === 'RETINGUT' && !!fResolent && Number(resImport) > 0 && Number(resImport) < fResolent.import;

  /** Etiqueta «Contracte 26009.2» de la factura del dipòsit (com als pagaments ja facturats). */
  function EtiquetaFacturaDiposit({ f }: { f: Fianca }) {
    if (!f.facturaId || !f.facturaEsDiposit) return null;
    return (
      <a href={`/imprimir/factura-simple/${f.facturaId}`} target="_blank" rel="noopener noreferrer">
        <Badge tone="neutral">{f.facturaNumero ? `Contracte ${f.facturaNumero}` : 'Factura'}</Badge>
      </a>
    );
  }

  async function eliminarFianca(id: string) {
    try {
      await delJSON(`/api/diposits/${id}`);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "No s'ha pogut eliminar");
    }
  }

  const teBres = aCompte.length > 0 || facturats.length > 0 || fiancesCustodia.length > 0 || fiances.some((f) => f.estat !== 'EN_CUSTODIA');

  return (
    <div className="space-y-4">
      <ConfirmDialog
        open={aEliminar !== null}
        title={
          aEliminar?.tipus === 'DIPOSIT'
            ? aEliminar.teDocument ? 'Eliminar aquest dipòsit?' : 'Eliminar aquesta fiança?'
            : 'Eliminar aquest pagament?'
        }
        message={
          aEliminar?.tipus === 'DIPOSIT'
            ? aEliminar.teDocument
              ? "S'eliminarà el dipòsit i també el seu document (el número quedarà lliure)."
              : "S'eliminarà la fiança definitivament."
            : "S'eliminarà aquest pagament a compte de l'estada."
        }
        onConfirm={() => {
          const a = aEliminar;
          setAEliminar(null);
          if (!a) return;
          if (a.tipus === 'DIPOSIT') void eliminarFianca(a.id);
          else void eliminarPagament(a.id);
        }}
        onCancel={() => setAEliminar(null)}
      />
      <ConfirmDialog
        open={desfentId !== null}
        title="Segur que vols tornar el dipòsit a custòdia?"
        message="Si hi ha la factura simplificada de devolució, s'esborrarà i el seu número quedarà lliure."
        confirmLabel="Tornar a custòdia"
        onConfirm={() => {
          const id = desfentId;
          setDesfentId(null);
          if (id) void desaResolucio(id, { estat: 'EN_CUSTODIA' });
        }}
        onCancel={() => setDesfentId(null)}
      />
      <ConfirmDialog
        open={resolent !== null}
        title={
          fiancaResolent
            ? 'Retenir la fiança?'
            : resolent?.estat === 'RETINGUT'
              ? `Retenir el dipòsit${fResolent ? ` de ${formatEur(fResolent.import)}` : ''}?`
              : `Tornar el dipòsit${fResolent ? ` de ${formatEur(fResolent.import)}` : ''}?`
        }
        message={
          fiancaResolent
            ? "L'import retingut passa a comptar com a ingrés."
            : resolent?.estat === 'RETINGUT'
              ? "El que et quedes passa a ser ingrés (sense IVA) del trimestre d'aquesta data."
              : `Surt de la custòdia i es retorna a l'hoste. No és ingrés.${
                  fResolent?.facturaEsDiposit ? ' Es crearà el document «Devolució del dipòsit» amb el número següent.' : ''
                }`
        }
        confirmLabel={resolent?.estat === 'RETINGUT' ? 'Retenir' : 'Tornar'}
        danger={false}
        extra={
          fiancaResolent ? (
            <div className="mt-3">
              <label htmlFor="motiu-retencio" className="mb-1 block text-xs text-slate-500">Motiu (opcional)</label>
              <Input
                id="motiu-retencio"
                placeholder="Desperfecte, neteja extra…"
                value={motiuRetencio}
                onChange={(e) => setMotiuRetencio(e.target.value)}
              />
            </div>
          ) : (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="res-data" className="mb-1 block text-xs text-slate-500">
                {resolent?.estat === 'RETINGUT' ? 'Data de la retenció' : 'Data de la devolució'}
              </label>
              <Input id="res-data" type="date" value={resData} onChange={(e) => setResData(e.target.value)} />
            </div>
            {resolent?.estat === 'RETINGUT' && (
              <div>
                <label htmlFor="res-import" className="mb-1 block text-xs text-slate-500">Import que et quedes</label>
                <Input id="res-import" type="number" step="0.01" value={resImport} onChange={(e) => setResImport(e.target.value)} />
              </div>
            )}
            {(resolent?.estat === 'TORNAT' || retencioParcial) && (
              <div>
                <label htmlFor="res-metode" className="mb-1 block text-xs text-slate-500">
                  {retencioParcial ? `Com tornes els ${formatEur((fResolent?.import ?? 0) - Number(resImport))}` : 'Com el tornes'}
                </label>
                <Select id="res-metode" value={resMetode} onChange={(e) => setResMetode(e.target.value)}>
                  {optionsFrom(metodeCobramentValues, METODE_COBRAMENT_LABELS).map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </Select>
              </div>
            )}
            {resolent?.estat === 'RETINGUT' && (
              <div className="col-span-2">
                <label htmlFor="motiu-retencio" className="mb-1 block text-xs text-slate-500">Motiu (opcional)</label>
                <Input
                  id="motiu-retencio"
                  placeholder="Desperfecte, neteja extra…"
                  value={motiuRetencio}
                  onChange={(e) => setMotiuRetencio(e.target.value)}
                />
              </div>
            )}
          </div>
          )
        }
        onConfirm={() => {
          const r = resolent;
          setResolent(null);
          if (!r) return;
          if (fiancaResolent) {
            void desaResolucio(r.id, { estat: r.estat, motiu: motiuRetencio.trim() || undefined });
            return;
          }
          void desaResolucio(r.id, {
            estat: r.estat,
            dataResolucio: resData || undefined,
            metodeResolucio: r.estat === 'TORNAT' || retencioParcial ? resMetode : undefined,
            importRetingut: r.estat === 'RETINGUT' && Number(resImport) > 0 ? Number(resImport) : undefined,
            motiu: r.estat === 'RETINGUT' ? motiuRetencio.trim() || undefined : undefined,
          });
        }}
        onCancel={() => setResolent(null)}
      />
      {!teBres && (
        <p className="text-sm text-slate-400 italic">Sense pagaments ni fiances registrats.</p>
      )}

      {/* ── Pagaments a compte ─────────────────────────────────────────── */}
      {aCompte.length > 0 && (
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
          A compte (sense factura): <strong>{formatEur(totalACompte)}</strong>
        </div>
      )}

      {(aCompte.length > 0 || fiancesCustodia.length > 0) && (
        <div className="space-y-2">
          {aCompte.map((p) =>
            editPagId === p.id ? (
              <div key={p.id} className="rounded-lg border border-brand-200 bg-brand-50/30 px-3 py-2">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-28">
                    <label className="mb-1 block text-xs text-slate-500">Import</label>
                    <Input type="number" step="0.01" value={editPagImport} onChange={(e) => setEditPagImport(e.target.value)} />
                  </div>
                  <div className="w-32">
                    <label className="mb-1 block text-xs text-slate-500">Mètode</label>
                    <Select value={editPagMetode} onChange={(e) => setEditPagMetode(e.target.value)}>
                      {optionsFrom(metodeCobramentValues, METODE_COBRAMENT_LABELS).map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="w-36">
                    <label className="mb-1 block text-xs text-slate-500">Data</label>
                    <Input type="date" value={editPagData} onChange={(e) => setEditPagData(e.target.value)} />
                  </div>
                  <div className="min-w-48 flex-1">
                    <label className="mb-1 block text-xs text-slate-500">Observacions internes</label>
                    <Input value={editPagObservacions} onChange={(e) => setEditPagObservacions(e.target.value)} placeholder="No apareix a la factura" />
                  </div>
                  <Button type="button" size="sm" onClick={() => desarPagament(p.id)} disabled={editPagBusy}>
                    <Check className="h-4 w-4" /> Desar
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditPagId(null)}>
                    <X className="h-4 w-4" /> Cancel·lar
                  </Button>
                </div>
              </div>
            ) : (
              <div key={p.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <TipusPill tipus="PAGAMENT" />
                  <span className="font-medium text-slate-800">{formatEur(p.import)}</span>
                  <span className="text-slate-400">
                    {p.descripcio ? ` · ${p.descripcio}` : ''} · {METODE_COBRAMENT_LABELS[p.metode]} ·{' '}
                    {formatDate(p.data)}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      className="p-2 touch-manipulation text-slate-400 hover:text-brand-600"
                      onClick={(e) => { e.preventDefault(); startEditPag(p); }}
                      title="Editar"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="p-2 touch-manipulation text-slate-400 hover:text-red-600"
                      onClick={(e) => { e.preventDefault(); setAEliminar({ tipus: 'PAGAMENT', id: p.id, teDocument: false }); }}
                      title="Eliminar"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                {p.observacions && (
                  <p className="mt-1 text-xs italic text-slate-500">📝 {p.observacions}</p>
                )}
                <RepartirPagament cobramentId={p.id} importTotal={p.import} periodes={p.periodes} multiMes={multiMes} />
              </div>
            )
          )}

          {/* Fiances en custòdia — estil igual que pagaments */}
          {fiancesCustodia.map((f) =>
            editFiancaId === f.id ? (
              <div key={f.id} className="rounded-lg border border-amber-300 bg-amber-50/30 px-3 py-2">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-28">
                    <label className="mb-1 block text-xs text-slate-500">Import</label>
                    <Input type="number" step="0.01" value={editFiancaImport} onChange={(e) => setEditFiancaImport(e.target.value)} />
                  </div>
                  <div className="w-32">
                    <label className="mb-1 block text-xs text-slate-500">Mètode</label>
                    <Select value={editFiancaMetode} onChange={(e) => setEditFiancaMetode(e.target.value)}>
                      {optionsFrom(metodeCobramentValues, METODE_COBRAMENT_LABELS).map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="w-36">
                    <label className="mb-1 block text-xs text-slate-500">Data</label>
                    <Input type="date" value={editFiancaData} onChange={(e) => setEditFiancaData(e.target.value)} />
                  </div>
                  <div className="w-40">
                    <label className="mb-1 block text-xs text-slate-500">Etiqueta</label>
                    <Input placeholder="Cobro, A compte…" value={editFiancaNotes} onChange={(e) => setEditFiancaNotes(e.target.value)} />
                  </div>
                  {(facturesActuals ?? []).length > 0 && (
                    <div className="w-44">
                      <label className="mb-1 block text-xs text-slate-500">Vincular a factura</label>
                      <Select value={editFiancaFacturaId} onChange={(e) => setEditFiancaFacturaId(e.target.value)}>
                        <option value="">— Sense factura —</option>
                        {(facturesActuals ?? []).map((fac) => (
                          <option key={fac.id} value={fac.id}>{fac.numero}</option>
                        ))}
                      </Select>
                    </div>
                  )}
                  <Button type="button" size="sm" onClick={() => desarFianca(f.id)} disabled={editFiancaBusy}>
                    <Check className="h-4 w-4" /> Desar
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditFiancaId(null)}>
                    <X className="h-4 w-4" /> Cancel·lar
                  </Button>
                  <div className="ml-auto flex gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => { setEditFiancaId(null); resoldreFianca(f.id, 'TORNAT'); }}>
                      <Undo2 className="h-4 w-4" /> Tornar
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => { setEditFiancaId(null); resoldreFianca(f.id, 'RETINGUT'); }}>
                      Retenir
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div key={f.id} className="rounded-lg border border-amber-200 bg-amber-50/40 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <TipusPill tipus={tipusDeFianca(f)} />
                  <span className="font-medium text-slate-800">{formatEur(f.import)}</span>
                  <span className="text-slate-400">
                    {f.notes ? ` · ${f.notes}` : ''} · {METODE_COBRAMENT_LABELS[f.metode]} ·{' '}
                    {formatDate(f.data)}
                  </span>
                  <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5">
                    <EtiquetaFacturaDiposit f={f} />
                    {/* Dipòsit: Tornar i Retenir a la vista (la fiança, com sempre, dins del llapis). */}
                    {tipusDeFianca(f) === 'DIPOSIT' && (
                      <>
                        <Button type="button" size="sm" variant="outline" onClick={() => resoldreFianca(f.id, 'TORNAT')}>
                          <Undo2 className="h-4 w-4" /> Tornar
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => resoldreFianca(f.id, 'RETINGUT')}>
                          Retenir
                        </Button>
                      </>
                    )}
                    {/* Amb factura no s'edita ni s'elimina (com un pagament ja facturat). */}
                    {!f.facturaEsDiposit && (
                      <>
                        <button
                          type="button"
                          className="p-2 touch-manipulation text-slate-400 hover:text-brand-600"
                          onClick={(e) => { e.preventDefault(); startEditFianca(f); }}
                          title="Editar"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="p-2 touch-manipulation text-slate-400 hover:text-red-600"
                          onClick={(e) => { e.preventDefault(); setAEliminar({ tipus: 'DIPOSIT', id: f.id, teDocument: false }); }}
                          title="Eliminar"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {periodesResum(f.periodes) && (
                  <p className="mt-0.5 text-xs text-amber-700/70">{periodesResum(f.periodes)}</p>
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* ── Facturats (pagaments + fiances) ───────────────────────────── */}
      {(facturats.length > 0 || fiancesFacturades.length > 0) && (
        <div className="space-y-1 border-t border-slate-100 pt-2">
          <p className="text-xs font-medium text-slate-500">Ja en una factura</p>
          {facturats.map((p) => (
            <div key={p.id} className="rounded-lg px-3 py-1.5 text-sm text-slate-500">
              <div className="flex items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <TipusPill tipus="PAGAMENT" />
                  {formatEur(p.import)} · {METODE_COBRAMENT_LABELS[p.metode]} ·{' '}
                  {editDataId === p.id ? (
                    <>
                      <Input type="date" className="h-8 w-40" value={editDataValor} onChange={(e) => setEditDataValor(e.target.value)} />
                      <Button type="button" size="sm" onClick={() => desarData(p.id)} disabled={editPagBusy || !editDataValor}>
                        <Check className="h-4 w-4" /> Desar
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditDataId(null)}>
                        <X className="h-4 w-4" />
                      </Button>
                    </>
                  ) : (
                    <>
                      {formatDate(p.data)}
                      <button
                        type="button"
                        className="p-1 touch-manipulation text-slate-400 hover:text-brand-600"
                        onClick={(e) => {
                          e.preventDefault();
                          setEditDataId(p.id);
                          setEditDataValor(p.data.slice(0, 10));
                        }}
                        title="Canviar la data (la factura no es toca)"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </span>
                {p.facturaId && (
                  <a href={`/imprimir/factura-simple/${p.facturaId}`} target="_blank" rel="noopener noreferrer">
                    <Badge tone="neutral">
                      {p.facturaNumero ? `Contracte ${p.facturaNumero}` : numContracte ? `Contracte ${numContracte}` : 'Factura'}
                    </Badge>
                  </a>
                )}
              </div>
              {p.observacions && (
                <p className="mt-0.5 text-xs italic text-slate-400">📝 {p.observacions}</p>
              )}
              <RepartirPagament cobramentId={p.id} importTotal={p.import} periodes={p.periodes} multiMes={multiMes} />
            </div>
          ))}
          {fiancesFacturades.map((f) => (
            <div
              key={f.id}
              className="flex items-center justify-between rounded-lg px-3 py-1.5 text-sm text-slate-500"
            >
              <span className="flex items-center gap-2">
                <TipusPill tipus={tipusDeFianca(f)} />
                {formatEur(f.import)}
                {f.estat !== 'EN_CUSTODIA'
                  ? ` · ${tipusDeFianca(f) === 'DIPOSIT' ? resumResolucio(f) : FIANCA_ESTAT_LABEL[f.estat]}`
                  : ''}
                {f.notes ? ` · ${f.notes}` : ''} · {METODE_COBRAMENT_LABELS[f.metode]} ·{' '}
                {formatDate(f.data)}
              </span>
              {f.facturaId && (
                <a href={`/imprimir/factura-simple/${f.facturaId}`} target="_blank" rel="noopener noreferrer">
                  <Badge tone="neutral">
                    {f.facturaNumero ? `Contracte ${f.facturaNumero}` : numContracte ? `Contracte ${numContracte}` : 'Factura'}
                  </Badge>
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── Fiances resoltes (TORNAT / RETINGUT) — historial col·lapsable ── */}
      {fiances.filter((f) => f.estat !== 'EN_CUSTODIA').length > 0 && (
        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left"
            onClick={() => setFiancaOberta((o) => !o)}
          >
            <p className="flex items-center gap-1 text-xs font-medium text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5" /> Fiances i dipòsits resolts
            </p>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform text-slate-400 ${fiancaOberta ? 'rotate-180' : ''}`} />
          </button>
          {fiancaOberta && (
            <div className="mt-2 space-y-1">
              {fiances.filter((f) => f.estat !== 'EN_CUSTODIA').map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm text-slate-500">
                  <span className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <TipusPill tipus={tipusDeFianca(f)} />
                      {formatEur(f.import)}{f.notes ? ` · ${f.notes}` : ''} · {METODE_COBRAMENT_LABELS[f.metode]} · {formatDate(f.data)}
                    </span>
                    {tipusDeFianca(f) === 'DIPOSIT' && (
                      <span className="text-xs text-slate-400">
                        {resumResolucio(f)}{f.motiu ? ` · ${f.motiu}` : ''}
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <EtiquetaFacturaDiposit f={f} />
                    <Badge tone={f.estat === 'RETINGUT' ? 'success' : 'neutral'}>
                      {FIANCA_ESTAT_LABEL[f.estat]}
                    </Badge>
                    <button
                      type="button"
                      className="text-slate-400 hover:text-amber-700"
                      title="Tornar a custòdia (desfer la resolució; deixa de comptar com a ingrés)"
                      onClick={(e) => { e.preventDefault(); resoldreFianca(f.id, 'EN_CUSTODIA'); }}
                    >
                      <Undo2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="p-2 touch-manipulation text-slate-400 hover:text-red-600"
                      title="Eliminar"
                      onClick={(e) => { e.preventDefault(); setAEliminar({ tipus: 'DIPOSIT', id: f.id, teDocument: !!f.facturaEsDiposit }); }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Formulari afegir ────────────────────────────────────────────── */}
      {open ? (
        <form onSubmit={afegir} className="space-y-2 rounded-lg border border-slate-200 p-3">
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              step="0.01"
              placeholder="Import €"
              value={desglossar ? sumaPeriodes.toFixed(2) : importVal}
              onChange={(e) => setImport(e.target.value)}
              disabled={desglossar}
              title={desglossar ? 'Es calcula sumant els períodes de sota' : undefined}
            />
            <Select value={metode} onChange={(e) => setMetode(e.target.value)}>
              {optionsFrom(metodeCobramentValues, METODE_COBRAMENT_LABELS).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </Select>
            <Input
              type="date"
              value={dataCobrament}
              onChange={(e) => setDataCobrament(e.target.value)}
              aria-label="Data de cobrament"
            />
            <Select value={etapa} onChange={(e) => setEtapa(e.target.value as typeof etapa)}>
              <option value="A compte">A compte (reserva anticipada)</option>
              <option value="Cobro">Cobro (pagament a l&apos;arribada)</option>
              <option value="Total">Total (pagament complet)</option>
              <option value="Altre">Altre…</option>
            </Select>
            {etapa === 'Altre' && (
              <Input
                placeholder="Descripció"
                value={altreText}
                onChange={(e) => setAltreText(e.target.value)}
                className="col-span-2"
              />
            )}
            <Input
              placeholder="Observacions internes (no apareix a la factura)"
              value={observacions}
              onChange={(e) => setObservacions(e.target.value)}
              className="col-span-2"
            />
            {tipus === 'PAGAMENT' && facturesActuals && facturesActuals.length > 0 && (
              <Select value={facturaIdDest} onChange={(e) => setFacturaIdDest(e.target.value)} className="col-span-2">
                <option value="">No afegir a cap factura</option>
                {facturesActuals.map((f) => (
                  <option key={f.id} value={f.id}>Afegir a la factura {f.numero}</option>
                ))}
              </Select>
            )}
          </div>

          {tipus === 'FIANCA' && nouEsDiposit && (
            <p className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900">
              Quedarà registrat com a <strong>dipòsit</strong>. La seva factura (simplificada, sense IVA, no compta com a
              ingrés) la crees tu quan vulguis a <strong>Facturació → Factura de dipòsit</strong>, on tries el número.
            </p>
          )}

          {/* Els pagaments es reparteixen sols per mesos en desar-los (i després es
              poden «Canviar»); només les fiances es reparteixen aquí a mà. */}
          {tipus !== 'FIANCA' ? null : !veureRepartir && !desglossar ? (
            <button
              type="button"
              onClick={() => setVeureRepartir(true)}
              className="inline-flex items-center gap-1 text-xs text-slate-400 underline hover:text-brand-700"
            >
              <CalendarRange className="h-3.5 w-3.5" /> Repartir a mà per mesos…
            </button>
          ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={desglossar} onChange={(e) => { setDesglossar(e.target.checked); if (e.target.checked && periodes.length === 0) afegirPeriode(); }} />
              {tipus === 'FIANCA'
                ? <>Repartir per període d&apos;estada (perquè a comptabilitat compti cada mes per separat)</>
                : <>Repartir a mà per mesos (si no ho marques, el Balanç per dies el reparteix sol per nits)</>}
            </label>
            <Button type="button" size="sm" variant="outline" onClick={proposarPerMesos} disabled={proposant || !importVal}>
              <CalendarRange className="h-4 w-4" /> {proposant ? 'Calculant…' : 'Proposar per mesos'}
            </Button>
          </div>
          )}

          {desglossar && (
            <div className="space-y-1.5 rounded-lg bg-slate-50 p-2">
              {propostaMsg && (
                <p className="rounded-md bg-brand-50 px-2 py-1.5 text-xs text-brand-800">{propostaMsg}</p>
              )}
              {periodes.map((p, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1.5">
                  <Input
                    type="date"
                    value={p.dataInici}
                    onChange={(e) => actualitzaPeriode(i, { dataInici: e.target.value })}
                    className="w-36"
                    aria-label="Data inici del període"
                  />
                  <span className="text-xs text-slate-400">a</span>
                  <Input
                    type="date"
                    value={p.dataFi}
                    onChange={(e) => actualitzaPeriode(i, { dataFi: e.target.value })}
                    className="w-36"
                    aria-label="Data fi del període"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="Import €"
                    value={p.import}
                    onChange={(e) => actualitzaPeriode(i, { import: e.target.value })}
                    className="w-24"
                  />
                  <button
                    type="button"
                    className="p-2 touch-manipulation text-slate-400 hover:text-red-600"
                    onClick={() => treuPeriode(i)}
                    title="Treure aquest període"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between pt-1">
                <Button type="button" size="sm" variant="ghost" onClick={afegirPeriode}>
                  <Plus className="h-4 w-4" /> Afegir període
                </Button>
                <span className="text-xs text-slate-500">
                  Total períodes: <strong>{formatEur(sumaPeriodes)}</strong>
                </span>
              </div>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={busy || (desglossar ? periodes.length === 0 || sumaPeriodes <= 0 : !importVal)}
            >
              {tipus === 'FIANCA' ? (nouEsDiposit ? 'Desar dipòsit' : 'Desar fiança') : 'Desar pagament'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel·lar
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => obrir('PAGAMENT')}>
            <Plus className="h-4 w-4" /> Afegir pagament
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-orange-400 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
            onClick={() => obrir('FIANCA')}
          >
            <ShieldCheck className="h-4 w-4" /> Afegir fiança
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-teal-400 text-teal-700 hover:bg-teal-50 hover:text-teal-800"
            onClick={() => obrir('DIPOSIT')}
            title="Dipòsit: la seva factura (sense IVA, no és ingrés) la crees a Facturació → «Factura de dipòsit»"
          >
            <FileText className="h-4 w-4" /> Afegir dipòsit
          </Button>
          <TornarDiners estanciaId={estanciaId} pagaments={pagaments.map((p) => ({ import: p.import, data: p.data }))} />
        </div>
      )}
      {error && !open && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
