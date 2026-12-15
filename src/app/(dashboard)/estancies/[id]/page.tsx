import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Send, Receipt, FileSignature, Pencil, Clock, FileText, BookText, Check } from 'lucide-react';
import { BackLink } from '@/components/ui/back-link';
import { prisma } from '@/lib/db';
import { habitacioLlibre } from '@/lib/habitacio-llibre';
import { formataRebuigMossos } from '@/lib/mossos/errors';
import { getSessionUser } from '@/lib/auth/session';
import { hasRole, ROLES_WRITE } from '@/lib/auth/rbac';
import { esNomesLectura } from '@/lib/auth/restriccions';
import { llibrePerImprimir } from '@/lib/llibre-impres';
import { LlibreRegistreButton } from '@/components/estancia/llibre-registre-button';
import { RecordatorisEstada } from '@/components/recordatori/recordatoris-estada';
import { estatAvisos, recordatorisDeEstada } from '@/lib/services/recordatoris';
import { diaMadrid } from '@/lib/recordatoris';
import { MascotesPanel } from '@/components/huesped/mascotes-panel';
import { BugaderiaPanel } from '@/components/estancia/bugaderia-panel';
import { PressupostosEstadaList } from '@/components/pressupost/pressupostos-estada-list';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { CollapsibleCard } from '@/components/ui/collapsible-card';
import { MoreMenu } from '@/components/ui/more-menu';
import { nomPropi } from '@/lib/nom-propi';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EstanciaActions } from '@/components/estancia/estancia-actions';
import { ViatgerFirma } from '@/components/estancia/viatger-firma';
import { AmpliarEstada } from '@/components/estancia/ampliar-estada';
import { CanviHabitacio, HistorialHabitacio } from '@/components/estancia/canvi-habitacio';
import { tramsHabitacio } from '@/lib/habitacio-trams';
import { MarxaraAbans } from '@/components/estancia/marxara-abans';
import { FinalitzarAnticipada } from '@/components/estancia/finalitzar-anticipada';
import { EliminarEstada } from '@/components/estancia/eliminar-estada';
import { CancelarEstada } from '@/components/estancia/cancelar-estada';
import { TreureEsborrany } from '@/components/estancia/treure-esborrany';
import { ConvertirAEnCurs } from '@/components/estancia/convertir-a-en-curs';
import { EmailsPanel } from '@/components/estancia/emails-panel';
import { EnquestaNetejaBoto } from '@/components/neteja/enquesta-neteja-boto';
import { FacturaPanel } from '@/components/factura/factura-panel';
import { PagamentsPanel } from '@/components/factura/pagaments-panel';
import { ocupaMesDunMes } from '@/lib/repartiment';
import { PagamentsPrevistos } from '@/components/estancia/pagaments-previstos';
import { formatDate, formatEur, cn } from '@/lib/utils';
import { toISODate, ageAt } from '@/lib/dates';
import {
  TIPUS_PAGAMENT_LABELS,
  TIPUS_DOCUMENT_LABELS,
  PARENTESC_LABELS,
} from '@/lib/validation/enums';

export const dynamic = 'force-dynamic';

function Dl({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : ''}>
      <dt className="text-xs uppercase text-slate-400">{label}</dt>
      <dd className="break-words text-sm text-slate-800">{value || '—'}</dd>
    </div>
  );
}

