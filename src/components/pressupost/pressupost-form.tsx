'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2, Save, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Textarea, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { patchJSON, delJSON, ApiError } from '@/lib/api';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EstadaPicker } from '@/components/pressupost/estada-picker';
import { CanviHabitacioCard } from '@/components/pressupost/canvi-habitacio-card';
import { EnviarWhatsappCard } from '@/components/pressupost/enviar-whatsapp-card';
import type { GrupTarifa } from '@/lib/validation/tarifa-tipus';
import { LANGS, type Lang } from '@/lib/plantilles';
import { formatEur } from '@/lib/utils';
import { ConceptesEditor, totalsDe, importNum, r2 } from '@/components/pressupost/conceptes-editor';
import type { VersioPressupost } from '@/lib/pressupost-versio';

export interface PressupostData {
  id: string;
  numero: string;
  data: string; // ISO yyyy-mm-dd
  validesa: string | null;
  idioma: Lang;
  estanciaId: string | null;
  estanciaLabel: string | null;
  clientNom: string;
  clientNif: string;
  clientAdreca: string;
  clientLocalitat: string;
  compte: string;
  notes: string;
  ivaPercent: number;
  ocultaIva: boolean; // al document imprès, només el Total (sense Base ni IVA)
  linies: { descripcio: string; import: string }[]; // el que s'envia al client
  liniesDetall: { descripcio: string; import: string }[]; // el detall, per a nosaltres
  // Per enviar-lo per WhatsApp.
  telefon: string;
  entrada: string; // ISO yyyy-mm-dd o ''
  sortida: string;
  whatsappEnviatEl: string | null; // ISO
  whatsappVersio: VersioPressupost | null; // quina versió s'hi va enviar
}

/** Pressupost creat des de la calculadora amb canvi d'habitació (dades a la URL). */
export interface CalculOrigen {
  grup: GrupTarifa;
  entrada: string;
  sortida: string;
  mostrarCanvi: boolean;
}

