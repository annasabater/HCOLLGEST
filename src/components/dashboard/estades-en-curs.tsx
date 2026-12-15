'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BedDouble, ChevronDown, ChevronUp, ExternalLink, MessageCircle, Pencil, Plus, X } from 'lucide-react';
import { ApiError, delJSON, patchJSON, postJSON } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { nomPropi } from '@/lib/nom-propi';
import { diaMadrid } from '@/lib/recordatoris';
import { diesEntreDies, sumaDiesDia } from '@/lib/prorroga';
import type { MissatgeProrroga } from '@/lib/plantilles';
import type { EstadaEnCurs, EventProrroga } from '@/lib/services/prorrogues';
import type { EstadaRecordatori, RecordatoriVista } from '@/lib/services/recordatoris';
import { ACCIO_RECORDATORI_LABELS, textDiesAbans, textHora } from '@/lib/recordatoris';
import { RecordatoriFormulari } from '@/components/recordatori/formulari';
import type { AvisosRecordatori } from '@/components/recordatori/tarja';
import { MarxaraAbans } from '@/components/estancia/marxara-abans';
import { MissatgeProrrogaComposer, sortidaRecomanada, type InfoEnviat } from './missatge-prorroga';
import { EVENT_PREGUNTAR_PRORROGA } from './prorroga-popup';

