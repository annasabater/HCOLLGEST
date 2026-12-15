'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { getJSON, postJSON, patchJSON, delJSON, ApiError } from '@/lib/api';
import { Receipt, ShieldCheck, ShieldOff, Pencil, Trash2, Undo2, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge, toneEstatDiposit, toneEstatFactura } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { formatEur, formatDate } from '@/lib/utils';
import { METODE_COBRAMENT_LABELS, metodeCobramentValues } from '@/lib/validation/enums';
import { tipusDocumentLabel, estatFacturaLabel } from '@/lib/factura-display';

function tipusHabitacio(nom: string | null | undefined): string {
  if (!nom) return 'Habitació';
  const num = parseInt(nom.replace(/\D/g, ''), 10);
  if (!isNaN(num) && num >= 1 && num <= 4) return 'Habitació doble';
  if (!isNaN(num) && num >= 5 && num <= 6) return 'Habitació individual';
  return nom;
}
function fmtDateShort(d: string | null | undefined): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('ca-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

interface FacturaLite {
  id: string;
  numero: string;
  data?: string;
  total: string | number;
  estat: 'PENDENT' | 'COBRADA';
  tipusDocument?: string;
  /** Contracte al qual pertany (per mostrar-lo si l'estada té ampliacions). */
  contracte?: string;
  /** True si la factura és d'un altre tram/contracte de l'estada (no d'aquest). */
  esAltra?: boolean;
  /** Si és una simplificada amb factura fiscal vinculada, el número de la fiscal. */
  fiscalNum?: string;
  /** Document de dipòsit (no és ingrés): import i estat del dipòsit vinculat. */
  esDiposit?: boolean;
  /** Document de devolució d'un dipòsit (26009.5): també sense IVA, no és ingrés. */
  esDevolucio?: boolean;
  /** Si és una devolució: el dipòsit que torna. */
  devolucioDipositId?: string;
  importDiposit?: number;
  estatDiposit?: 'EN_CUSTODIA' | 'TORNAT' | 'RETINGUT';
  dipositId?: string;
}

const ESTAT_DIPOSIT_LABEL: Record<'EN_CUSTODIA' | 'TORNAT' | 'RETINGUT', string> = {
  EN_CUSTODIA: 'En custòdia',
  TORNAT: 'Tornat',
  RETINGUT: 'Retingut',
};
interface PagamentLite {
  id: string;
  import: number;
  descripcio: string | null;
  metode: keyof typeof METODE_COBRAMENT_LABELS;
  data: string;
  facturaId: string | null;
}
interface FiancaLite {
  id: string;
  import: number;
  notes: string | null;
  metode: keyof typeof METODE_COBRAMENT_LABELS;
  data: string;
  estat: string;
  facturaId: string | null;
  /** Dipòsit (es documenta amb «Factura de dipòsit»), no una fiança qualsevol. */
  esDiposit?: boolean;
}

export function FacturaPanel({
  estanciaId,
  factures,
  habitacioNom,
  numViatgers,
  dataEntrada,
  dataSortida,
  pagaments = [],
  fiances = [],
  habitacioOpcions,
}: {
  estanciaId: string;
  factures: FacturaLite[];
  habitacioNom?: string | null;
  numViatgers?: number | null;
  dataEntrada?: string | null;
  dataSortida?: string | null;
  pagaments?: PagamentLite[];
  fiances?: FiancaLite[];
  /** Habitacions facturables de l'estada (real + separades) amb el nre. de persones. */
  habitacioOpcions?: { nom: string | null; persones: number }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Confirmació d'eliminar en un diàleg de l'app (el confirm() del navegador falla a la tauleta).
  const [aEliminar, setAEliminar] = useState<{ id: string; num: string; esDiposit?: boolean } | null>(null);
  // Factures d'aquest tram vs. d'altres trams de l'estada (aquestes, plegades).
  const propies = factures.filter((f) => !f.esAltra);
  const altres = factures.filter((f) => f.esAltra);
  const [mostraAltres, setMostraAltres] = useState(false);
  // Es tria en obrir: "Factura simple" (fiança a part) o "Factura fiscal" (fiança
  // sempre inclosa al total, sèrie NN/YY).
  const [tipus, setTipus] = useState<'FACTURA_SIMPLIFICADA' | 'FACTURA'>('FACTURA_SIMPLIFICADA');
  const esFiscal = tipus === 'FACTURA';
  const [numero, setNumero] = useState('');
  const [dataFac, setDataFac] = useState(''); // data del document (yyyy-mm-dd)
  const [dataTocada, setDataTocada] = useState(false); // l'usuari l'ha canviada a mà
  const [selPag, setSelPag] = useState<Set<string>>(new Set());
  const [selFi, setSelFi] = useState<Set<string>>(new Set());
  // Simple: si la fiança seleccionada compta al total (fiscal sempre la inclou).
  const [ambFianca, setAmbFianca] = useState(true);
  // Mode "simple + fiscal alhora" (crea les dues amb el mateix import).
  const [dupla, setDupla] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Factura FISCAL a partir de simplificades existents (quan l'hoste la demana).
  const [fiscalOpen, setFiscalOpen] = useState(false);
  // «Factura de dipòsit»: factura simplificada sense IVA d'un dipòsit, creada a mà.
  const [dipOpen, setDipOpen] = useState(false);
  const [dipSel, setDipSel] = useState<string>('');
  const [dipNumero, setDipNumero] = useState('');
  const [dipData, setDipData] = useState('');
  const [dipBusy, setDipBusy] = useState(false);
  const [dipError, setDipError] = useState<string | null>(null);
  const [selSimples, setSelSimples] = useState<Set<string>>(new Set());
  const [fiscalNumero, setFiscalNumero] = useState('');
  const [fiscalData, setFiscalData] = useState('');
  const [fiscalBusy, setFiscalBusy] = useState(false);
  const [fiscalError, setFiscalError] = useState<string | null>(null);

  // Edició inline d'una factura (número + línies) sense sortir de l'estada.
  const [editId, setEditId] = useState<string | null>(null);
  const [editNumero, setEditNumero] = useState('');
  const [editLinies, setEditLinies] = useState<{ concepte: string; descripcio: string; import: string }[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Factura rectificativa (reducció): quan s'han retornat diners.
  const [rectOpen, setRectOpen] = useState(false);
  const [rectFacturaId, setRectFacturaId] = useState('');
  const [rectImport, setRectImport] = useState('');
  const [rectMotiu, setRectMotiu] = useState('reducció de l’estada');
  const [selDevolucions, setSelDevolucions] = useState<Set<string>>(new Set());
  const [rectBusy, setRectBusy] = useState(false);
  // Tornar un dipòsit des de la seva etiqueta: data, quant es torna, com i (si en part) el motiu.
  const [tornant, setTornant] = useState<{ id: string; import: number } | null>(null);
  const [tornData, setTornData] = useState('');
  const [tornImport, setTornImport] = useState('');
  const [tornMetode, setTornMetode] = useState('EFECTIU');
  const [tornMotiu, setTornMotiu] = useState('');
  // Tornar a custòdia un dipòsit ja tornat/retingut (amb el número de la devolució que s'esborra).
  const [desfent, setDesfent] = useState<{ id: string; devolucio: string | null } | null>(null);
  const [rectError, setRectError] = useState<string | null>(null);

  // Devolucions detectades (cobraments negatius ENCARA sense factura): habiliten
  // la rectificativa i, si es seleccionen, queden vinculades al document nou.
  const devolucions = pagaments.filter((p) => p.import < 0 && !p.facturaId);
  const totalDevolucions = Math.abs(devolucions.reduce((a, p) => a + p.import, 0));
  const facturesSimples = factures.filter((f) => f.tipusDocument !== 'FACTURA');
  // Una rectificativa només pot rectificar una factura positiva (no una altra
  // rectificativa ni un document de dipòsit).
  const facturesRectificables = factures.filter((f) => Number(f.total) > 0 && !f.esDiposit);
  // Surt sempre que hi hagi una factura per rectificar: amb devolució (has tornat
  // diners) o sense (per corregir un error de la factura).
  const potRectificar = facturesRectificables.length > 0;
  // Simplificades que encara NO tenen factura fiscal vinculada i són positives
  // (candidates a agrupar en una factura fiscal quan l'hoste la demana).
  const simplesDisponibles = facturesSimples.filter((f) => !f.fiscalNum && Number(f.total) > 0);
  const totalSimplesSel = simplesDisponibles
    .filter((f) => selSimples.has(f.id))
    .reduce((a, f) => a + Number(f.total), 0);

  function obrirFiscalDeSimples() {
    setFiscalError(null);
    setSelSimples(new Set(simplesDisponibles.map((f) => f.id))); // per defecte, totes
    setFiscalNumero('');
    setFiscalData('');
    setFiscalOpen(true);
  }
  const toggleSimple = (id: string) =>
    setSelSimples((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function crearFiscalDeSimples(e: React.FormEvent) {
    e.preventDefault();
    if (selSimples.size === 0) { setFiscalError('Selecciona almenys una factura simplificada.'); return; }
    setFiscalBusy(true);
    setFiscalError(null);
    try {
      const res = await postJSON<{ factura: { id: string } }>(
        `/api/estancies/${estanciaId}/factura-fiscal-simples`,
        { simplesIds: [...selSimples], numero: fiscalNumero.trim() || undefined, data: fiscalData || undefined },
      );
      setFiscalOpen(false);
      if (res?.factura?.id) window.open(`/imprimir/factura/${res.factura.id}`, '_blank', 'noopener,noreferrer');
      router.refresh();
    } catch (err) {
      setFiscalError(err instanceof ApiError ? err.message : 'Error creant la factura fiscal');
    } finally {
      setFiscalBusy(false);
    }
  }

  function obrirRectificativa() {
    setRectError(null);
    // Original per defecte: la factura simplificada d'AQUEST contracte (on hi ha la
    // devolució); si no n'hi ha, la d'un altre tram de l'estada.
    const propies = facturesRectificables.filter((f) => !f.esAltra);
    const orig =
      propies.find((f) => f.tipusDocument !== 'FACTURA') ??
      propies[0] ??
      facturesRectificables.find((f) => f.tipusDocument !== 'FACTURA') ??
      facturesRectificables[0];
    setRectFacturaId(orig?.id ?? '');
    setSelDevolucions(new Set(devolucions.map((p) => p.id)));
    setRectImport(totalDevolucions ? totalDevolucions.toFixed(2) : '');
    // Sense devolució, és per corregir un error de la factura.
    setRectMotiu(devolucions.length > 0 ? 'reducció de l’estada' : 'correcció d’un error a la factura');
    setRectOpen(true);
  }

  async function crearRectificativa(e: React.FormEvent) {
    e.preventDefault();
    const imp = Number(rectImport.replace(',', '.'));
    if (!rectFacturaId) { setRectError('Tria la factura que es rectifica.'); return; }
    if (!imp || imp <= 0) { setRectError("Indica l'import de la reducció (positiu)."); return; }
    const original = facturesRectificables.find((f) => f.id === rectFacturaId);
    if (original && imp > Number(original.total) + 0.005) {
      setRectError(`La reducció no pot ser més gran que la factura (${formatEur(Number(original.total))}).`);
      return;
    }
    setRectBusy(true);
    setRectError(null);
    try {
      const res = await postJSON<{ factura: { id: string } }>(
        `/api/estancies/${estanciaId}/factura-rectificativa`,
        {
          facturaOriginalId: rectFacturaId,
          import: imp,
          motiu: rectMotiu.trim() || undefined,
          cobramentIds: [...selDevolucions],
        },
      );
      setRectOpen(false);
      if (res?.factura?.id) {
        window.open(`/imprimir/factura-simple/${res.factura.id}`, '_blank', 'noopener,noreferrer');
      }
      router.refresh();
    } catch (err) {
      setRectError(err instanceof ApiError ? err.message : 'Error creant la rectificativa');
    } finally {
      setRectBusy(false);
    }
  }

  // Pendents de facturar: pagaments sense factura i fiances en custòdia sense factura.
  const pagamentsLliures = pagaments.filter((p) => !p.facturaId);
  const fiancesLliures = fiances.filter((f) => f.estat === 'EN_CUSTODIA' && !f.facturaId && !f.esDiposit);
  // Candidats a «Factura de dipòsit»: en custòdia i sense cap factura. Primer els dipòsits.
  const dipositsLliures = fiances
    .filter((f) => f.estat === 'EN_CUSTODIA' && !f.facturaId)
    .sort((a, b) => Number(!!b.esDiposit) - Number(!!a.esDiposit));

  async function obrirFacturaDiposit() {
    const primer = dipositsLliures[0];
    setDipSel(primer?.id ?? '');
    setDipData((primer?.data ?? new Date().toISOString()).slice(0, 10));
    setDipError(null);
    setDipNumero('');
    setDipOpen(true);
    try {
      const res = await getJSON<{ numero: string }>(
        `/api/factures/seguent-numero?estanciaId=${estanciaId}&tipus=FACTURA_SIMPLIFICADA`,
      );
      setDipNumero(res.numero);
    } catch {
      /* el servidor posarà el següent si queda buit */
    }
  }

  async function crearFacturaDiposit(e: React.FormEvent) {
    e.preventDefault();
    if (!dipSel) { setDipError('Tria el dipòsit.'); return; }
    setDipBusy(true);
    setDipError(null);
    try {
      const res = await postJSON<{ factura: { id: string } }>(`/api/diposits/${dipSel}/document`, {
        numero: dipNumero.trim() || undefined,
        data: dipData || undefined,
      });
      setDipOpen(false);
      if (res?.factura?.id) window.open(`/imprimir/factura-simple/${res.factura.id}`, '_blank', 'noopener,noreferrer');
      router.refresh();
    } catch (err) {
      setDipError(err instanceof ApiError ? err.message.replace(/^Validación fallida:\s*/, '') : 'Error creant la factura de dipòsit');
    } finally {
      setDipBusy(false);
    }
  }

  const totalPag = pagamentsLliures.filter((p) => selPag.has(p.id)).reduce((a, p) => a + p.import, 0);
  const totalFi = fiancesLliures.filter((f) => selFi.has(f.id)).reduce((a, f) => a + f.import, 0);
  // La fiança compta al total si és fiscal, dupla, o si a la simple s'ha triat "amb fiança".
  const incloureFianca = esFiscal || dupla || ambFianca;
  const totalFactura = incloureFianca ? totalPag + totalFi : totalPag;

  // Habitació que sortirà a la factura: la real o una de "separada" (per a viatgers
  // que als papers consten en una altra habitació).
  const opcionsHab: { nom: string | null; persones: number }[] =
    habitacioOpcions && habitacioOpcions.length > 0
      ? habitacioOpcions
      : [{ nom: habitacioNom ?? null, persones: numViatgers ?? 0 }];
  const [habIdx, setHabIdx] = useState(0);
  const habSel = opcionsHab[Math.min(habIdx, opcionsHab.length - 1)]!;

  function buildDesc(): string {
    const nomHab = habSel.nom ?? habitacioNom ?? null;
    const habLabel = tipusHabitacio(nomHab);
    const n = habSel.persones || numViatgers || 0;
    const personesLabel = n ? ` (${n} ${n === 1 ? 'persona' : 'persones'})` : '';
    const datesLabel =
      dataEntrada && dataSortida ? ` · Del ${fmtDateShort(dataEntrada)} al ${fmtDateShort(dataSortida)}` : '';
    return nomHab ? `${habLabel}${personesLabel}${datesLabel}` : 'Allotjament';
  }

  // Data per defecte = la del pagament/fiança SELECCIONAT més recent. No es toca
  // si l'usuari ja l'ha canviada a mà (tocada).
  function recalcData(selP: Set<string>, selF: Set<string>, tocada: boolean) {
    if (tocada) return;
    const dts = [
      ...pagamentsLliures.filter((p) => selP.has(p.id)).map((p) => p.data),
      ...fiancesLliures.filter((f) => selF.has(f.id)).map((f) => f.data),
    ].filter(Boolean).sort();
    setDataFac((dts[dts.length - 1] ?? new Date().toISOString()).slice(0, 10));
  }

  const togglePag = (id: string) => {
    const n = new Set(selPag); if (n.has(id)) n.delete(id); else n.add(id);
    setSelPag(n);
    recalcData(n, selFi, dataTocada);
  };
  const toggleFi = (id: string) => {
    const n = new Set(selFi); if (n.has(id)) n.delete(id); else n.add(id);
    setSelFi(n);
    recalcData(selPag, n, dataTocada);
  };

  async function obrir(mode: 'simple' | 'fiscal' | 'dupla') {
    const t = mode === 'fiscal' ? 'FACTURA' : 'FACTURA_SIMPLIFICADA';
    setTipus(t);
    setDupla(mode === 'dupla');
    setError(null);
    setAmbFianca(true);
    // Preselecciona tots els pendents (el cas habitual: facturar-ho tot).
    const selP = new Set(pagamentsLliures.map((p) => p.id));
    const selF = new Set(fiancesLliures.map((f) => f.id));
    setSelPag(selP);
    setSelFi(selF);
    // Data per defecte: la del pagament/fiança SELECCIONAT més recent (o avui).
    setDataTocada(false);
    recalcData(selP, selF, false);
    if (mode === 'dupla') {
      setNumero(''); // números automàtics (fiscal NN/YY + contracte)
    } else {
      try {
        const res = await getJSON<{ numero: string }>(
          `/api/factures/seguent-numero?estanciaId=${estanciaId}&tipus=${t}`,
        );
        setNumero(res.numero);
      } catch {
        setNumero('');
      }
    }
    setOpen(true);
  }

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (selPag.size === 0 && selFi.size === 0) {
      setError('Selecciona almenys un pagament o una fiança.');
      return;
    }
    setSaving(true);
    setError(null);
    // Descripció: allotjament + "A compte" en una segona línia NOMÉS si algun
    // pagament seleccionat és "A compte" (els altres conceptes no s'hi afegeixen).
    const teACompte = pagamentsLliures
      .filter((p) => selPag.has(p.id))
      .some((p) => (p.descripcio ?? '').trim().toLowerCase() === 'a compte');
    const desc = teACompte ? `${buildDesc()}\nA compte` : buildDesc();
    try {
      if (dupla) {
        const res = await postJSON<{ fiscal: { id: string } }>(
          `/api/estancies/${estanciaId}/factura-dupla`,
          {
            pagamentIds: [...selPag],
            fiancaIds: [...selFi],
            data: dataFac || undefined,
            descripcioAllotjament: desc,
          },
        );
        setOpen(false);
        if (res?.fiscal?.id) {
          window.open(`/imprimir/factura/${res.fiscal.id}`, '_blank', 'noopener,noreferrer');
        }
        router.refresh();
        return;
      }
      const res = await postJSON<{ factura: { id: string } }>(
        `/api/estancies/${estanciaId}/factura-seleccio`,
        {
          pagamentIds: [...selPag],
          fiancaIds: [...selFi],
          tipusDocument: tipus,
          ambFianca: incloureFianca,
          numero: numero.trim() || undefined,
          data: dataFac || undefined,
          descripcioAllotjament: desc,
        },
      );
      setOpen(false);
      // En crear, obre directament la impressió (fiscal o simple), sense passar
      // per la pàgina de detall.
      if (res?.factura?.id) {
        const url = esFiscal
          ? `/imprimir/factura/${res.factura.id}`
          : `/imprimir/factura-simple/${res.factura.id}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error creant la factura');
    } finally {
      setSaving(false);
    }
  }

  function printUrl(f: FacturaLite): string {
    return f.tipusDocument === 'FACTURA'
      ? `/imprimir/factura/${f.id}`
      : `/imprimir/factura-simple/${f.id}`;
  }

  async function eliminarFactura(id: string) {
    try {
      await delJSON(`/api/factures/${id}`);
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "No s'ha pogut eliminar la factura");
    }
  }

  async function toggleEstat(id: string, actual: 'PENDENT' | 'COBRADA') {
    const nou = actual === 'COBRADA' ? 'PENDENT' : 'COBRADA';
    try {
      await patchJSON(`/api/factures/${id}`, { estat: nou });
      router.refresh();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "No s'ha pogut canviar l'estat");
    }
  }

  // Dipòsit en custòdia → obre el diàleg de devolució (data, import, com es torna).
  // Un de resolt (Tornat o Retingut) torna a custòdia amb un clic (desfà l'error).
  async function toggleEstatDiposit(dipositId: string, actual: 'EN_CUSTODIA' | 'TORNAT' | 'RETINGUT', importDiposit: number) {
    if (actual === 'EN_CUSTODIA') {
      setTornant({ id: dipositId, import: importDiposit });
      setTornData(new Date().toISOString().slice(0, 10));
      setTornImport(String(importDiposit));
      setTornMetode(fiances.find((x) => x.id === dipositId)?.metode ?? 'EFECTIU');
      setTornMotiu('');
      return;
    }
    // Tornar a custòdia esborra la devolució: es demana confirmació abans.
    setDesfent({ id: dipositId, devolucio: factures.find((x) => x.devolucioDipositId === dipositId)?.numero ?? null });
  }

  async function desaDiposit(dipositId: string, body: Record<string, unknown>) {
    try {
      await patchJSON(`/api/diposits/${dipositId}`, body);
      router.refresh();
    } catch (err) {
      alert(
        err instanceof ApiError ? err.message.replace(/^Validación fallida:\s*/, '') : "No s'ha pogut canviar l'estat del dipòsit",
      );
    }
  }

  // Tornar: si es torna menys del que és el dipòsit, la resta queda retinguda.
  const tornQuant = Number(tornImport.replace(',', '.'));
  const tornParcial = !!tornant && tornImport !== '' && tornQuant < tornant.import;
  function confirmaTornar() {
    const t = tornant;
    setTornant(null);
    if (!t) return;
    const quant = Math.max(0, Math.min(tornQuant || 0, t.import));
    void desaDiposit(
      t.id,
      quant >= t.import
        ? { estat: 'TORNAT', dataResolucio: tornData || undefined, metodeResolucio: tornMetode }
        : {
            estat: 'RETINGUT',
            dataResolucio: tornData || undefined,
            importRetingut: Math.round((t.import - quant) * 100) / 100,
            metodeResolucio: quant > 0 ? tornMetode : undefined,
            motiu: tornMotiu.trim() || undefined,
          },
    );
  }

  async function obrirEdicio(f: FacturaLite) {
    try {
      const r = await getJSON<{
        factura: { numero: string; linies: { concepte: string; descripcio: string | null; import: number | string }[] };
      }>(`/api/factures/${f.id}`);
      setEditNumero(r.factura.numero);
      setEditLinies(
        r.factura.linies.map((l) => ({ concepte: l.concepte, descripcio: l.descripcio ?? '', import: String(Number(l.import)) })),
      );
      setEditError(null);
      setEditId(f.id);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "No s'ha pogut carregar la factura");
    }
  }

  async function desarEdicio() {
    if (!editId) return;
    const linies = editLinies
      .filter((l) => l.descripcio.trim() || Number(l.import))
      .map((l) => ({ concepte: l.concepte, descripcio: l.descripcio.trim() || 'Concepte', import: Number(l.import) || 0 }));
    if (linies.length === 0) {
      setEditError('Cal almenys una línia.');
      return;
    }
    setEditBusy(true);
    setEditError(null);
    try {
      await patchJSON(`/api/factures/${editId}`, { numero: editNumero.trim() || undefined, linies });
      setEditId(null);
      router.refresh();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Error desant la factura');
    } finally {
      setEditBusy(false);
    }
  }

  const renderFila = (f: FacturaLite) => (
        <div key={f.id} className="rounded-lg border border-slate-200">
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <a
              href={printUrl(f)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 items-center gap-2 font-medium text-slate-800 hover:underline"
              title="Obrir / imprimir"
            >
              <Receipt className="h-4 w-4 shrink-0 text-slate-400" /> {f.numero}
              {f.tipusDocument && (
                <span className="truncate text-xs font-normal text-slate-400">
                  {tipusDocumentLabel(f.tipusDocument, Number(f.total))}
                </span>
              )}
              {f.esDiposit && (
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${f.esDevolucio ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-teal-300 bg-teal-50 text-teal-800'}`}
                  title={
                    f.esDevolucio
                      ? 'Devolució de dipòsit: sense IVA, no és ingrés ni abonament'
                      : 'Document de dipòsit: sense IVA, no és un ingrés'
                  }
                >
                  {f.esDevolucio ? 'Devolució' : 'Dipòsit'}
                </span>
              )}
              {f.contracte && (
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal text-slate-500">
                  {f.contracte}
                </span>
              )}
              {f.fiscalNum && (
                <span className="shrink-0 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-normal text-brand-700" title="Factura fiscal vinculada">
                  → fiscal {f.fiscalNum}
                </span>
              )}
            </a>
            <div className="flex items-center gap-2">
              {f.esDevolucio ? (
                <>
                  <span title="Import retornat a l'hoste (no és ingrés ni despesa)">{formatEur(f.importDiposit ?? 0)}</span>
                  <Badge tone="retornat">{"Retornat a l'hoste"}</Badge>
                </>
              ) : f.esDiposit ? (
                <>
                  <span title="Import del dipòsit (no compta com a ingrés)">{formatEur(f.importDiposit ?? 0)}</span>
                  {f.dipositId ? (
                    <button
                      type="button"
                      onClick={() => toggleEstatDiposit(f.dipositId!, f.estatDiposit ?? 'EN_CUSTODIA', f.importDiposit ?? 0)}
                      title={(f.estatDiposit ?? 'EN_CUSTODIA') === 'EN_CUSTODIA' ? 'Marcar com a tornat' : 'Tornar a custòdia (desfer)'}
                      className="cursor-pointer"
                    >
                      <Badge tone={toneEstatDiposit(f.estatDiposit)}>
                        {ESTAT_DIPOSIT_LABEL[f.estatDiposit ?? 'EN_CUSTODIA']}
                      </Badge>
                    </button>
                  ) : (
                    <Badge tone={toneEstatDiposit(f.estatDiposit)}>
                      {ESTAT_DIPOSIT_LABEL[f.estatDiposit ?? 'EN_CUSTODIA']}
                    </Badge>
                  )}
                </>
              ) : (
                <>
                  {formatEur(Number(f.total))}
                  <button
                    type="button"
                    onClick={() => toggleEstat(f.id, f.estat)}
                    title="Canviar entre Cobrada i Pendent"
                    className="cursor-pointer"
                  >
                    <Badge tone={toneEstatFactura(f.estat, Number(f.total))}>
                      {estatFacturaLabel(f.estat, Number(f.total))}
                    </Badge>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => (editId === f.id ? setEditId(null) : obrirEdicio(f))}
                title="Editar la factura aquí"
                className="p-2 touch-manipulation text-slate-400 hover:text-brand-600"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAEliminar({ id: f.id, num: f.numero, esDiposit: f.esDiposit })}
                title="Eliminar"
                className="p-2 touch-manipulation text-slate-400 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Editor inline: número + línies, sense sortir de l'estada */}
          {editId === f.id && (
            <div className="space-y-2 border-t border-slate-100 px-3 py-3">
              <label className="flex items-center gap-2 text-sm">
                <span className="text-xs font-medium text-slate-500">Núm. factura:</span>
                <Input className="h-9 w-44" value={editNumero} onChange={(e) => setEditNumero(e.target.value)} />
              </label>
              {editLinies.map((l, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    className="h-9 flex-1"
                    placeholder="Concepte"
                    value={l.descripcio}
                    onChange={(e) => setEditLinies((p) => p.map((x, xi) => (xi === i ? { ...x, descripcio: e.target.value } : x)))}
                  />
                  <Input
                    className="h-9 w-28 text-right"
                    type="number"
                    step="0.01"
                    placeholder="Import €"
                    value={l.import}
                    onChange={(e) => setEditLinies((p) => p.map((x, xi) => (xi === i ? { ...x, import: e.target.value } : x)))}
                  />
                  {editLinies.length > 1 && (
                    <button
                      type="button"
                      className="p-2 touch-manipulation text-slate-400 hover:text-red-600"
                      title="Treure línia"
                      onClick={() => setEditLinies((p) => p.filter((_, xi) => xi !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditLinies((p) => [...p, { concepte: 'EXTRA', descripcio: '', import: '' }])}
                >
                  + Afegir línia
                </Button>
                <span className="ml-auto text-sm text-slate-600">
                  Total: <strong>{formatEur(editLinies.reduce((a, l) => a + (Number(l.import) || 0), 0))}</strong>
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditId(null)} disabled={editBusy}>
                  Cancel·lar
                </Button>
                <Button type="button" size="sm" onClick={desarEdicio} disabled={editBusy}>
                  {editBusy ? 'Desant…' : 'Desar'}
                </Button>
              </div>
              {editError && <p className="text-xs text-red-600">{editError}</p>}
            </div>
          )}
        </div>
  );

  return (
    <div className="space-y-3">
      <ConfirmDialog
        open={aEliminar !== null}
        title={aEliminar?.esDiposit ? `Eliminar el document de dipòsit ${aEliminar.num}?` : `Eliminar la factura ${aEliminar?.num ?? ''}?`}
        message={
          aEliminar?.esDiposit
            ? "El dipòsit es manté a Pagaments i fiances; només s'elimina el document i el seu número queda lliure."
            : "Els pagaments tornen a «a compte» de l'estada."
        }
        onConfirm={() => {
          const id = aEliminar?.id;
          setAEliminar(null);
          if (id) void eliminarFactura(id);
        }}
        onCancel={() => setAEliminar(null)}
      />
      <ConfirmDialog
        open={desfent !== null}
        title="Segur que vols tornar el dipòsit a custòdia?"
        message={
          desfent?.devolucio
            ? `Hi ha la factura simplificada de devolució ${desfent.devolucio.replace(/^\d{4}-/, '')}. S'esborrarà i el seu número quedarà lliure.`
            : 'El dipòsit tornarà a constar com a diners en custòdia.'
        }
        confirmLabel="Tornar a custòdia"
        onConfirm={() => {
          const d = desfent;
          setDesfent(null);
          if (d) void desaDiposit(d.id, { estat: 'EN_CUSTODIA' });
        }}
        onCancel={() => setDesfent(null)}
      />
      <ConfirmDialog
        open={tornant !== null}
        title={`Tornar el dipòsit${tornant ? ` de ${formatEur(tornant.import)}` : ''}?`}
        message={
          tornParcial
            ? `Tornes ${formatEur(Math.max(0, tornQuant || 0))} i et quedes ${formatEur((tornant?.import ?? 0) - Math.max(0, tornQuant || 0))} (ingrés sense IVA). Es crearà el document «Devolució del dipòsit» amb el que tornes.`
            : "Surt de la custòdia i es retorna a l'hoste. No és ingrés. Es crearà el document «Devolució del dipòsit» amb el número següent."
        }
        confirmLabel="Tornar"
        danger={false}
        extra={
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="torn-data" className="mb-1 block text-xs text-slate-500">Data de la devolució</label>
              <Input id="torn-data" type="date" value={tornData} onChange={(e) => setTornData(e.target.value)} />
            </div>
            <div>
              <label htmlFor="torn-import" className="mb-1 block text-xs text-slate-500">Import que tornes</label>
              <Input id="torn-import" type="number" step="0.01" min="0" value={tornImport} onChange={(e) => setTornImport(e.target.value)} />
            </div>
            {!(tornParcial && (tornQuant || 0) <= 0) && (
              <div>
                <label htmlFor="torn-metode" className="mb-1 block text-xs text-slate-500">Com el tornes</label>
                <Select id="torn-metode" value={tornMetode} onChange={(e) => setTornMetode(e.target.value)}>
                  {metodeCobramentValues.map((m) => (
                    <option key={m} value={m}>{METODE_COBRAMENT_LABELS[m]}</option>
                  ))}
                </Select>
              </div>
            )}
            {tornParcial && (
              <div className="col-span-2">
                <label htmlFor="torn-motiu" className="mb-1 block text-xs text-slate-500">Motiu del que et quedes (opcional)</label>
                <Input
                  id="torn-motiu"
                  placeholder="Desperfecte, neteja extra…"
                  value={tornMotiu}
                  onChange={(e) => setTornMotiu(e.target.value)}
                />
              </div>
            )}
          </div>
        }
        onConfirm={confirmaTornar}
        onCancel={() => setTornant(null)}
      />
      {propies.length === 0 && altres.length === 0 && !open && (
        <p className="text-sm text-slate-400 italic">Sense factures.</p>
      )}
      {propies.map(renderFila)}

      {altres.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50/60">
          <button
            type="button"
            onClick={() => setMostraAltres((v) => !v)}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
            aria-expanded={mostraAltres}
          >
            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${mostraAltres ? 'rotate-180' : ''}`} />
            <span className="font-medium text-slate-600">Factures d&apos;altres trams de l&apos;estada</span>
            <span className="text-slate-400">({altres.length})</span>
          </button>
          {mostraAltres && (
            <div className="space-y-2 border-t border-slate-100 p-2">{altres.map(renderFila)}</div>
          )}
        </div>
      )}

      {open ? (
        <form onSubmit={crear} className="space-y-3 rounded-lg border border-slate-200 p-3">
          <p className="text-sm font-semibold text-slate-800">
            {dupla ? 'Nova factura simple + fiscal' : esFiscal ? 'Nova factura fiscal' : 'Nova factura simple'}
          </p>
          {dupla ? (
            <p className="text-xs text-slate-500">
              Es crearan dues factures amb el mateix import: una <strong>fiscal</strong> (sèrie NN/YY, va a
              Veri*Factu) i una <strong>simplificada</strong> (número de contracte). L&apos;ingrés només es
              compta un cop.
            </p>
          ) : (
            /* Número: contracte (26004…) per a la simple; sèrie NN/YY per a la fiscal */
            <label className="flex items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-500">Núm. factura:</span>
              <Input
                className="h-9 w-40"
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
              />
            </label>
          )}

          {/* Data del document (per defecte, la del pagament) */}
          <label className="flex items-center gap-2 text-sm">
            <span className="text-xs font-medium text-slate-500">Data factura:</span>
            <Input
              type="date"
              className="h-9 w-44"
              value={dataFac}
              onChange={(e) => { setDataFac(e.target.value); setDataTocada(true); }}
            />
          </label>

          {/* Si hi ha viatgers amb habitació separada, tria quina habitació surt a la factura */}
          {opcionsHab.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-500">Habitació de la factura:</span>
              <Select
                className="h-9 max-w-64"
                value={String(habIdx)}
                onChange={(e) => setHabIdx(Number(e.target.value))}
              >
                {opcionsHab.map((o, i) => (
                  <option key={i} value={i}>
                    Habitació {o.nom ?? '—'} · {o.persones} {o.persones === 1 ? 'persona' : 'persones'}
                    {i === 0 ? ' (real)' : ' (separada)'}
                  </option>
                ))}
              </Select>
            </label>
          )}

          {/* Pagaments (ingrés) */}
          <div>
            <p className="mb-1 text-xs font-medium text-slate-500">Pagaments (ingrés)</p>
            {pagamentsLliures.length === 0 ? (
              <p className="text-xs italic text-slate-400">Cap pagament pendent de facturar.</p>
            ) : (
              <div className="space-y-1">
                {pagamentsLliures.map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  >
                    <input type="checkbox" checked={selPag.has(p.id)} onChange={() => togglePag(p.id)} />
                    <span className="font-medium text-slate-800">{formatEur(p.import)}</span>
                    <span className="text-slate-400">
                      {p.descripcio ? `· ${p.descripcio} ` : ''}· {METODE_COBRAMENT_LABELS[p.metode]} · {formatDate(p.data)}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Fiança (a part) */}
          {fiancesLliures.length > 0 && (
            <div>
              {esFiscal || dupla ? (
                <p className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-500">
                  <ShieldCheck className="h-3.5 w-3.5" /> Fiança (inclosa al total)
                </p>
              ) : (
                <div className="mb-2">
                  <p className="mb-1.5 text-xs font-medium text-slate-500">Fiança inclosa a la factura:</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAmbFianca(true)}
                      className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                        ambFianca
                          ? 'border-amber-400 bg-amber-50 text-amber-700'
                          : 'border-slate-200 bg-white text-slate-500 hover:border-amber-300'
                      }`}
                    >
                      <ShieldCheck className="h-4 w-4" /> Amb fiança
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmbFianca(false)}
                      className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                        !ambFianca
                          ? 'border-slate-400 bg-slate-100 text-slate-700'
                          : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                      }`}
                    >
                      <ShieldOff className="h-4 w-4" /> Sense fiança
                    </button>
                  </div>
                </div>
              )}
              <div className="space-y-1">
                {fiancesLliures.map((f) => (
                  <label
                    key={f.id}
                    className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/40 px-3 py-1.5 text-sm"
                  >
                    <input type="checkbox" checked={selFi.has(f.id)} onChange={() => toggleFi(f.id)} />
                    <span className="font-medium text-slate-800">{formatEur(f.import)}</span>
                    <span className="text-slate-400">
                      · {f.notes ?? 'Fiança'} · {METODE_COBRAMENT_LABELS[f.metode]} · {formatDate(f.data)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Resum */}
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
            {dupla ? 'Cada factura: ' : esFiscal ? 'Factura fiscal: ' : 'Factura: '}
            <strong>{formatEur(totalFactura)}</strong>
            {totalFi > 0 && incloureFianca && <span className="text-slate-500"> (fiança inclosa)</span>}
            {totalFi > 0 && !incloureFianca && (
              <span className="text-slate-500"> · amb fiança: <strong>{formatEur(totalPag + totalFi)}</strong></span>
            )}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={saving || (selPag.size === 0 && selFi.size === 0)}>
              {saving ? 'Creant…' : dupla ? 'Crear les dues' : 'Crear factura'}
            </Button>
            <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setOpen(false)}>
              Cancel·lar
            </button>
          </div>
        </form>
      ) : rectOpen ? (
        <form onSubmit={crearRectificativa} className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/40 p-3">
          <p className="text-sm font-semibold text-slate-800">Factura rectificativa</p>
          {devolucions.length > 0 ? (
            <p className="text-xs text-slate-500">
              S&apos;ha detectat una devolució de <strong>{formatEur(totalDevolucions)}</strong>. Es crearà una
              factura rectificativa amb import <strong>negatiu</strong> que redueix la factura original, amb
              numeració pròpia (<code>R{String(new Date().getFullYear() % 100).padStart(2, '0')}-001</code>,{' '}
              <code>-002</code>…). No es torna a comptar cap ingrés (la devolució ja està registrada).
            </p>
          ) : (
            <p className="text-xs text-slate-600">
              No hi ha cap devolució apuntada: aquesta rectificativa és per <strong>corregir un error</strong> de la
              factura (rebaixa l&apos;import, en <strong>negatiu</strong>, amb numeració pròpia{' '}
              <code>R{String(new Date().getFullYear() % 100).padStart(2, '0')}-001</code>…). No mou cap diner. Si li has
              tornat diners, apunta-ho abans a «Pagaments i fiances» → «Tornar diners».
            </p>
          )}
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs font-medium text-slate-500">Rectifica la factura:</span>
            <Select
              className="h-9 max-w-64"
              value={rectFacturaId}
              onChange={(e) => setRectFacturaId(e.target.value)}
            >
              {facturesRectificables.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.numero} · {f.tipusDocument ? tipusDocumentLabel(f.tipusDocument, Number(f.total)) : 'Factura'} · {formatEur(Number(f.total))}
                  {f.contracte ? ` · contracte ${f.contracte}` : ''}
                </option>
              ))}
            </Select>
          </label>
          {devolucions.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-slate-500">
                Devolucions que cobreix aquesta rectificativa (queden vinculades, ja no sortiran com &quot;a compte
                sense factura&quot;):
              </p>
              <div className="space-y-1">
                {devolucions.map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={selDevolucions.has(p.id)}
                      onChange={() => {
                        const next = new Set(selDevolucions);
                        if (next.has(p.id)) next.delete(p.id);
                        else next.add(p.id);
                        setSelDevolucions(next);
                        const total = Math.abs(
                          devolucions.filter((d) => next.has(d.id)).reduce((a, d) => a + d.import, 0),
                        );
                        setRectImport(total ? total.toFixed(2) : '');
                      }}
                    />
                    <span className="font-medium text-slate-800">{formatEur(p.import)}</span>
                    <span className="text-slate-400">
                      {p.descripcio ? `· ${p.descripcio} ` : ''}· {METODE_COBRAMENT_LABELS[p.metode]} · {formatDate(p.data)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs font-medium text-slate-500">Import de la reducció (€):</span>
            <Input
              className="h-9 w-32 text-right"
              inputMode="decimal"
              value={rectImport}
              onChange={(e) => setRectImport(e.target.value)}
              placeholder="452,00"
            />
            <span className="text-xs text-slate-400">es desarà com a −{rectImport || '0'} €</span>
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs font-medium text-slate-500">Motiu:</span>
            <Input
              className="h-9 flex-1 min-w-48"
              value={rectMotiu}
              onChange={(e) => setRectMotiu(e.target.value)}
              placeholder="reducció de l’estada"
            />
          </label>
          {rectError && <p className="text-sm text-red-600">{rectError}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={rectBusy}>
              {rectBusy ? 'Creant…' : 'Crear rectificativa'}
            </Button>
            <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setRectOpen(false)}>
              Cancel·lar
            </button>
          </div>
        </form>
      ) : fiscalOpen ? (
        <form onSubmit={crearFiscalDeSimples} className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/30 p-3">
          <p className="text-sm font-semibold text-slate-800">Factura fiscal a partir de simplificades</p>
          <p className="text-xs text-slate-500">
            Tria les factures simplificades que vols agrupar en una factura fiscal. Es conserven com a
            rebut; al Llibre d&apos;IVA hi comptaran un sol cop (la fiscal surt a la seva columna «F.»).
          </p>
          {simplesDisponibles.length === 0 ? (
            <p className="text-xs italic text-slate-400">
              No hi ha simplificades disponibles (ja tenen fiscal, o són abonos).
            </p>
          ) : (
            <div className="space-y-1">
              {simplesDisponibles.map((f) => (
                <label key={f.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
                  <input type="checkbox" checked={selSimples.has(f.id)} onChange={() => toggleSimple(f.id)} />
                  <span className="font-medium text-slate-800">{f.numero}</span>
                  {f.data && <span className="text-xs text-slate-400">{formatDate(f.data)}</span>}
                  {f.contracte && <span className="text-xs text-slate-400">· {f.contracte}</span>}
                  <span className="ml-auto font-medium text-slate-700">{formatEur(Number(f.total))}</span>
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-500">Data:</span>
              <Input type="date" className="h-9 w-40" value={fiscalData} onChange={(e) => setFiscalData(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-500">Núm. fiscal:</span>
              <Input className="h-9 w-28" placeholder="auto (01/26)" value={fiscalNumero} onChange={(e) => setFiscalNumero(e.target.value)} />
            </label>
            <span className="ml-auto text-sm text-slate-700">Total: <strong>{formatEur(totalSimplesSel)}</strong></span>
          </div>
          {fiscalError && <p className="text-sm text-red-600">{fiscalError}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={fiscalBusy || selSimples.size === 0}>
              {fiscalBusy ? 'Creant…' : 'Crear factura fiscal'}
            </Button>
            <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setFiscalOpen(false)}>
              Cancel·lar
            </button>
          </div>
        </form>
      ) : dipOpen ? (
        <form onSubmit={crearFacturaDiposit} className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/40 p-3">
          <p className="text-sm font-semibold text-slate-800">Factura de dipòsit</p>
          <p className="text-xs text-slate-500">
            Factura simplificada amb una sola línia de dipòsit, sense IVA. No compta com a ingrés.
          </p>
          <div className="space-y-1">
            {dipositsLliures.map((f) => (
              <label key={f.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
                <input
                  type="radio"
                  name="diposit-factura"
                  checked={dipSel === f.id}
                  onChange={() => { setDipSel(f.id); setDipData(f.data.slice(0, 10)); }}
                />
                <span
                  className={
                    'rounded-full border px-2 py-0.5 text-[11px] font-semibold ' +
                    (f.esDiposit ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-amber-300 bg-amber-100 text-amber-800')
                  }
                >
                  {f.esDiposit ? 'Dipòsit' : 'Fiança'}
                </span>
                <span className="font-medium text-slate-800">{formatEur(f.import)}</span>
                <span className="text-xs text-slate-400">
                  {f.notes ? `${f.notes} · ` : ''}{METODE_COBRAMENT_LABELS[f.metode]} · {formatDate(f.data)}
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-500">Núm. factura:</span>
              <Input className="h-9 w-36" value={dipNumero} onChange={(e) => setDipNumero(e.target.value)} placeholder="el següent" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-xs font-medium text-slate-500">Data:</span>
              <Input type="date" className="h-9 w-40" value={dipData} onChange={(e) => setDipData(e.target.value)} />
            </label>
          </div>
          {dipError && <p className="text-sm text-red-600">{dipError}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={dipBusy || !dipSel}>
              {dipBusy ? 'Creant…' : 'Crear factura de dipòsit'}
            </Button>
            <button type="button" className="text-sm text-slate-500 hover:underline" onClick={() => setDipOpen(false)}>
              Cancel·lar
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => obrir('simple')}>
            <Receipt className="h-4 w-4" /> Factura simple
          </Button>
          <Button variant="outline" size="sm" onClick={() => obrir('fiscal')}>
            <Receipt className="h-4 w-4" /> Factura fiscal
          </Button>
          {dipositsLliures.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="border-teal-400 text-teal-700 hover:bg-teal-50 hover:text-teal-800"
              onClick={obrirFacturaDiposit}
              title="Factura simplificada sense IVA d'un dipòsit (no compta com a ingrés)"
            >
              <Receipt className="h-4 w-4" /> Factura de dipòsit
            </Button>
          )}
          {simplesDisponibles.length > 0 && (
            <Button variant="outline" size="sm" onClick={obrirFiscalDeSimples} title="Agrupa factures simplificades en una factura fiscal">
              <Receipt className="h-4 w-4" /> Fiscal de simplificades
            </Button>
          )}
          {potRectificar && (
            <Button
              variant="outline"
              size="sm"
              onClick={obrirRectificativa}
              title="Rebaixa una factura: perquè has tornat diners o per corregir un error"
            >
              <Undo2 className="h-4 w-4" /> Factura rectificativa
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