export function PressupostForm({
  inicial,
  calcul = null,
  signatura,
}: {
  inicial: PressupostData;
  calcul?: CalculOrigen | null;
  signatura: string; // final del missatge de WhatsApp («Anna · Hostal Coll»)
}) {
  const router = useRouter();
  const [v, setV] = useState<PressupostData>(inicial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = <K extends keyof PressupostData>(k: K, val: PressupostData[K]) => setV((p) => ({ ...p, [k]: val }));

  const totals = useMemo(() => totalsDe(v.linies, v.ivaPercent), [v.linies, v.ivaPercent]);
  const totalsDetall = useMemo(() => totalsDe(v.liniesDetall, v.ivaPercent), [v.liniesDetall, v.ivaPercent]);
  const diferencia = r2(totals.total - totalsDetall.total);
  const netes = (ls: PressupostData['linies']) =>
    ls.filter((l) => l.descripcio.trim() || l.import.trim()).map((l) => ({ descripcio: l.descripcio, import: importNum(l.import) }));

  async function desa(): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      await patchJSON(`/api/pressupostos/${v.id}`, {
        numero: v.numero.trim(),
        data: v.data || undefined,
        validesa: v.validesa || undefined,
        idioma: v.idioma,
        estanciaId: v.estanciaId, // id = assignar; null = desassignar
        clientNom: v.clientNom,
        clientNif: v.clientNif,
        clientAdreca: v.clientAdreca,
        clientLocalitat: v.clientLocalitat,
        compte: v.compte,
        notes: v.notes,
        ivaPercent: Number(v.ivaPercent) || 0,
        ocultaIva: v.ocultaIva,
        telefon: v.telefon,
        entrada: v.entrada,
        sortida: v.sortida,
        linies: netes(v.linies),
        liniesDetall: netes(v.liniesDetall),
      });
      router.refresh();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No s’ha pogut desar');
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Desa primer (perquè el full reflecteixi l'idioma i la resta de canvis) i,
  // si va bé, obre la pàgina d'impressió.
  // Es pot imprimir qualsevol de les dues versions (el document imprès és igual).
  async function imprimeix(versio: VersioPressupost) {
    const ok = await desa();
    if (ok) window.open(`/imprimir/pressupost/${v.id}${versio === 'detall' ? '?versio=detall' : ''}`, '_blank', 'noopener');
  }

  async function elimina() {
    try {
      await delJSON(`/api/pressupostos/${v.id}`);
      router.push('/pressupostos');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No s’ha pogut eliminar');
      setConfirmDel(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={desa} disabled={saving}>
          <Save className="h-4 w-4" /> {saving ? 'Desant…' : 'Desar'}
        </Button>
        <a href="#whatsapp" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50">
          <MessageCircle className="h-4 w-4" /> WhatsApp
        </a>
        <Button variant="ghost" onClick={() => setConfirmDel(true)} className="text-red-600">
          <Trash2 className="h-4 w-4" /> Eliminar
        </Button>
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>

      <Card>
        <CardHeader><CardTitle>Dades del pressupost</CardTitle></CardHeader>
        <CardBody className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Número" hint="Editable: proposat el següent. Deixa’l com vulguis.">
            <Input uppercase value={v.numero} onChange={(e) => set('numero', e.target.value)} />
          </Field>
          <Field label="Data">
            <Input type="date" value={v.data} onChange={(e) => set('data', e.target.value)} />
          </Field>
          <Field label="Vàlid fins a" hint="Opcional">
            <Input type="date" value={v.validesa ?? ''} onChange={(e) => set('validesa', e.target.value)} />
          </Field>
          <Field label="Entrada" hint="Ve sola de la calculadora o de l’estada.">
            <Input type="date" value={v.entrada} onChange={(e) => set('entrada', e.target.value)} />
          </Field>
          <Field label="Sortida">
            <Input type="date" value={v.sortida} min={v.entrada || undefined} onChange={(e) => set('sortida', e.target.value)} />
          </Field>
          <Field label="Idioma del document" hint="En quin idioma es genera el pressupost imprès i el WhatsApp.">
            <Select value={v.idioma} onChange={(e) => set('idioma', e.target.value as Lang)}>
              {LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </Card>

      {calcul && (
        <CanviHabitacioCard
          calcul={calcul}
          onCanvi={(d, notaAnterior) => setV((p) => ({
            ...p,
            ivaPercent: d.ivaPercent,
            linies: d.linies.map((l) => ({ descripcio: l.descripcio, import: String(l.import) })),
            // Treu la nota automàtica anterior i manté la resta del que hagi escrit.
            notes: [notaAnterior ? p.notes.replace(notaAnterior, '').trim() : p.notes.trim(), d.notes].filter(Boolean).join('\n'),
          }))}
        />
      )}

      <Card>
        <CardHeader><CardTitle>Estada (opcional)</CardTitle></CardHeader>
        <CardBody>
          <Field label="Enllaça aquest pressupost a una estada" hint="Busca pel nom de l’hoste o pel número (també reserves i estades sense número). Sortirà al bloc «Pressupostos» de l’estada, amb les dues versions.">
            <EstadaPicker
              pressupostId={v.id}
              entrada={v.entrada}
              sortida={v.sortida}
              estanciaId={v.estanciaId}
              estanciaLabel={v.estanciaLabel}
              onSelect={(id, label) => setV((p) => ({ ...p, estanciaId: id, estanciaLabel: label }))}
              onClear={() => setV((p) => ({ ...p, estanciaId: null, estanciaLabel: null }))}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><CardTitle>Client</CardTitle></CardHeader>
        <CardBody className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Nom / Empresa" className="xl:col-span-2">
            <Input value={v.clientNom} onChange={(e) => set('clientNom', e.target.value)} />
          </Field>
          <Field label="NIF / CIF">
            <Input uppercase value={v.clientNif} onChange={(e) => set('clientNif', e.target.value)} />
          </Field>
          <Field label="Telèfon" hint="Per enviar-li per WhatsApp. Sense prefix s’entén +34.">
            <Input type="tel" inputMode="tel" value={v.telefon} onChange={(e) => set('telefon', e.target.value)} placeholder="+34 600 000 000" />
          </Field>
          <Field label="Adreça" className="xl:col-span-2">
            <Input value={v.clientAdreca} onChange={(e) => set('clientAdreca', e.target.value)} />
          </Field>
          <Field label="Localitat">
            <Input value={v.clientLocalitat} onChange={(e) => set('clientLocalitat', e.target.value)} />
          </Field>
        </CardBody>
      </Card>

      {/* Dues versions del mateix pressupost: el detall (per a tu) i el que li envies. */}
      <div className="grid gap-6 xl:grid-cols-2">
        <ConceptesEditor
          versio="detall"
          titol="Detall · per a tu"
          subtitol="Els números com són (p. ex. el suplement a part). També el pots imprimir o enviar."
          onImprimir={() => imprimeix('detall')}
          imprimintDesant={saving}
          linies={v.liniesDetall}
          onChange={(ls) => set('liniesDetall', ls)}
          ivaPercent={v.ivaPercent}
          copia={{ label: 'Posa-hi el del client', onClick: () => set('liniesDetall', v.linies.map((l) => ({ ...l }))) }}
        />
        <ConceptesEditor
          versio="client"
          titol="Al client · el que li envies"
          subtitol="La versió per enviar-li (per defecte, la que s’imprimeix i s’envia)."
          onImprimir={() => imprimeix('client')}
          imprimintDesant={saving}
          linies={v.linies}
          onChange={(ls) => set('linies', ls)}
          ivaPercent={v.ivaPercent}
          onIva={(pct) => set('ivaPercent', pct)}
          copia={{ label: 'Posa-hi el detall', onClick: () => set('linies', v.liniesDetall.map((l) => ({ ...l }))) }}
          peu={
            <>
              {diferencia !== 0 && (
                <p className="pt-1 text-xs text-amber-700">
                  Al client li surt {formatEur(Math.abs(diferencia))} {diferencia > 0 ? 'més' : 'menys'} que al detall ({formatEur(totalsDetall.total)}).
                </p>
              )}
              <label className="flex items-center gap-2 pt-2 text-xs text-slate-600">
                <input type="checkbox" checked={v.ocultaIva} onChange={(e) => set('ocultaIva', e.target.checked)} />
                Amagar base i IVA al document imprès (només el total)
              </label>
            </>
          }
        />
      </div>

      <EnviarWhatsappCard
        pressupostId={v.id}
        numero={v.numero}
        idioma={v.idioma}
        telefon={v.telefon}
        clientNom={v.clientNom}
        entrada={v.entrada || null}
        sortida={v.sortida || null}
        versions={{
          client: { linies: v.linies, total: totals.total, iva: totals.iva },
          detall: { linies: v.liniesDetall, total: totalsDetall.total, iva: totalsDetall.iva },
        }}
        signatura={signatura}
        enviatEl={v.whatsappEnviatEl}
        enviatVersio={v.whatsappVersio}
        desa={desa}
      />

      <Card>
        <CardHeader><CardTitle>Pagament i notes</CardTitle></CardHeader>
        <CardBody className="space-y-4">
          <Field label="Número de compte (IBAN)" hint="Perquè el client hi pugui pagar. Per defecte, el de l’establiment.">
            <Input uppercase value={v.compte} onChange={(e) => set('compte', e.target.value)} placeholder="ES00 0000 0000 0000 0000 0000" />
          </Field>
          <Field label="Notes / observacions">
            <Textarea value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Condicions, terminis…" />
          </Field>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={confirmDel}
        title="Eliminar pressupost"
        message={`Segur que vols eliminar el pressupost ${v.numero}? El número quedarà lliure.`}
        onConfirm={elimina}
        onCancel={() => setConfirmDel(false)}
      />
    </div>
  );
}