export default async function EstanciaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const estancia = await prisma.estancia.findFirst({
    where: { id, deletedAt: null },
    include: {
      viatgers: {
        include: {
          huesped: { include: { animals: { where: { deletedAt: null }, orderBy: { nom: 'asc' } } } },
          signatura: true,
          habitacioSeparada: { select: { nom: true } },
        },
        orderBy: { esTitular: 'desc' },
      },
      enviaments: { orderBy: { createdAt: 'desc' } },
      habitacio: true,
      canvisHabitacio: { orderBy: { data: 'asc' }, select: { id: true, data: true, habitacioAnteriorId: true } },
      factures: { where: { deletedAt: null }, orderBy: { data: 'desc' } },
      cobraments: { include: { factura: { select: { numero: true } }, periodes: true }, orderBy: { data: 'asc' } },
      diposits: { include: { factura: { select: { numero: true, esDiposit: true } }, periodes: true }, orderBy: { createdAt: 'desc' } },
      pagamentsPrevistos: { orderBy: { dataPrevista: 'asc' } },
      pressupostos: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, numero: true, data: true, total: true, totalDetall: true, whatsappEnviatEl: true, whatsappVersio: true },
      },
      origen: { select: { id: true, numContracte: true, anyContracte: true } },
      ampliacions: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true, numContracte: true, dataEntrada: true, dataSortida: true },
      },
    },
  });
  if (!estancia) notFound();

  const habitacions = await prisma.habitacio.findMany({
    where: { deletedAt: null },
    orderBy: { nom: 'asc' },
    select: { id: true, nom: true },
  });

  // Cadena de contractes d'aquesta estada (principal + ampliacions), per navegar
  // entre ells. L'arrel és l'origen (si és ampliació) o la mateixa estada.
  const rootId = estancia.origen?.id ?? estancia.id;
  const cadena = await prisma.estancia.findMany({
    where: { deletedAt: null, OR: [{ id: rootId }, { estanciaOrigenId: rootId }] },
    select: {
      id: true,
      numContracte: true,
      anyContracte: true,
      dataEntrada: true,
      dataSortida: true,
      estat: true,
      importOrientatiu: true,
      llibreImpresEl: true,
      esBorrany: true,
      // Cobraments previstos NO pagats d'aquest tram (per marcar-lo en lila).
      pagamentsPrevistos: { where: { pagat: false }, select: { id: true }, take: 1 },
    },
    orderBy: [{ dataEntrada: 'asc' }],
  });

  // Factures de TOTA l'estada (base + ampliacions), com una sola sèrie contínua.
  // Cada estada té les seves factures arxivades, però es mostren totes juntes.
  const teAmpliacions = cadena.length > 1;
  const grupFacturesRaw = await prisma.factura.findMany({
    where: { deletedAt: null, estancia: { OR: [{ id: rootId }, { estanciaOrigenId: rootId }] } },
    select: {
      id: true, numero: true, data: true, total: true, estat: true, tipusDocument: true, estanciaId: true,
      esDiposit: true,
      dipositDevolucioId: true,
      linies: { select: { import: true } },
      diposits: { select: { id: true, import: true, estat: true } },
      facturaFiscal: { select: { numero: true } },
      estancia: { select: { numContracte: true } },
    },
  });
  const sufixFactura = (n: string) => { const m = n.match(/\.(\d+)$/); return m ? Number(m[1]) : 0; };
  const grupFactures = grupFacturesRaw.sort((a, b) => sufixFactura(a.numero) - sufixFactura(b.numero));

  const user = await getSessionUser();
  const isAdmin = user?.role === 'ADMIN';
  const canWrite = user ? hasRole(user.role, ROLES_WRITE) : false;
  // Recordatoris d'aquesta estada (els comptes de només lectura no en gestionen).
  const gestionaRecordatoris = canWrite && !esNomesLectura(user);
  const recordatorisEstada = gestionaRecordatoris
    ? await Promise.all([recordatorisDeEstada(estancia.id), estatAvisos()]).then(([items, avisos]) => ({ items, avisos }))
    : null;
  // Llibre registre «per imprimir» (botó taronja). Els comptes de només lectura
  // veuen el botó de sempre.
  const llibrePendent = llibrePerImprimir(estancia);
  const gestionaLlibre =
    canWrite && !esNomesLectura(user) && estancia.estat !== 'CANCELLADA';
  const titular = estancia.viatgers[0]?.huesped;
  // Declaració IEET si hi ha algun menor de 17 anys (exempció impost turístic).
  const teMenor = estancia.viatgers.some(
    (v) => v.huesped?.dataNaixement && ageAt(v.huesped.dataNaixement, estancia.dataEntrada ?? new Date()) < 17,
  );

  // Contractes separats: viatgers que als papers consten en una altra habitació.
  // Un per habitació separada (el número és el de l'estada si no en tenen un de propi).
  const contractesSeparats = [...new Map(
    estancia.viatgers
      .filter((v) => v.habitacioSeparada)
      .map((v) => [v.habitacioSeparada!.nom, { hab: v.habitacioSeparada!.nom, num: v.numContracteSeparat ?? estancia.numContracte }]),
  ).values()];
  // Full "principal" (habitació física) NOMÉS si hi ha viatgers que hi consten.
  // Si tots estan reubicats al llibre (p. ex. un sol hoste), no hi ha full
  // principal i així no es dupliquen els botons.
  const teePrincipals = estancia.viatgers.some((v) => !v.habitacioSeparada);
  const fullsDocs = [
    ...(teePrincipals ? [{ hab: 'principal', num: estancia.numContracte }] : []),
    ...contractesSeparats,
  ];
  // Habitació que consta al llibre/factura (pot diferir de la física real).
  const habitacioLlibreEst = habitacioLlibre(estancia);

  // Estat REAL de l'estada (per dates) — més clar que el tipus de registre Mossos.
  const avuiIso = toISODate(new Date());
  const status: { label: string; tone: 'success' | 'info' | 'warning' | 'neutral' } =
    estancia.esBorrany
      ? { label: 'Esborrany', tone: 'warning' }
      : estancia.estat === 'CANCELLADA'
        ? { label: 'Cancel·lada', tone: 'neutral' }
        : estancia.sortidaAnticipada
          ? { label: 'Sortida anticipada', tone: 'warning' }
          : estancia.dataEntrada && avuiIso < toISODate(estancia.dataEntrada)
            ? { label: 'Reserva', tone: 'info' }
            : // Allotjat ara: ja ha entrat i encara no ha marxat (sortida futura o
              // SENSE sortida —estada oberta—).
              estancia.dataEntrada && (!estancia.dataSortida || avuiIso < toISODate(estancia.dataSortida))
              ? { label: 'Allotjat ara', tone: 'success' }
              : { label: 'Estada acabada', tone: 'neutral' };

  return (
    <div>
      <BackLink fallback="/estancies">Estades</BackLink>
      <PageHeader
        title={titular ? [titular.nom, titular.cognom1].map((x) => nomPropi(x ?? '')).filter(Boolean).join(' ') : 'Estada'}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              Contracte {estancia.numContracte}/{estancia.anyContracte}
              {contractesSeparats.map((c) => (
                <span key={c.hab} className="text-slate-500">
                  {' '}
                  {c.num === estancia.numContracte
                    ? `(Hab. ${c.hab} al llibre)`
                    : `+ ${c.num}/${estancia.anyContracte} (Hab. ${c.hab})`}
                </span>
              ))}
            </span>
            <Badge
              tone={status.tone}
              title={
                estancia.esBorrany
                  ? 'Registre incomplet: completa les dades per poder pujar-lo a Mossos.'
                  : undefined
              }
            >
              {status.label}
            </Badge>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {contractesSeparats.length === 0 ? (
              <>
                <a href={`/api/estancies/${estancia.id}/fitxa-pdf`} target="_blank" rel="noreferrer">
                  <Button variant="outline">
                    <FileSignature className="h-4 w-4" /> Registre persones allotjades
                  </Button>
                </a>
                <a href={`/api/estancies/${estancia.id}/reglament-pdf`} target="_blank" rel="noreferrer">
                  <Button variant="outline">
                    <FileSignature className="h-4 w-4" /> Reglament intern (LOPD)
                  </Button>
                </a>
                <LlibreRegistreButton
                  estanciaId={estancia.id}
                  href={`/imprimir/registre/${estancia.id}`}
                  impresEl={estancia.llibreImpresEl?.toISOString() ?? null}
                  perImprimir={llibrePendent}
                  gestiona={gestionaLlibre}
                />
              </>
            ) : (
              // Un joc de botons per full: el principal (si hi ha) i cada habitació separada.
              fullsDocs.map((c) => (
                <span key={c.hab} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1">
                  <span className="px-1 text-xs font-semibold text-slate-500">{c.num}</span>
                  <a
                    href={`/api/estancies/${estancia.id}/fitxa-pdf?hab=${encodeURIComponent(c.hab)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button variant="outline">
                      <FileSignature className="h-4 w-4" /> Registre persones allotjades
                    </Button>
                  </a>
                  <a
                    href={`/api/estancies/${estancia.id}/reglament-pdf?hab=${encodeURIComponent(c.hab)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button variant="outline">
                      <FileSignature className="h-4 w-4" /> Reglament (LOPD)
                    </Button>
                  </a>
                  <LlibreRegistreButton
                    estanciaId={estancia.id}
                    href={`/imprimir/registre/${estancia.id}?hab=${encodeURIComponent(c.hab)}`}
                    impresEl={estancia.llibreImpresEl?.toISOString() ?? null}
                    perImprimir={llibrePendent}
                    gestiona={gestionaLlibre}
                  />
                </span>
              ))
            )}
            {teMenor && (
              <a href={`/imprimir/ieet-declaracio/${estancia.id}`} target="_blank" rel="noreferrer">
                <Button variant="outline">
                  <FileSignature className="h-4 w-4" /> Declaració IEET (menor)
                </Button>
              </a>
            )}
            {/* Documents a l'esquerra, accions de l'estada a la dreta (proposta B). */}
            <span aria-hidden="true" className="mx-1 hidden h-7 w-px bg-slate-300 sm:block" />
            {canWrite && estancia.estat === 'RESERVA' && (
              <ConvertirAEnCurs estanciaId={estancia.id} numContracteActual={estancia.numContracte} />
            )}
            {canWrite &&
              estancia.estat !== 'CANCELLADA' &&
              estancia.estat !== 'FINALITZADA' &&
              estancia.dataEntrada &&
              estancia.dataSortida && (
                <CanviHabitacio
                  estanciaId={estancia.id}
                  dataEntrada={toISODate(estancia.dataEntrada)}
                  dataSortida={toISODate(estancia.dataSortida)}
                  habitacions={habitacions}
                  actualHabitacioId={estancia.habitacioId}
                />
              )}
            {canWrite &&
              estancia.estat !== 'CANCELLADA' &&
              estancia.estat !== 'FINALITZADA' &&
              !estancia.sortidaAnticipada &&
              estancia.dataEntrada &&
              estancia.dataSortida && (
                <MarxaraAbans
                  estanciaId={estancia.id}
                  dataEntrada={toISODate(estancia.dataEntrada)}
                  dataSortida={toISODate(estancia.dataSortida)}
                  sortidaProbable={estancia.sortidaProbable ? toISODate(estancia.sortidaProbable) : null}
                />
              )}
            <AmpliarEstada
              estanciaId={estancia.id}
              defaultEntrada={estancia.dataSortida ? toISODate(estancia.dataSortida) : ''}
              habitacions={habitacions}
              actualHabitacioId={estancia.habitacioId}
            />
            {canWrite && (
              <MoreMenu>
                <Link href={`/estancies/${estancia.id}/edita`}>
                  <Button variant="ghost" size="sm">
                    <Pencil className="h-4 w-4" /> Editar
                  </Button>
                </Link>
                {/* El botó «Sortida anticipada» està amagat (es fa amb «Marxarà abans» → «Ha marxat»);
                    el component i l'API es mantenen. «Reactivar» sí que ha de sortir si ja n'hi ha. */}
                {estancia.sortidaAnticipada && estancia.estat !== 'CANCELLADA' && (
                  <FinalitzarAnticipada
                    estanciaId={estancia.id}
                    dataEntrada={estancia.dataEntrada ? toISODate(estancia.dataEntrada) : null}
                    dataSortidaActual={estancia.dataSortida ? toISODate(estancia.dataSortida) : null}
                    habitacioNom={estancia.habitacio?.nom ?? null}
                    jaAnticipada={estancia.sortidaAnticipada}
                  />
                )}
                {estancia.esBorrany && <TreureEsborrany estanciaId={estancia.id} />}
                {/* Encara no ha començat: es pot cancel·lar sense esborrar factures. */}
                {(estancia.estat === 'RESERVA' || estancia.estat === 'EN_CURS') &&
                  estancia.dataEntrada &&
                  toISODate(estancia.dataEntrada) > toISODate(new Date()) && (
                    <CancelarEstada
                      id={estancia.id}
                      esAmpliacio={!!estancia.estanciaOrigenId}
                      pagatNet={estancia.cobraments.reduce((s, c) => s + Number(c.import), 0)}
                      comunicada={estancia.enviaments.some((e) => e.estat === 'ENVIAT' || e.estat === 'ACCEPTAT')}
                    />
                  )}
                <EliminarEstada
                  id={estancia.id}
                  contracte={`${estancia.numContracte}/${estancia.anyContracte}`}
                  comunicada={estancia.enviaments.some(
                    (e) => e.estat === 'ENVIAT' || e.estat === 'ACCEPTAT',
                  )}
                  nFactures={estancia.factures.length}
                />
              </MoreMenu>
            )}
          </div>
        }
      />

      {cadena.length > 1 && (() => {
        // Què és cada contracte i com està, perquè es vegi d'un cop d'ull on som.
        const nomTram = (i: number) => (i === 0 ? 'Estada inicial' : `Ampliació ${i}`);
        const estatTram = (c: (typeof cadena)[number]): { text: string; cls: string } => {
          if (c.estat === 'CANCELLADA') return { text: 'Cancel·lat', cls: 'text-slate-400 line-through' };
          const ent = c.dataEntrada ? toISODate(c.dataEntrada) : null;
          const sor = c.dataSortida ? toISODate(c.dataSortida) : null;
          if (ent && ent > avuiIso) return { text: 'Encara no ha començat', cls: 'text-sky-700' };
          if (c.estat === 'FINALITZADA' || (sor && sor <= avuiIso)) return { text: 'Acabat', cls: 'text-slate-500' };
          return { text: 'Ara hi és', cls: 'text-emerald-700' };
        };
        const iAqui = cadena.findIndex((c) => c.id === estancia.id);
        const aqui = cadena[iAqui];
        return (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
            Contractes d’aquesta estada ({cadena.length})
          </div>
          {aqui && (
            <p className="mb-3 text-sm text-slate-700">
              Estàs mirant <strong className="text-brand-800">{nomTram(iAqui).toLowerCase()}</strong>:{' '}
              contracte <strong>{aqui.numContracte}/{aqui.anyContracte}</strong>, del {formatDate(aqui.dataEntrada)} al{' '}
              {formatDate(aqui.dataSortida)} · <span className={estatTram(aqui).cls}>{estatTram(aqui).text.toLowerCase()}</span>.
              <span className="text-slate-400"> Per veure’n un altre, clica’l.</span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {cadena.map((c, i) => {
              const actual = c.id === estancia.id;
              const et = estatTram(c);
              // Lila: en Reserva/En curs (encara no finalitzat ni cancel·lat) i amb
              // algun cobrament previst sense pagar.
              const cobramentPendent =
                c.estat !== 'CANCELLADA' &&
                (!c.dataSortida || toISODate(c.dataSortida) >= avuiIso) &&
                c.pagamentsPrevistos.length > 0;
              return (
                <Link
                  key={c.id}
                  href={`/estancies/${c.id}`}
                  aria-current={actual ? 'page' : undefined}
                  title={cobramentPendent ? 'Té cobraments pendents de pagar' : undefined}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 transition-colors',
                    cobramentPendent
                      ? actual
                        ? 'border-violet-500 bg-violet-50 ring-1 ring-violet-500'
                        : 'border-violet-300 bg-violet-50/60 hover:bg-violet-50'
                      : actual
                        ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                        : 'border-slate-200 hover:bg-slate-50',
                  )}
                >
                  <div className="mb-0.5 flex items-center justify-between gap-2">
                    <span className={cn('text-[11px] font-semibold uppercase tracking-wide', actual ? 'text-brand-700' : 'text-slate-400')}>
                      {nomTram(i)}
                    </span>
                    {actual && (
                      <span className="rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">Estàs aquí</span>
                    )}
                  </div>
                  <div
                    className={cn(
                      'flex items-center gap-1.5 text-sm font-medium',
                      cobramentPendent ? 'text-violet-800' : actual ? 'text-brand-800' : 'text-slate-700',
                    )}
                  >
                    {c.numContracte}/{c.anyContracte}
                    {cobramentPendent && (
                      <span className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">€ pendent</span>
                    )}
                  </div>
                  <div className={cn('text-xs', cobramentPendent ? 'text-violet-400' : 'text-slate-400')}>
                    {formatDate(c.dataEntrada)} – {formatDate(c.dataSortida)}
                  </div>
                  <div className={cn('text-xs font-semibold', et.cls)}>{et.text}</div>
                  {/* Import total del contracte (només de referència). */}
                  {c.importOrientatiu != null && (
                    <div
                      className={cn(
                        'mt-1 border-t border-dashed pt-1 text-sm font-semibold',
                        cobramentPendent ? 'border-violet-200 text-violet-800' : actual ? 'border-brand-200 text-brand-900' : 'border-slate-200 text-slate-700',
                      )}
                    >
                      {formatEur(Number(c.importOrientatiu))}
                    </div>
                  )}
                  {/* Llibre registre d'aquest contracte: per imprimir (taronja) o fet. */}
                  {llibrePerImprimir(c) ? (
                    <div className="mt-1 flex items-center gap-1 border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
                      <BookText className="h-3.5 w-3.5 text-amber-700" /> Llibre per imprimir
                    </div>
                  ) : c.llibreImpresEl && c.estat !== 'CANCELLADA' ? (
                    <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-green-700">
                      <Check className="h-3.5 w-3.5" /> Llibre imprès
                    </div>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
        );
      })()}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {/* Datos de la estancia */}
          <Card>
            <CardHeader>
              <CardTitle>Dades de l’estada</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Dl label="Entrada" value={formatDate(estancia.dataEntrada)} />
                {estancia.sortidaProbable ? (
                  // «Marxarà abans»: oficial · probable (el que va dir) · real (quan marxa).
                  <>
                    <Dl
                      label="Sortida oficial"
                      value={formatDate(
                        estancia.sortidaAnticipada ? (estancia.dataSortidaPrevista ?? estancia.dataSortida) : estancia.dataSortida,
                      )}
                    />
                    <Dl
                      label="Sortida probable"
                      value={
                        <span className="text-amber-800">
                          <b>{formatDate(estancia.sortidaProbable)}</b>
                          {estancia.sortidaProbableNota && (
                            <span className="block text-xs text-slate-500">{estancia.sortidaProbableNota}</span>
                          )}
                        </span>
                      }
                    />
                    <Dl
                      label="Sortida real"
                      value={
                        estancia.sortidaAnticipada ? (
                          <span className="flex flex-wrap items-center gap-2">
                            <b>{formatDate(estancia.dataSortida)}</b>
                            {canWrite && estancia.dataEntrada && estancia.dataSortida && (
                              <MarxaraAbans
                                estanciaId={estancia.id}
                                dataEntrada={toISODate(estancia.dataEntrada)}
                                dataSortida={toISODate(estancia.dataSortidaPrevista ?? estancia.dataSortida)}
                                sortidaProbable={toISODate(estancia.sortidaProbable)}
                                jaMarxat={toISODate(estancia.dataSortida)}
                              />
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">Encara no ha marxat</span>
                        )
                      }
                    />
                  </>
                ) : (
                  <Dl
                    label={estancia.sortidaAnticipada ? 'Sortida (anticipada)' : 'Sortida'}
                    value={
                      estancia.sortidaAnticipada && estancia.dataSortidaPrevista ? (
                        <span>
                          {formatDate(estancia.dataSortida)}{' '}
                          <span className="text-slate-400">(oficial {formatDate(estancia.dataSortidaPrevista)})</span>
                        </span>
                      ) : (
                        formatDate(estancia.dataSortida)
                      )
                    }
                  />
                )}
                <Dl label="Formalització" value={formatDate(estancia.dataFormalitzacio)} />
                <Dl label="Viatgers" value={estancia.numViatgers} />
                <Dl label="Pagament" value={TIPUS_PAGAMENT_LABELS[estancia.tipusPagament]} />
                <Dl
                  label="Habitació"
                  value={
                    estancia.canvisHabitacio.length > 0 ? (
                      <HistorialHabitacio
                        estanciaId={estancia.id}
                        canWrite={canWrite}
                        ultimCanviId={estancia.canvisHabitacio[estancia.canvisHabitacio.length - 1]!.id}
                        trams={tramsHabitacio(estancia).map((t) => ({
                          habitacio: habitacions.find((h) => h.id === t.habitacioId)?.nom ?? '—',
                          desde: t.desde ? toISODate(t.desde) : null,
                          fins: t.fins ? toISODate(t.fins) : null,
                        }))}
                      />
                    ) : habitacioLlibreEst && habitacioLlibreEst !== estancia.habitacio?.nom
                      ? `${estancia.habitacio?.nom ?? '—'} · al llibre: ${habitacioLlibreEst}`
                      : estancia.habitacio?.nom
                  }
                />
                <Dl
                  label="Mossos"
                  value={(() => {
                    const tipus = estancia.tipusRegistre === 'RESERVA' ? 'Reserva' : 'Contracte en curs';
                    const bo = estancia.enviaments.find((e) => e.estat === 'ENVIAT' || e.estat === 'ACCEPTAT');
                    if (bo) {
                      const quan = bo.dataEnviament ?? bo.createdAt;
                      return (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <Badge tone="success">PUJAT</Badge>
                          <span>{tipus} · {formatDate(quan)}</span>
                        </span>
                      );
                    }
                    // Les ampliacions es van comunicar amb l'estada original; si s'ha descartat l'avís, no cal pujar-la.
                    if (estancia.estanciaOrigenId) return <span className="text-slate-500">Comunicat amb l&apos;estada original</span>;
                    if (estancia.avisMossosParat) return <span className="text-slate-500">No cal pujar-la (avís descartat)</span>;
                    if (estancia.estat === 'CANCELLADA') return null;
                    // L'esborrany també té el termini de 24 h: surt igual (abans s'amagava).
                    // Termini legal: 24 h des de l'entrada (només la data; no hi ha hora d'entrada).
                    const termini = estancia.dataEntrada ? toISODate(new Date(estancia.dataEntrada.getTime() + 86_400_000)) : null;
                    const fora = termini !== null && avuiIso > termini;
                    return (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Badge tone={fora ? 'danger' : 'warning'}>{fora ? 'FORA DE TERMINI' : 'PENDENT DE PUJAR'}</Badge>
                        {termini && (
                          <span className="text-slate-500">
                            {fora ? 'havia de pujar-se abans del' : 'abans del'} {formatDate(termini)}
                          </span>
                        )}
                        {estancia.esBorrany && (
                          <span className="text-amber-700">· esborrany: completa les dades per poder-la pujar</span>
                        )}
                      </span>
                    );
                  })()}
                />
                <Dl
                  label="Import total"
                  value={estancia.importOrientatiu != null ? formatEur(Number(estancia.importOrientatiu)) : null}
                />
                <Dl label="Observacions" value={estancia.observacions} />
              </dl>
            </CardBody>
          </Card>

          {/* Viajeros */}
          <Card>
            <CardHeader>
              <CardTitle>Viatgers ({estancia.viatgers.length})</CardTitle>
            </CardHeader>
            <CardBody className="space-y-4">
              {estancia.viatgers.map((ev) => {
                const h = ev.huesped;
                return (
                  <div key={ev.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/huespedes/${h.id}`} className="font-medium text-slate-900 hover:underline">
                        {h.nom} {h.cognom1} {h.cognom2 ?? ''}
                        {ev.esTitular && <Badge tone="info" className="ml-2">Titular</Badge>}
                        {ev.esMenor && <Badge tone="neutral" className="ml-2">Menor</Badge>}
                      </Link>
                      <div className="flex items-center gap-2">
                        {canWrite && (
                          <Link href={`/estancies/${estancia.id}/edita#v-${h.id}`}>
                            <Button variant="ghost" size="sm">
                              <Pencil className="h-4 w-4" /> Editar dades
                            </Button>
                          </Link>
                        )}
                        <ViatgerFirma
                          estanciaId={estancia.id}
                          viatgerId={ev.id}
                          signatura={ev.signatura ? { data: ev.signatura.data, hora: ev.signatura.hora, imatge: ev.signatura.imatge, llocSignatura: ev.signatura.llocSignatura, refusaComercial: ev.signatura.refusaComercial, autoritzaComercialAltres: ev.signatura.autoritzaComercialAltres } : null}
                        />
                      </div>
                    </div>
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Dl
                        label="Document"
                        value={
                          h.tipusDocument
                            ? `${TIPUS_DOCUMENT_LABELS[h.tipusDocument]} ${h.numDocument ?? ''}`
                            : '—'
                        }
                      />
                      <Dl label="Suport" value={h.numSuport} />
                      <Dl label="Naixement" value={formatDate(h.dataNaixement)} />
                      <Dl label="Nacionalitat" value={h.nacionalitat} />
                      <Dl label="Email" value={h.email} wide />
                      <Dl label="Telèfon" value={h.telefon} />
                      <Dl
                        label="Adreça"
                        value={[h.adreca, h.codiPostal, h.municipi ?? h.localitat].filter(Boolean).join(', ')}
                        wide
                      />
                      <Dl label="Parentesc" value={ev.parentesc ? PARENTESC_LABELS[ev.parentesc] : '—'} />
                    </dl>
                  </div>
                );
              })}
            </CardBody>
          </Card>

          {/* Pagaments i fiances — col·lapsable i compacte */}
          {isAdmin && (
            <CollapsibleCard
              title="Pagaments i fiances"
              icon={<Receipt className="h-4 w-4 text-brand-600" />}
              count={estancia.cobraments.length + estancia.diposits.length}
              defaultOpen={estancia.cobraments.length + estancia.diposits.length > 0}
            >
              <PagamentsPanel
                estanciaId={estancia.id}
                multiMes={
                  !!estancia.dataEntrada &&
                  !!estancia.dataSortida &&
                  ocupaMesDunMes(estancia.dataEntrada.toISOString(), estancia.dataSortida.toISOString())
                }
                numContracte={estancia.numContracte?.toString() ?? null}
                facturesActuals={estancia.factures.map((f) => ({ id: f.id, numero: f.numero }))}
                pagaments={estancia.cobraments.map((c) => ({
                  id: c.id,
                  import: Number(c.import),
                  metode: c.metode,
                  concepte: c.concepte,
                  descripcio: c.descripcio,
                  observacions: c.observacions,
                  data: c.data.toISOString(),
                  facturaId: c.facturaId,
                  facturaNumero: c.factura?.numero ?? null,
                  periodes: c.periodes.map((p) => ({
                    dataInici: p.dataInici.toISOString(),
                    dataFi: p.dataFi.toISOString(),
                    import: Number(p.import),
                  })),
                }))}
                fiances={estancia.diposits.map((d) => ({
                  id: d.id,
                  import: Number(d.import),
                  data: d.data.toISOString(),
                  metode: d.metode,
                  estat: d.estat,
                  motiu: d.motiu,
                  notes: d.notes ?? null,
                  observacions: d.observacions ?? null,
                  facturaId: d.facturaId ?? null,
                  facturaNumero: d.factura?.numero ?? null,
                  facturaEsDiposit: d.factura?.esDiposit ?? false,
                  esDiposit: d.esDiposit,
                  dataResolucio: d.dataResolucio?.toISOString() ?? null,
                  metodeResolucio: d.metodeResolucio,
                  importRetingut: d.importRetingut != null ? Number(d.importRetingut) : null,
                  periodes: d.periodes.map((p) => ({
                    dataInici: p.dataInici.toISOString(),
                    dataFi: p.dataFi.toISOString(),
                    import: Number(p.import),
                  })),
                }))}
              />
            </CollapsibleCard>
          )}

          {/* Facturació — sota Pagaments, col·lapsable */}
          {isAdmin && (
            <CollapsibleCard
              title="Facturació"
              icon={<Receipt className="h-4 w-4 text-brand-600" />}
              count={grupFactures.length}
              defaultOpen={grupFactures.length > 0}
            >
              <FacturaPanel
                estanciaId={estancia.id}
                habitacioNom={estancia.habitacio?.nom ?? null}
                numViatgers={estancia.numViatgers ?? null}
                habitacioOpcions={(() => {
                  // Habitació real + habitacions "separades" dels viatgers (papers).
                  const separats = new Map<string, number>();
                  estancia.viatgers.forEach((v) => {
                    const nom = v.habitacioSeparada?.nom;
                    if (nom) separats.set(nom, (separats.get(nom) ?? 0) + 1);
                  });
                  const nSeparats = [...separats.values()].reduce((a, b) => a + b, 0);
                  return [
                    {
                      nom: estancia.habitacio?.nom ?? null,
                      persones: Math.max(estancia.viatgers.length - nSeparats, 0) || (estancia.numViatgers ?? 1),
                    },
                    ...[...separats.entries()].map(([nom, persones]) => ({ nom, persones })),
                  ];
                })()}
                dataEntrada={estancia.dataEntrada?.toISOString() ?? null}
                dataSortida={estancia.dataSortida?.toISOString() ?? null}
                pagaments={estancia.cobraments.map((c) => ({
                  id: c.id,
                  import: Number(c.import),
                  descripcio: c.descripcio,
                  metode: c.metode,
                  data: c.data.toISOString(),
                  facturaId: c.facturaId,
                }))}
                fiances={estancia.diposits.map((d) => ({
                  id: d.id,
                  import: Number(d.import),
                  notes: d.notes ?? null,
                  metode: d.metode,
                  data: d.data.toISOString(),
                  estat: d.estat,
                  facturaId: d.facturaId ?? null,
                  esDiposit: d.esDiposit,
                }))}
                factures={grupFactures.map((f) => ({
                  id: f.id,
                  numero: f.numero,
                  data: f.data.toISOString(),
                  total: Number(f.total),
                  estat: f.estat,
                  tipusDocument: f.tipusDocument,
                  contracte: teAmpliacions ? f.estancia?.numContracte : undefined,
                  esAltra: f.estanciaId !== estancia.id,
                  fiscalNum: f.facturaFiscal?.numero,
                  esDiposit: f.esDiposit,
                  esDevolucio: f.dipositDevolucioId != null,
                  devolucioDipositId: f.dipositDevolucioId ?? undefined,
                  // La devolució no té dipòsit vinculat: l'import és el de la seva línia.
                  importDiposit: f.dipositDevolucioId
                    ? f.linies.reduce((a, l) => a + Number(l.import), 0)
                    : f.diposits.reduce((a, d) => a + Number(d.import), 0),
                  estatDiposit: f.diposits[0]?.estat,
                  dipositId: f.diposits[0]?.id,
                }))}
              />
            </CollapsibleCard>
          )}

          {/* Recordatoris lligats a aquesta estada (si allarga, cobrar, sortida, factura…) */}
          {gestionaRecordatoris && recordatorisEstada && (
            <RecordatorisEstada
              estada={{
                id: estancia.id,
                habitacio: estancia.habitacio?.nom ?? null,
                noms: estancia.viatgers.map((v) => `${v.huesped.nom} ${v.huesped.cognom1}`.trim()),
                contracte: estancia.numContracte ? `${estancia.numContracte}/${estancia.anyContracte}` : null,
                entrada: estancia.dataEntrada ? diaMadrid(estancia.dataEntrada) : null,
                sortida: estancia.dataSortida ? diaMadrid(estancia.dataSortida) : null,
              }}
              items={recordatorisEstada.items}
              avui={diaMadrid()}
              avisos={recordatorisEstada.avisos}
            />
          )}

          {/* Cobraments pendents (avís al tauler el dia abans) — reception + admin */}
          {canWrite && (
            <CollapsibleCard
              title="Cobraments pendents"
              icon={<Clock className="h-4 w-4 text-brand-600" />}
              count={estancia.pagamentsPrevistos.filter((p) => !p.pagat).length}
              defaultOpen={estancia.pagamentsPrevistos.some((p) => !p.pagat)}
            >
              <PagamentsPrevistos
                estanciaId={estancia.id}
                previstos={estancia.pagamentsPrevistos.map((p) => ({
                  id: p.id,
                  import: Number(p.import),
                  dataPrevista: p.dataPrevista.toISOString(),
                  concepte: p.concepte,
                  pagat: p.pagat,
                }))}
              />
            </CollapsibleCard>
          )}

          {/* Pressupostos enllaçats a aquesta estada (ofertes) — ADMIN */}
          {isAdmin && (
            <CollapsibleCard
              title="Pressupostos"
              icon={<FileText className="h-4 w-4 text-brand-600" />}
              count={estancia.pressupostos.length}
              defaultOpen={estancia.pressupostos.length > 0}
            >
              <PressupostosEstadaList
                estanciaId={estancia.id}
                items={estancia.pressupostos.map((p) => ({
                  id: p.id,
                  numero: p.numero,
                  data: p.data.toISOString(),
                  total: Number(p.total),
                  totalDetall: Number(p.totalDetall),
                  // Quina s'ha enviat per WhatsApp (els d'abans, el del client).
                  enviatVersio: p.whatsappEnviatEl ? (p.whatsappVersio === 'detall' ? 'detall' : 'client') : null,
                }))}
              />
            </CollapsibleCard>
          )}

          {/* Mascotes de l'hoste — col·lapsable (plegat si no en té; desplega per afegir) */}
          {titular && (
            <MascotesPanel
              title="Mascotes de l’hoste"
              huespedId={titular.id}
              canWrite={canWrite}
              mascotes={titular.animals.map((a) => ({ id: a.id, nom: a.nom, especie: a.especie, mida: a.mida }))}
            />
          )}

          {/* Bugaderia d'aquesta estada (valors per defecte que preomplen Neteja) */}
          {canWrite && <BugaderiaPanel estanciaId={estancia.id} />}
        </div>

        {/* Mossos */}
        <div className="space-y-6">
          {/* Accions: Mossos i missatges a l'hoste, en una sola caixa. */}
          <Card>
            <CardHeader className="flex items-center gap-2">
              <Send className="h-4 w-4 text-brand-600" />
              <CardTitle>Accions</CardTitle>
            </CardHeader>
            <CardBody className="space-y-5">
              <EstanciaActions
                estanciaId={estancia.id}
                esAmpliacio={!!estancia.origen}
                contracte={estancia.numContracte ? `${estancia.numContracte}/${estancia.anyContracte}` : null}
                enviaments={estancia.enviaments.map((e) => ({
                  id: e.id,
                  estat: e.estat,
                  fitxerNom: e.fitxerNom,
                  seq: e.seq,
                  dataEnviament: e.dataEnviament ? e.dataEnviament.toISOString() : null,
                  codiValidacio: e.codiValidacio,
                  numRegistre: e.numRegistre,
                  errorMsg: formataRebuigMossos(e.errorMsg) || null,
                }))}
              />
              <div className="border-t border-slate-100 pt-4">
                <EmailsPanel
                  estanciaId={estancia.id}
                  titularNom={titular ? titular.nom : ''}
                  titularEmail={titular?.email ?? null}
                  titularTelefon={titular?.telefon ?? null}
                  habitacioNom={estancia.habitacio?.nom ?? null}
                  dataSortida={estancia.dataSortida?.toISOString() ?? ''}
                  idioma={estancia.idioma ?? 'ca'}
                />
              </div>
              {/* Enquesta de neteja («Com has trobat l'habitació?») per WhatsApp. */}
              {canWrite && estancia.estat !== 'CANCELLADA' && (
                <div className="border-t border-slate-100 pt-4">
                  <p className="ui-label mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">Neteja</p>
                  <EnquestaNetejaBoto estanciaId={estancia.id} />
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