const dc = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const diaDe = (iso: string) => diaMadrid(new Date(iso));
const horaDe = (iso: string) =>
  new Intl.DateTimeFormat('ca-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** Cada pas de la línia del temps: text i color. */
const PAS: Record<string, { t: string; dot: string }> = {
  PREGUNTAT: { t: 'Preguntat si vol allargar', dot: 'bg-blue-600' },
  NO_CONTESTA: { t: 'No contesta: enviat l’avís', dot: 'bg-orange-600' },
  RECORDATORI: { t: 'Recordatori de sortida enviat', dot: 'bg-emerald-600' },
  APLACAT: { t: 'Aplaçat', dot: 'bg-amber-500' },
  HO_DIRA: { t: 'M’ha dit que encara no ho sap', dot: 'bg-blue-700' },
  SI: { t: 'M’ha dit que allarga', dot: 'bg-green-700' },
  NO: { t: 'M’ha dit que marxa', dot: 'bg-red-700' },
  NOTA: { t: 'Nota', dot: 'bg-stone-400' },
  AMPLIAT: { t: 'Ha allargat', dot: 'bg-violet-600' },
};
const pas = (tipus: string) => PAS[tipus] ?? { t: tipus, dot: 'bg-stone-400' };

const METODE: Record<string, string> = {
  EFECTIU: 'Efectiu',
  TARGETA: 'Targeta',
  TRANSFERENCIA: 'Transferència',
  BIZUM: 'Bizum',
  ALTRES: 'Altres',
};
const eur = (n: number) =>
  `${n.toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const DOT_COBRAT = 'bg-teal-600';
const DOT_PENDENT = 'bg-amber-400';

const ACCIO_MISSATGE: Record<MissatgeProrroga, string> = {
  pregunta: 'PREGUNTAT',
  noContesta: 'NO_CONTESTA',
  sortidaGrup: 'RECORDATORI',
  sortidaUna: 'RECORDATORI',
};

function Situacio({ e, avui }: { e: EstadaEnCurs; avui: string }) {
  // «Marxarà abans»: abans del dia, «marxa probablement»; passat el dia, cal confirmar-ho.
  const p = e.sortidaProbable;
  const s = p ? (p < avui
    ? { t: `Havia de marxar el ${dc(p)} · ha marxat?`, c: 'bg-orange-50 text-orange-800' }
    : { t: `Marxa probablement el ${dc(p)}`, c: 'bg-amber-50 text-amber-900' }) : {
    PER_PREGUNTAR: { t: 'Per preguntar', c: 'bg-stone-100 text-stone-600' },
    TOCA: { t: 'Toca preguntar', c: 'bg-amber-50 text-amber-900' },
    ESPERANT: { t: 'Esperant resposta', c: 'bg-blue-50 text-blue-800' },
    APLACAT: e.hoDira
      ? { t: `Ho dirà el ${dc(e.hoDira.dia)}`, c: 'bg-blue-50 text-blue-900' }
      : {
          t: `Aplaçat fins al ${e.aplacatFins ? dc(e.aplacatFins) : ''}`,
          c: 'bg-amber-50 text-amber-900',
        },
    ALLARGA: { t: 'Allarga', c: 'bg-green-50 text-green-800' },
    MARXA: { t: 'Marxa', c: 'bg-red-50 text-red-800' },
  }[e.situacio];
  return (
    <span
      className={cn(
        'ui-estat inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold',
        s.c,
      )}
    >
      <span className="ui-estat-punt h-1.5 w-1.5 rounded-full bg-current" />
      {s.t}
    </span>
  );
}

/** Línia del temps petita: entrada → sortida, avui, quan es proposa preguntar i els passos fets. */
function Pista({ e, avui }: { e: EstadaEnCurs; avui: string }) {
  const pos = (d: string) =>
    e.nits <= 0 ? 100 : Math.max(0, Math.min(100, (diesEntreDies(e.entrada, d) / e.nits) * 100));
  const decidit = e.situacio === 'ALLARGA' || e.situacio === 'MARXA';
  const prop = pos(e.dataProposada);
  return (
    <div className="relative h-6 min-w-0" aria-hidden="true">
      <div className="absolute inset-x-0 top-[11px] h-[3px] rounded bg-stone-200" />
      <div
        className="absolute left-0 top-[11px] h-[3px] rounded bg-brand-700/35"
        style={{ width: `${pos(avui)}%` }}
      />
      {!decidit && (
        <div
          className="absolute top-2 h-2.5 rounded border border-dashed border-amber-600 bg-amber-50"
          style={{ left: `${prop}%`, width: `${Math.max(2, 100 - prop)}%` }}
        />
      )}
      <div className="absolute left-0 top-[3px] h-[19px] w-1 rounded bg-slate-800" />
      <div className="absolute right-0 top-[3px] h-[19px] w-1 rounded bg-slate-800" />
      {e.ampliacions.map((d) => (
        <div
          key={d}
          title={`Ampliació des del ${dc(d)}`}
          className="absolute top-[5px] h-[15px] w-1 -translate-x-1/2 rounded bg-violet-600"
          style={{ left: `${pos(d)}%` }}
        />
      ))}
      {e.recordatoris
        .filter((r) => !r.fetAt)
        .map((r) => (
          <div
            key={r.id}
            title={`Recordatori · ${r.titol} · ${dc(r.ajornatFins ?? r.data)}`}
            className="absolute top-[6px] h-3 w-3 -translate-x-1/2 rounded-sm border-2 border-white bg-brand-600"
            style={{ left: `${pos(r.ajornatFins ?? r.data)}%` }}
          />
        ))}
      {e.pendents.map((p) => (
        <div
          key={p.id}
          title={`Cobrament pendent · ${eur(p.import)} · ${dc(p.data)}`}
          className="absolute top-[6px] h-3 w-3 -translate-x-1/2 rotate-45 border-2 border-white bg-amber-400"
          style={{ left: `${pos(p.data)}%` }}
        />
      ))}
      <div
        className="absolute -bottom-0.5 -top-0.5 w-0.5 -translate-x-1/2 bg-brand-700"
        style={{ left: `${pos(avui)}%` }}
      />
      {e.events.map((x) => (
        <div
          key={x.id}
          title={`${dc(diaDe(x.data))} · ${pas(x.tipus).t}`}
          className={cn(
            'absolute top-[5px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-white',
            pas(x.tipus).dot,
          )}
          style={{ left: `${pos(diaDe(x.data))}%` }}
        />
      ))}
    </div>
  );
}

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Un paràgraf per tram (l'estada i cada ampliació), com el full d'Ocupació: dates,
 * nits, contracte, import i els pagaments amb el dia i la factura. A sota, l'avís del
 * pròxim cobrament pendent. Es veu sense obrir la fila.
 */
function TramsIPagaments({ e, avui }: { e: EstadaEnCurs; avui: string }) {
  if (e.trams.length === 0) return null;
  const proper = e.pendents[0];
  const dies = proper ? diesEntreDies(avui, proper.data) : 0;
  return (
    <div className="grid gap-1 px-4 pb-3 sm:pl-[88px] sm:pr-5">
      {e.trams.map((t, n) => {
        const cobs = e.cobraments.filter((c) => c.tramId === t.id);
        const pends = e.pendents.filter((p) => p.tramId === t.id);
        const total = cobs.reduce((a, c) => a + c.import, 0) + pends.reduce((a, p) => a + p.import, 0);
        return (
          <p key={t.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] leading-relaxed text-slate-600">
            <span className={cn('h-2 w-2 shrink-0 self-center rounded-full', n === 0 ? 'bg-brand-700/60' : 'bg-violet-600')} />
            <b className="min-w-[4.5rem] font-bold text-slate-900">{n === 0 ? 'Estada' : 'Ampliació'}</b>
            <span className="whitespace-nowrap tabular-nums">
              Del <b className="font-semibold text-slate-900">{dm(t.entrada)}</b> al{' '}
              <b className="font-semibold text-slate-900">{dm(t.sortida)}</b> · {t.nits} nits
            </span>
            {t.numContracte && <span className="whitespace-nowrap text-xs text-slate-400">contracte {t.numContracte}</span>}
            <span className="text-slate-300">—</span>
            {total > 0 && <span className="whitespace-nowrap font-semibold text-slate-900">{eur(total)}</span>}
            <span className="min-w-0 flex-1 text-[12.5px]">
              {cobs.length === 0 && pends.length === 0 && <span className="text-slate-400">sense pagaments registrats</span>}
              {cobs.map((c, i) => (
                <span key={c.id} className="whitespace-nowrap">
                  {i > 0 && <span className="text-slate-300"> · </span>}
                  <b className="font-semibold text-slate-700">{eur(c.import)}</b> {dm(c.data)}
                  {c.factura && <span className="text-slate-400"> Fra. {c.factura}</span>}
                  {c.diposit && <span className="text-slate-400"> {c.fianca ? 'fiança' : 'dipòsit'}</span>}
                </span>
              ))}
              {pends.map((p, i) => (
                <span key={p.id} className="whitespace-nowrap">
                  {(cobs.length > 0 || i > 0) && <span className="text-slate-300"> · </span>}
                  <span className="bg-brand-700 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-white">
                    Pendent {eur(p.import)} · {dm(p.data)}
                  </span>
                </span>
              ))}
            </span>
          </p>
        );
      })}
      {proper && (
        <div className="mt-1.5 flex flex-wrap items-center gap-3 border border-l-4 border-amber-300 border-l-amber-500 bg-amber-50 px-3 py-2">
          <span className="grid h-6 w-6 place-items-center bg-amber-500 text-[13px] font-extrabold text-white">€</span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold text-amber-950">
              Ha de pagar {eur(proper.import)} el {dm(proper.data)} (
              {dies === 0 ? 'avui' : dies === 1 ? 'demà' : dies > 0 ? `d’aquí ${dies} dies` : `fa ${-dies} ${dies === -1 ? 'dia' : 'dies'}`})
            </p>
            <p className="text-xs text-amber-900">
              {proper.concepte ? `${proper.concepte} · ` : ''}
              Encara no està registrat. T’avisarà també al pop-up del tauler des de 2 dies abans.
            </p>
          </div>
          <Link
            href={`/estancies/${proper.tramId}`}
            className="border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-brand-700 hover:border-brand-600"
          >
            Registrar el pagament
          </Link>
        </div>
      )}
    </div>
  );
}

interface Item {
  key: string;
  dia: string;
  t: string;
  m?: string | null;
  dot: string;
  futur?: boolean;
  event?: EventProrroga;
  /** Es pot canviar el dia (preguntar / recordatori de sortida). */
  edita?: QuinDia;
  triat?: boolean;
  /** Cobrament previst: s'enllaça a la fitxa per registrar-lo. */
  pendent?: boolean;
  /** Recordatori lligat a l'estada (pendent): es pot editar des d'aquí. */
  recordatori?: RecordatoriVista;
}

type QuinDia = 'preguntar' | 'recordatori';

/** Selector de dia en línia: «Desa», «Com abans» (si l'havies triat) i «Cancel·la». */
function TriaDia({
  inicial,
  min,
  max,
  triat,
  busy,
  onDesa,
  onTanca,
  text = 'Desa',
}: {
  inicial: string;
  min: string;
  max: string;
  triat?: boolean;
  busy: boolean;
  onDesa: (dia: string | null) => void;
  onTanca: () => void;
  text?: string;
}) {
  const [dia, setDia] = useState(inicial < min ? min : inicial > max ? max : inicial);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <Input
        type="date"
        value={dia}
        min={min}
        max={max}
        onChange={(ev) => setDia(ev.target.value)}
        className="h-8 w-40"
        aria-label="Dia"
      />
      <Button size="sm" disabled={busy || !dia} onClick={() => onDesa(dia)}>
        {text}
      </Button>
      {triat && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDesa(null)}>
          Com abans
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onTanca}>
        Cancel·la
      </Button>
    </div>
  );
}

function Historial({
  e,
  avui,
  onTreu,
  onDia,
  onEditaRecordatori,
  busy,
}: {
  e: EstadaEnCurs;
  avui: string;
  onTreu: (x: EventProrroga) => void;
  onDia: (quin: QuinDia, dia: string | null) => Promise<boolean>;
  onEditaRecordatori?: (r: RecordatoriVista) => void;
  busy: boolean;
}) {
  const [editant, setEditant] = useState<QuinDia | null>(null);
  const desa = async (quin: QuinDia, dia: string | null) => {
    if (await onDia(quin, dia)) setEditant(null);
  };
  // Es pot triar des d'avui (o l'entrada del tram) fins a la sortida.
  const minDia = avui;
  const maxDia = e.sortida;
  const decidit = e.situacio === 'ALLARGA' || e.situacio === 'MARXA';
  const items: Item[] = [
    {
      key: 'entrada',
      dia: e.entrada,
      t: 'Entrada',
      m: `${e.trams[0]?.nits ?? e.nits} nits · ${e.numViatgers} ${e.numViatgers === 1 ? 'persona' : 'persones'}`,
      dot: 'bg-slate-800',
    },
    ...e.events.map((x) => ({
      key: x.id,
      dia: diaDe(x.data),
      t: pas(x.tipus).t,
      m: x.detall,
      dot: pas(x.tipus).dot,
      event: x,
    })),
    ...e.cobraments.map((c) => ({
      key: `cob-${c.id}`,
      dia: c.data,
      t: `${c.diposit ? (c.fianca ? 'Fiança' : 'Dipòsit') : 'Cobrat'} ${eur(c.import)}`,
      m: [METODE[c.metode] ?? c.metode, c.factura ? `Fra. ${c.factura}` : null].filter(Boolean).join(' · '),
      dot: DOT_COBRAT,
    })),
    ...e.pendents.map((p) => ({
      key: `pend-${p.id}`,
      dia: p.data,
      t: `Cobrament pendent · ${eur(p.import)}`,
      m: `${p.concepte ? `${p.concepte} · ` : ''}Previst · es veu al tauler des del dia abans`,
      dot: DOT_PENDENT,
      futur: p.data >= avui,
      pendent: true,
    })),
  ];
  // «Et proposo preguntar-li»: només si encara no li has preguntat ni t'ha dit res
  // (amb un «Ho dirà el…» o una pregunta oberta, ja no cal).
  if (!decidit && !e.hoDira && e.estat !== 'PREGUNTAT' && !e.events.some((x) => x.tipus === 'PREGUNTAT')) {
    items.push({
      key: 'proposta',
      dia: e.dataProposada,
      t:
        avui >= e.dataProposada
          ? e.preguntarTriat
            ? 'Toca preguntar-li (dia triat)'
            : 'Et proposo preguntar-li ja'
          : e.preguntarTriat
            ? `Preguntar-li el ${dc(e.dataProposada)} (dia triat)`
            : `Et proposaré preguntar-li el ${dc(e.dataProposada)}`,
      m: 'Ho pots fer abans o després, quan vulguis',
      dot: 'bg-white ring-2 ring-amber-500',
      futur: true,
      edita: 'preguntar',
      triat: e.preguntarTriat,
    });
  }
  // Recordatoris lligats a l'estada (no els de pròrroga ni els de cobrament, que ja hi
  // surten d'una altra manera): els pendents com a pas que ve; els fets, com a fet.
  for (const r of e.recordatoris) {
    const etiqueta = r.accio ? ACCIO_RECORDATORI_LABELS[r.accio] : 'Recordatori';
    if (r.fetAt) {
      items.push({
        key: `rec-${r.id}`,
        dia: diaDe(r.fetAt),
        t: `Recordatori fet: ${r.titol}`,
        m: etiqueta,
        dot: 'bg-brand-600',
      });
    } else {
      const dia = r.ajornatFins ?? r.data;
      items.push({
        key: `rec-${r.id}`,
        dia,
        t: `Recordatori: ${r.titol}`,
        m: `${etiqueta} · avisa ${textDiesAbans(r.diesAbans)}${r.hora ? ` ${textHora(r.hora)}` : ''}${dia < avui ? ' · encara per fer' : ''}`,
        dot: 'bg-white ring-2 ring-brand-600',
        futur: true,
        recordatori: r,
      });
    }
  }
  if (e.hoDira && !decidit) {
    items.push({
      key: 'ho-dira',
      dia: e.hoDira.dia < avui ? avui : e.hoDira.dia,
      t: 'El tauler et preguntarà: Allarga / Marxa',
      m: `Recordatori «${e.hoDira.recordatori.titol}»`,
      dot: 'bg-white ring-2 ring-blue-600',
      futur: true,
      recordatori: e.hoDira.recordatori,
    });
  }
  if (e.recordatoriPendent && e.situacio !== 'ALLARGA') {
    const dia = e.recordatoriDia < avui ? avui : e.recordatoriDia;
    items.push({
      key: 'recordatori',
      dia,
      t: e.recordatoriEnviat ? 'Un altre recordatori de sortida' : 'Recordatori de sortida',
      m: e.recordatoriTriat
        ? `${diesEntreDies(e.recordatoriDia, e.sortida) === 1 ? 'El dia abans' : `${diesEntreDies(e.recordatoriDia, e.sortida)} dies abans`} (dia triat)`
        : 'El dia abans de marxar',
      dot: 'bg-white ring-2 ring-stone-300',
      futur: true,
      edita: 'recordatori',
      triat: e.recordatoriTriat,
    });
  }
  items.push({ key: 'sortida', dia: e.sortida, t: 'Sortida', dot: 'bg-slate-800', futur: true });
  items.sort((a, b) => a.dia.localeCompare(b.dia) || Number(!!a.futur) - Number(!!b.futur));

  return (
    <ol className="grid">
      {items.map((i, n) => (
        <li key={i.key} className="relative grid grid-cols-[16px_minmax(0,1fr)] gap-3 pb-3.5">
          {n < items.length - 1 && (
            <span className="absolute bottom-0 left-[7px] top-[18px] w-0.5 bg-stone-200" />
          )}
          <span
            className={cn(
              'relative mt-0.5 h-4 w-4 rounded-full border-[3px] border-white shadow-[0_0_0_1px_#e7e5e4]',
              i.dot,
            )}
          />
          <div className="min-w-0">
            <p className="text-xs tabular-nums text-slate-500">
              {dc(i.dia)}
              {i.dia === avui ? ' · avui' : ''}
              {i.event ? ` · ${horaDe(i.event.data)}` : ''}
            </p>
            <p
              className={cn(
                'ui-tl-titol flex items-start gap-1 font-semibold',
                i.futur ? 'text-slate-500' : 'text-slate-900',
              )}
            >
              <span className="min-w-0 flex-1">{i.t}</span>
              {i.event && i.event.tipus !== 'AMPLIAT' && (
                <button
                  type="button"
                  onClick={() => onTreu(i.event!)}
                  disabled={busy}
                  aria-label="Treure aquest pas"
                  title="Treure aquest pas (apuntat per error)"
                  className="rounded p-0.5 text-slate-300 hover:bg-red-50 hover:text-red-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </p>
            {i.m && <p className="ui-tl-detall text-sm text-slate-600">{i.m}</p>}
            {i.recordatori && onEditaRecordatori && (
              <button
                type="button"
                onClick={() => onEditaRecordatori(i.recordatori!)}
                className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                <Pencil className="h-3 w-3" /> Editar
              </button>
            )}
            {i.pendent && (
              <Link
                href={`/estancies/${e.id}`}
                className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                Registrar el pagament a la fitxa <ExternalLink className="h-3 w-3" />
              </Link>
            )}
            {i.edita &&
              (editant === i.edita ? (
                <TriaDia
                  inicial={i.dia}
                  min={minDia}
                  max={maxDia}
                  triat={i.triat}
                  busy={busy}
                  onDesa={(d) => desa(i.edita!, d)}
                  onTanca={() => setEditant(null)}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditant(i.edita!)}
                  className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                >
                  <Pencil className="h-3 w-3" /> Canvia el dia
                </button>
              ))}
          </div>
        </li>
      ))}
      {!e.recordatoriPendent && e.situacio !== 'ALLARGA' && e.sortida > avui && (
        <li className="pl-7">
          {editant === 'recordatori' ? (
            <TriaDia
              inicial={sumaDiesDia(e.sortida, -1)}
              min={minDia}
              max={maxDia}
              busy={busy}
              text="Programa’l"
              onDesa={(d) => desa('recordatori', d)}
              onTanca={() => setEditant(null)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditant('recordatori')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
            >
              <Plus className="h-3 w-3" /> Programar un altre recordatori de sortida
            </button>
          )}
        </li>
      )}
    </ol>
  );
}

type Filtre = 'totes' | 'pendents' | 'setmana';

/**
 * Tauler: totes les estades en curs amb la seva línia del temps de la pròrroga
 * (preguntar si vol allargar, recordatori de sortida, respostes i notes). Es
 * proposa quan preguntar, però es pot fer en qualsevol moment.
 */
/** L'estada, tal com la vol el formulari de recordatoris. */
const estadaPerRecordatori = (e: EstadaEnCurs): EstadaRecordatori => ({
  id: e.id,
  habitacio: e.habitacio,
  noms: e.viatgers.map((v) => `${v.nom} ${v.cognom1}`.trim()),
  contracte: e.numContracte,
  entrada: e.trams.at(-1)?.entrada ?? e.entrada,
  sortida: e.sortida,
});

export function EstadesEnCurs({
  avui,
  estades,
  avisos,
}: {
  avui: string;
  estades: EstadaEnCurs[];
  /** Si hi és, es poden crear i editar recordatoris de l'estada des d'aquí. */
  avisos?: AvisosRecordatori;
}) {
  const router = useRouter();
  // «Què t'ha dit?»: el que ha dit, amb les seves paraules (opcional).
  const [diu, setDiu] = useState('');
  // Formulari de recordatori obert (nou, ja lligat a l'estada, o editant-ne un).
  const [formRec, setFormRec] = useState<{ r: RecordatoriVista | null; e: EstadaEnCurs } | null>(null);
  const [obert, setObert] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<Filtre>('totes');
  const [composer, setComposer] = useState<{ id: string; missatge: MissatgeProrroga } | null>(null);
  // Estada on s'han desplegat «Altres missatges…» (els que ara no toquen).
  const [mesMissatges, setMesMissatges] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  // «Aplaça fins al…»: selector de dia obert.
  const [aplacaDia, setAplacaDia] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // «+ Cobrament pendent»: formulari obert, import i data.
  const [nouPendent, setNouPendent] = useState(false);
  const [pendImport, setPendImport] = useState('');
  const [pendData, setPendData] = useState('');
  // Plegat o desplegat (es recorda en aquest navegador).
  const [plegat, setPlegat] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem('tauler-estades-plegat') === '1') setPlegat(true);
    } catch {
      /* sense localStorage: desplegat */
    }
  }, []);
  // «Preguntar» del pop-up del tauler: obre l'estada amb el missatge de preguntar.
  useEffect(() => {
    // `missatge: 'sortida'` (des d'un recordatori «Enviar el recordatori de sortida»)
    // obre el de sortida; si no, el de preguntar si vol allargar.
    const obreEstada = (id: string, missatge?: string) => {
      const e = estades.find((x) => x.id === id);
      if (!e) return;
      setPlegat(false);
      setFiltre('totes');
      setObert(id);
      setComposer({ id, missatge: missatge === 'sortida' ? sortidaRecomanada(e) : 'pregunta' });
      setNota('');
      setAplacaDia(false);
      setNouPendent(false);
      // Quan ja s'ha pintat oberta, la porta a la vista.
      window.setTimeout(() => document.getElementById(`estada-en-curs-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    };
    const obre = (ev: Event) => {
      const d = (ev as CustomEvent<{ id?: string; missatge?: string }>).detail;
      if (d?.id) obreEstada(d.id, d.missatge);
    };
    // Des de /recordatoris: /?missatge=sortida&estada=… obre el missatge en arribar.
    const params = new URLSearchParams(window.location.search);
    const estadaUrl = params.get('estada');
    if (estadaUrl && params.get('missatge') === 'sortida') {
      obreEstada(estadaUrl, 'sortida');
      window.history.replaceState(null, '', window.location.pathname);
    }
    window.addEventListener(EVENT_PREGUNTAR_PRORROGA, obre);
    return () => window.removeEventListener(EVENT_PREGUNTAR_PRORROGA, obre);
  }, [estades]);
  const canviaPlegat = (v: boolean) => {
    setPlegat(v);
    try {
      window.localStorage.setItem('tauler-estades-plegat', v ? '1' : '0');
    } catch {
      /* no es recorda, però funciona igual */
    }
  };

  const decidida = (e: EstadaEnCurs) =>
    (e.situacio === 'ALLARGA' || e.situacio === 'MARXA') && !(e.sortidaProbable && e.sortidaProbable < avui);
  const llista = estades.filter((e) =>
    filtre === 'pendents' ? !decidida(e) : filtre === 'setmana' ? e.diesFalten <= 7 : true,
  );
  const perDecidir = estades.filter((e) => !decidida(e)).length;

  async function accio(id: string, body: Record<string, unknown>): Promise<boolean> {
    setBusy(id);
    setError(null);
    try {
      await postJSON(`/api/estancies/${id}/prorroga`, body);
      setComposer(null);
      setAplacaDia(false);
      if (body.accio === 'NOTA') setNota('');
      router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut desar');
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function afegeixPendent(id: string) {
    const imp = parseFloat(pendImport.replace(',', '.'));
    if (!(imp > 0) || !pendData) return;
    setBusy(id);
    setError(null);
    try {
      await postJSON(`/api/estancies/${id}/pagaments-previstos`, { import: imp, dataPrevista: pendData, concepte: '' });
      setNouPendent(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut afegir');
    } finally {
      setBusy(null);
    }
  }
  const canviaDia = (id: string) => (quin: 'preguntar' | 'recordatori', dia: string | null) =>
    accio(id, { accio: quin === 'preguntar' ? 'DIA_PREGUNTAR' : 'DIA_RECORDATORI', dia });
  async function treu(id: string, x: EventProrroga) {
    setBusy(id);
    setError(null);
    try {
      await delJSON(`/api/estancies/${id}/prorroga?event=${encodeURIComponent(x.id)}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut treure');
    } finally {
      setBusy(null);
    }
  }
  const enviat = (id: string) => (info: InfoEnviat) =>
    accio(id, { accio: ACCIO_MISSATGE[info.missatge], detall: info.detall });

  /**
   * «Ho dirà el dia…»: crea el recordatori «M'ha de dir si allarga» lligat a
   * l'estada (o en canvia el dia si ja n'hi ha un). El servidor aplaça la pròrroga
   * fins aquell dia i ho apunta a la línia del temps.
   */
  async function hoDira(e: EstadaEnCurs, dia: string) {
    setBusy(e.id);
    setError(null);
    // «M'ha dit que…» (opcional): queda al pas de la línia del temps.
    const nota = diu.trim() ? `M’ha dit que ${diu.trim()}` : null;
    try {
      if (e.hoDira) {
        await patchJSON(`/api/recordatoris/${e.hoDira.recordatoriId}`, { accio: 'MOU', data: dia, nota });
      } else {
        await postJSON('/api/recordatoris', {
          titol: 'M’ha de dir si allarga',
          notes: nota,
          tipus: 'ALTRES',
          data: dia,
          diesAbans: [0],
          whatsapp: true,
          calendari: true,
          estanciaId: e.id,
          accio: 'PRORROGA',
        });
      }
      setAplacaDia(false);
      setDiu('');
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut desar');
    } finally {
      setBusy(null);
    }
  }
  /** «Què t'ha dit?» → Allarga / Marxa (amb el «M'ha dit que…», si n'hi ha). L'última val. */
  async function respon(e: EstadaEnCurs, resposta: 'SI' | 'NO') {
    const detall = diu.trim() ? `M’ha dit que ${diu.trim()}` : null;
    if (await accio(e.id, { accio: resposta, detall })) setDiu('');
  }
  /** Treu el «Ho dirà el dia…» (esborra el recordatori: l'estada torna a sortir com abans). */
  async function treuHoDira(e: EstadaEnCurs) {
    if (!e.hoDira) return;
    setBusy(e.id);
    setError(null);
    try {
      await delJSON(`/api/recordatoris/${e.hoDira.recordatoriId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No s’ha pogut treure');
    } finally {
      setBusy(null);
    }
  }

  if (estades.length === 0) return null;

  return (
    <section
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
      aria-labelledby="t-estades-curs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
        <div>
          <h2
            id="t-estades-curs"
            className="flex items-center gap-2 font-serif text-xl font-semibold text-slate-900"
          >
            <BedDouble className="ui-block-icon h-5 w-5 text-brand-700" /> Estades en curs
          </h2>
          <p className="text-sm text-slate-500">
            <b className="font-semibold text-slate-800">{estades.length} {estades.length === 1 ? 'estada' : 'estades'}</b>
            {perDecidir > 0 ? ` · ${perDecidir} per decidir si allarguen` : ''}
            {plegat ? '.' : '. Clica’n una per veure què ha passat i què pots fer.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!plegat && (
            <div
              role="group"
              aria-label="Quines estades"
              className="ui-pestanyes flex gap-1 rounded-full bg-stone-100 p-1"
            >
              {(
                [
                  ['totes', 'Totes'],
                  ['pendents', 'Per decidir'],
                  ['setmana', 'Surten aquesta setmana'],
                ] as const
              ).map(([f, l]) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filtre === f}
                  onClick={() => setFiltre(f)}
                  className={cn(
                    'ui-pestanya h-8 rounded-full px-3 text-xs font-bold',
                    filtre === f ? 'bg-white text-slate-900 shadow-sm' : 'text-stone-600',
                  )}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => canviaPlegat(!plegat)}
            aria-expanded={!plegat}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-bold text-stone-600 hover:bg-stone-100"
          >
            {plegat ? (
              <>
                <ChevronDown className="h-4 w-4" /> Mostra
              </>
            ) : (
              <>
                <ChevronUp className="h-4 w-4" /> Amaga
              </>
            )}
          </button>
        </div>
      </div>
      {!plegat && (
        <>
          {error && <p className="px-5 pb-2 text-sm text-red-600">{error}</p>}

          {llista.length === 0 && (
            <p className="border-t border-stone-100 px-5 py-5 text-sm text-slate-500">
              Cap estada amb aquest filtre.
            </p>
          )}
          {llista.map((e) => {
            const titular = e.viatgers[0]
              ? nomPropi(`${e.viatgers[0].nom} ${e.viatgers[0].cognom1}`)
              : e.numContracte
                ? `Contracte ${e.numContracte}`
                : 'Sense titular';
            const esObert = obert === e.id;
            const falta = e.recordatoriPendent && avui >= e.recordatoriDia && e.situacio !== 'ALLARGA';
            const ambAmpliacio = e.situacio === 'ALLARGA' && e.estat !== 'SI';
            return (
              <div key={e.id} id={`estada-en-curs-${e.id}`} className="scroll-mt-4 border-t border-stone-100">
                <button
                  type="button"
                  aria-expanded={esObert}
                  onClick={() => {
                    setObert(esObert ? null : e.id);
                    setComposer(null);
                    setMesMissatges(null);
                    setNota('');
                    setAplacaDia(false);
                    setNouPendent(false);
                  }}
                  className="grid w-full grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left hover:bg-stone-50 sm:grid-cols-[52px_minmax(0,1fr)_auto] sm:gap-x-4 sm:px-5"
                >
                  <span
                    // Colors com a Estades: verd hi és · turquesa amb dipòsit · taronja amb fiança.
                    title={e.guarda === 'FIANCA' ? 'Hi és amb fiança' : e.guarda === 'DIPOSIT' ? 'Hi és amb dipòsit' : 'Hi és'}
                    className={cn(
                      'row-span-2 flex h-11 w-11 flex-col items-center justify-center rounded-xl leading-none sm:row-span-1 sm:h-[52px] sm:w-[52px]',
                      e.guarda === 'FIANCA' ? 'bg-amber-100 text-amber-800' : e.guarda === 'DIPOSIT' ? 'bg-teal-100 text-teal-800' : 'bg-emerald-100 text-emerald-800',
                    )}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider">Hab.</span>
                    <span className="text-lg font-extrabold sm:text-xl">{e.habitacio ?? '–'}</span>
                  </span>
                  <span className="grid min-w-0 gap-1.5">
                    <span className="flex flex-wrap items-baseline gap-x-2.5">
                      <strong className="ui-estada-nom text-slate-900">{titular}</strong>
                      {e.guarda && (
                        <span
                          className={cn(
                            'self-center rounded-full border bg-white px-2 py-0.5 text-[11px] font-medium',
                            e.guarda === 'FIANCA' ? 'border-amber-300 text-amber-800' : 'border-teal-300 text-teal-800',
                          )}
                        >
                          {e.guarda === 'FIANCA' ? 'Fiança' : 'Dipòsit'}
                        </span>
                      )}
                      <span className="text-xs tabular-nums text-slate-500">
                        {dc(e.entrada)} → {e.sortidaProbable ? <s>{dc(e.sortida)}</s> : dc(e.sortida)} · {e.nits} nits
                        {e.sortidaProbable && (
                          <span className="ml-1 font-bold text-amber-800">· marxa probablement el {dc(e.sortidaProbable)}</span>
                        )}
                        {e.ampliacions.length > 0 && (
                          <span className="ui-etiqueta ml-1.5 rounded-full bg-violet-50 px-2 py-0.5 font-bold text-violet-800">
                            {e.ampliacions.length === 1
                              ? 'ja ha allargat 1 cop'
                              : `ja ha allargat ${e.ampliacions.length} cops`}
                          </span>
                        )}
                        {e.canviHabitacio && (
                          <span className="ui-etiqueta ml-1.5 rounded-full bg-sky-50 px-2 py-0.5 font-bold text-sky-800">
                            el {dc(e.canviHabitacio.dia)} passa a la {e.canviHabitacio.a ?? '?'}
                          </span>
                        )}
                      </span>
                    </span>
                    <Pista e={e} avui={avui} />
                  </span>
                  <span className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:grid sm:justify-items-end sm:gap-1">
                    <Situacio e={e} avui={avui} />
                    <span className="text-xs tabular-nums text-slate-500">
                      surt{' '}
                      {e.diesFalten === 0
                        ? 'avui'
                        : e.diesFalten === 1
                          ? 'demà'
                          : `d’aquí ${e.diesFalten} dies`}
                    </span>
                    {falta && (
                      <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-800">
                        Falta el recordatori
                      </span>
                    )}
                  </span>
                </button>
                <TramsIPagaments e={e} avui={avui} />

                {esObert && (
                  <div className="grid gap-4 px-4 pb-5 pt-1 sm:px-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:pl-[88px]">
                    <div>
                      <p className="pb-2.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500">
                        Què ha passat
                      </p>
                      <Historial
                        e={e}
                        avui={avui}
                        busy={busy === e.id}
                        onTreu={(x) => treu(e.id, x)}
                        onDia={canviaDia(e.id)}
                        onEditaRecordatori={avisos ? (r) => setFormRec({ r, e }) : undefined}
                      />
                    </div>
                    <div className="grid content-start gap-2.5 rounded-xl bg-stone-50 p-3.5">
                      <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500">
                        Què vols fer?
                      </p>
                      {composer?.id === e.id ? (
                        <MissatgeProrrogaComposer
                          key={`${e.id}-${composer.missatge}`}
                          estada={e}
                          inicial={composer.missatge}
                          onEnviat={enviat(e.id)}
                          onTanca={() => setComposer(null)}
                        />
                      ) : (
                        <>
                          {(() => {
                            // Missatges de WhatsApp a l'hoste: només els que TOQUEN ara (decisió de
                            // l'Anna, nov. 2026: «que no em surti tot»). Si ja t'ha dit «ho dirà el…»,
                            // el recordatori s'encarrega de tornar-t'ho a preguntar. La resta, a
                            // «Altres missatges…» (per si de cas).
                            const totsElsMissatges = mesMissatges === e.id;
                            const pregunta = !decidida(e) && (e.situacio === 'PER_PREGUNTAR' || e.situacio === 'TOCA');
                            const noContesta = e.situacio === 'ESPERANT';
                            const sortida = falta;
                            const veuPregunta = pregunta || (totsElsMissatges && !decidida(e));
                            const veuNoContesta = noContesta || (totsElsMissatges && (e.situacio === 'ESPERANT' || e.situacio === 'APLACAT'));
                            const veuSortida = sortida || totsElsMissatges;
                            const hiHaAmagats =
                              !totsElsMissatges &&
                              ((!pregunta && !decidida(e)) || (!noContesta && e.situacio === 'APLACAT') || !sortida);
                            if (!veuPregunta && !veuNoContesta && !veuSortida && !hiHaAmagats) return null;
                            return (
                              <div className="flex flex-wrap items-center gap-2">
                                {veuPregunta && (
                                  <Button
                                    size="sm"
                                    variant={e.situacio === 'TOCA' ? undefined : 'outline'}
                                    className={cn(e.situacio === 'TOCA' && 'bg-emerald-700 hover:bg-emerald-800')}
                                    onClick={() => setComposer({ id: e.id, missatge: 'pregunta' })}
                                  >
                                    <MessageCircle className="h-4 w-4" /> Preguntar si vol allargar
                                  </Button>
                                )}
                                {veuSortida && (
                                  <Button
                                    size="sm"
                                    variant={sortida ? undefined : 'outline'}
                                    onClick={() => setComposer({ id: e.id, missatge: sortidaRecomanada(e) })}
                                  >
                                    <MessageCircle className="h-4 w-4" /> Recordatori de sortida
                                  </Button>
                                )}
                                {veuNoContesta && (
                                  <Button
                                    size="sm"
                                    variant={noContesta ? 'outline' : 'ghost'}
                                    onClick={() => setComposer({ id: e.id, missatge: 'noContesta' })}
                                  >
                                    No contesta…
                                  </Button>
                                )}
                                {hiHaAmagats && (
                                  <button
                                    type="button"
                                    onClick={() => setMesMissatges(e.id)}
                                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 hover:underline"
                                  >
                                    Altres missatges…
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                          {!e.sortidaProbable && e.trams.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              <MarxaraAbans
                                estanciaId={e.id}
                                dataEntrada={e.trams[e.trams.length - 1]!.entrada}
                                dataSortida={e.sortida}
                                sortidaProbable={null}
                              />
                            </div>
                          )}
                          {e.sortidaProbable && e.trams.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              <MarxaraAbans
                                estanciaId={e.id}
                                dataEntrada={e.trams[e.trams.length - 1]!.entrada}
                                dataSortida={e.sortida}
                                sortidaProbable={e.sortidaProbable}
                              />
                            </div>
                          )}
                          {/* «Què t'ha dit?»: una sola pregunta; l'última resposta és la que val
                              (les d'abans queden a la història). */}
                          {!ambAmpliacio && !e.sortidaProbable && (
                            <div className="grid gap-2 rounded-lg border border-stone-200 bg-white p-3">
                              <p className="text-xs font-bold text-slate-800">Què t’ha dit?</p>
                              <div className="flex flex-wrap gap-2" role="group" aria-label="Què t’ha dit">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  aria-pressed={e.situacio === 'ALLARGA'}
                                  disabled={busy === e.id}
                                  className={cn(e.situacio === 'ALLARGA' && 'border-green-700 bg-green-700 text-white hover:bg-green-800')}
                                  onClick={() => respon(e, 'SI')}
                                >
                                  Allarga
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  aria-pressed={e.situacio === 'MARXA'}
                                  disabled={busy === e.id}
                                  className={cn(e.situacio === 'MARXA' && 'border-red-700 bg-red-700 text-white hover:bg-red-800')}
                                  onClick={() => respon(e, 'NO')}
                                >
                                  Marxa el {dc(e.sortida)}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  aria-pressed={!!e.hoDira || e.situacio === 'APLACAT'}
                                  disabled={busy === e.id}
                                  className={cn((e.hoDira || e.situacio === 'APLACAT') && 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800')}
                                  onClick={() => setAplacaDia(true)}
                                >
                                  Encara no ho sap…
                                </Button>
                              </div>
                              <Input
                                value={diu}
                                onChange={(ev) => setDiu(ev.target.value)}
                                placeholder="M’ha dit que… (opcional, amb les seves paraules)"
                                aria-label="Què t’ha dit, amb les seves paraules"
                                maxLength={250}
                                className="h-9"
                              />
                              {e.hoDira ? (
                                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                                  <span>
                                    Ho dirà el <b>{dc(e.hoDira.dia)}</b>: aquell dia el tauler t’ho torna a preguntar.
                                  </span>
                                  <button type="button" disabled={busy === e.id} onClick={() => setAplacaDia(true)} className="font-semibold text-brand-700 hover:underline">
                                    Canvia el dia
                                  </button>
                                  <button type="button" disabled={busy === e.id} onClick={() => treuHoDira(e)} className="font-semibold text-slate-500 hover:underline">
                                    Treu-lo
                                  </button>
                                </p>
                              ) : e.situacio === 'APLACAT' ? (
                                <p className="flex flex-wrap items-center gap-x-3 text-xs text-slate-600">
                                  <span>Aplaçat fins al {e.aplacatFins ? dc(e.aplacatFins) : ''}.</span>
                                  <button type="button" disabled={busy === e.id} onClick={() => accio(e.id, { accio: 'MOSTRA' })} className="font-semibold text-slate-500 hover:underline">
                                    Treu l’aplaçament
                                  </button>
                                </p>
                              ) : null}
                              {aplacaDia && (
                                <div>
                                  <p className="text-xs font-semibold text-slate-700">Quin dia t’ho dirà?</p>
                                  <TriaDia
                                    inicial={e.hoDira?.dia ?? sumaDiesDia(avui, 3)}
                                    min={sumaDiesDia(avui, 1)}
                                    max={e.sortida}
                                    busy={busy === e.id}
                                    text="Recorda-m’ho"
                                    onDesa={(d) => d && hoDira(e, d)}
                                    onTanca={() => setAplacaDia(false)}
                                  />
                                  <p className="mt-1 text-xs text-slate-500">
                                    Es crea el recordatori «M’ha de dir si allarga» (el veus a Recordatoris i a la fitxa) i aquell dia el tauler et pregunta Allarga / Marxa.
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                          {e.situacio === 'ALLARGA' && (
                            <p className="text-xs text-slate-600">
                              {ambAmpliacio
                                ? 'Ja té l’ampliació creada: l’estada següent ja és a gestio.'
                                : 'Següent pas: «Ampliar l’estada» a la fitxa (crea l’estada següent).'}
                            </p>
                          )}
                          {nouPendent ? (
                            <form
                              className="flex flex-wrap items-center gap-2"
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                afegeixPendent(e.id);
                              }}
                            >
                              <Input
                                inputMode="decimal"
                                value={pendImport}
                                onChange={(ev) => setPendImport(ev.target.value)}
                                placeholder="Import €"
                                aria-label="Import del cobrament pendent"
                                className="h-9 w-28 text-right"
                              />
                              <Input
                                type="date"
                                value={pendData}
                                onChange={(ev) => setPendData(ev.target.value)}
                                aria-label="Data prevista"
                                className="h-9 w-40"
                              />
                              <Button size="sm" type="submit" disabled={busy === e.id || !pendImport || !pendData}>
                                Afegir
                              </Button>
                              <Button size="sm" variant="ghost" type="button" onClick={() => setNouPendent(false)}>
                                Cancel·la
                              </Button>
                            </form>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setNouPendent(true);
                                  setPendImport('');
                                  setPendData(e.sortida);
                                }}
                              >
                                <Plus className="h-4 w-4" /> Cobrament pendent
                              </Button>
                              {avisos && (
                                <Button size="sm" variant="outline" onClick={() => setFormRec({ r: null, e })}>
                                  <Plus className="h-4 w-4" /> Recordatori
                                </Button>
                              )}
                            </div>
                          )}
                          <form
                            className="flex gap-2"
                            onSubmit={(ev) => {
                              ev.preventDefault();
                              if (nota.trim()) accio(e.id, { accio: 'NOTA', detall: nota.trim() });
                            }}
                          >
                            <Input
                              value={nota}
                              onChange={(ev) => setNota(ev.target.value)}
                              placeholder="Afegir una nota (p. ex. «m’ho diu dilluns»)"
                              aria-label="Nota"
                              maxLength={300}
                              className="h-9 min-w-0 flex-1"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              type="submit"
                              disabled={busy === e.id || !nota.trim()}
                            >
                              Afegir
                            </Button>
                          </form>
                        </>
                      )}
                      <Link
                        href={`/estancies/${e.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                      >
                        Obrir la fitxa de l’estada <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <div
            className="flex flex-wrap gap-x-4 gap-y-1 border-t border-stone-100 px-5 py-3 text-xs text-slate-500"
            aria-label="Llegenda"
          >
            {(['PREGUNTAT', 'RECORDATORI', 'APLACAT', 'SI', 'NO', 'NOTA', 'AMPLIAT'] as const).map(
              (k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className={cn('h-2.5 w-2.5 rounded-full', PAS[k]!.dot)} />
                  {
                    {
                      PREGUNTAT: 'Preguntat',
                      RECORDATORI: 'Recordatori enviat',
                      APLACAT: 'Aplaçat',
                      SI: 'Allarga',
                      NO: 'Marxa',
                      NOTA: 'Nota',
                      AMPLIAT: 'Ampliació feta',
                    }[k]
                  }
                </span>
              ),
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Hab.: hi és
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-teal-500" /> amb dipòsit
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> amb fiança
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={cn('h-2.5 w-2.5 rounded-full', DOT_COBRAT)} /> Cobrat
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rotate-45 bg-amber-400" /> Cobrament pendent
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" /> Recordatori
            </span>
            {formRec && avisos && (
              <RecordatoriFormulari
                inicial={formRec.r}
                estadaInicial={formRec.r ? null : estadaPerRecordatori(formRec.e)}
                mobilActiu={avisos.mobilActiu}
                calendariConnectat={avisos.calendariConnectat}
                onTanca={() => setFormRec(null)}
                onDesat={() => {
                  setFormRec(null);
                  router.refresh();
                }}
              />
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded border border-dashed border-amber-600 bg-amber-50" />{' '}
              Quan et proposo preguntar
            </span>
          </div>
        </>
      )}
    </section>
  );
}
