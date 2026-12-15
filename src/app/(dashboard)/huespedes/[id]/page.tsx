import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Ban, BedDouble, CalendarCheck, Moon, Pencil } from 'lucide-react';
import { BackLink } from '@/components/ui/back-link';
import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { hasRole, ROLES_WRITE } from '@/lib/auth/rbac';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, Thead, Th, Td, Tr, EmptyState } from '@/components/ui/table';
import { NotesPanel } from '@/components/huesped/notes-panel';
import { DocumentsHuesped } from '@/components/huesped/documents-huesped';
import { MascotesPanel } from '@/components/huesped/mascotes-panel';
import { EliminarHoste } from '@/components/huesped/eliminar-hoste';
import { EliminarEstada } from '@/components/estancia/eliminar-estada';
import { formatDate } from '@/lib/utils';
import { nights } from '@/lib/dates';
import { TIPUS_DOCUMENT_LABELS } from '@/lib/validation/enums';
import { habitacioEnData, SELECT_CANVIS } from '@/lib/habitacio-trams';
import { ambDipositsCadena, SELECT_DIPOSIT_CADENA, colorEstada, estatClient, estatEfectiu, ETIQUETA_ESTAT, hiEsAra, TEXT_CLIENT, toEstada } from '@/lib/estat-estada';

export const dynamic = 'force-dynamic';

const estrelles = (n: number) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, Math.max(0, 5 - n));

export default async function HuespedDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const huesped = await prisma.huesped.findFirst({
    where: { id, deletedAt: null },
    include: {
      estancies: {
        // Només estades NO eliminades: una estada esborrada (soft-delete) no ha
        // de continuar sortint a l'historial ni comptar a les estadístiques.
        where: { estancia: { deletedAt: null } },
        include: {
          estancia: {
            include: {
              enviaments: { select: { estat: true } },
              factures: { where: { deletedAt: null }, select: { id: true } },
              // Per a l'estat i el color, com a Estades i Clients (dipòsit ≠ fiança).
              diposits: { select: { esDiposit: true, estat: true } },
              // El dipòsit guardat val per a tota l'estada (ampliacions incloses); la fiança, no.
              origen: { select: SELECT_DIPOSIT_CADENA },
              cobraments: { select: { id: true }, take: 1 },
              habitacio: { select: { nom: true } },
              ...SELECT_CANVIS,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
      anotacions: { where: { deletedAt: null }, orderBy: { data: 'desc' } },
      documents: { where: { deletedAt: null } },
      animals: { where: { deletedAt: null }, orderBy: { nom: 'asc' } },
    },
  });
  if (!huesped) notFound();

  const user = await getSessionUser();
  const canEdit = user ? hasRole(user.role, ROLES_WRITE) : false;
  const estancies = huesped.estancies.map((ev) => ev.estancia);
  // Valoracions de l'hoste: lligades a alguna de les seves estades (via &e a l'enllaç).
  const estanciaIds = estancies.map((e) => e.id);
  const valoracions = estanciaIds.length
    ? await prisma.valoracio.findMany({
        where: { estanciaId: { in: estanciaIds } },
        orderBy: { createdAt: 'desc' },
      })
    : [];
  const nitsAcumulades = estancies.reduce((a, e) => a + (e.dataEntrada && e.dataSortida ? nights(e.dataEntrada, e.dataSortida) : 0), 0);
  const dates = estancies.map((e) => e.dataEntrada).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime());
  const noAcollir = huesped.anotacions.some((a) => a.noAcollir);

  // Estat d'ara (com a la targeta de Clients) i de cada estada (com a la llista d'Estades).
  const now = new Date();
  const ara = estancies.filter((e) => hiEsAra(e, now));
  const estatAra = estatClient(ara.map((e) => ({ diposits: ambDipositsCadena(e), teCobraments: e.cobraments.length > 0 })));
  // L'habitació d'avui (si ha canviat d'habitació a mitja estada, no és la final).
  const idHabAra = ara.map((e) => habitacioEnData(e, now)).find(Boolean);
  const habAra = idHabAra
    ? (await prisma.habitacio.findUnique({ where: { id: idHabAra }, select: { nom: true } }))?.nom
    : undefined;
  const custodia = (e: (typeof estancies)[number]) => ({ ...e, diposits: ambDipositsCadena(e).filter((d) => d.estat === 'EN_CUSTODIA') });

  const stats = [
    { label: 'Estades', value: estancies.length, icon: BedDouble },
    { label: 'Nits acumulades', value: nitsAcumulades, icon: Moon },
    { label: 'Primera visita', value: formatDate(dates[0]), icon: CalendarCheck },
    { label: 'Última visita', value: formatDate(dates[dates.length - 1]), icon: CalendarCheck },
  ];

  return (
    <div>
      <BackLink fallback="/huespedes">Hostes</BackLink>
      <PageHeader
        title={`${huesped.nom} ${huesped.cognom1} ${huesped.cognom2 ?? ''}`}
        subtitle={
          huesped.tipusDocument
            ? `${TIPUS_DOCUMENT_LABELS[huesped.tipusDocument]} ${huesped.numDocument ?? ''}`
            : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {noAcollir && (
              <Badge tone="danger">
                <Ban className="mr-1 h-3 w-3" /> No acollir
              </Badge>
            )}
            {canEdit && (
              <Link href={`/estancies/nou?hoste=${huesped.id}`}>
                <Button size="sm">
                  <BedDouble className="h-4 w-4" /> Nova estada
                </Button>
              </Link>
            )}
            {canEdit && (
              <Link href={`/huespedes/${huesped.id}/edita`}>
                <Button variant="outline" size="sm">
                  <Pencil className="h-4 w-4" /> Editar
                </Button>
              </Link>
            )}
            {canEdit && (
              <EliminarHoste
                id={huesped.id}
                nom={`${huesped.nom} ${huesped.cognom1}`}
                visites={estancies.length}
              />
            )}
          </div>
        }
      />

      {estatAra !== 'fora' && (
        <div
          className={`relative mb-4 flex flex-wrap items-center gap-2 border border-l-4 px-4 py-2.5 text-[13px] font-bold uppercase tracking-[0.12em] ${
            estatAra === 'taronja'
              ? 'border-amber-200 border-l-amber-500 bg-amber-50 text-amber-800'
              : estatAra === 'turquesa'
                ? 'border-teal-200 border-l-teal-500 bg-teal-50 text-teal-800'
                : 'border-emerald-200 border-l-emerald-500 bg-emerald-50 text-emerald-800'
          }`}
        >
          {/* Part oficial i part amb fiança: ratlla meitat verda, meitat taronja (com a Clients). */}
          {estatAra === 'mixt' && (
            <span aria-hidden="true" className="absolute -left-1 inset-y-[-1px] w-1" style={{ background: 'linear-gradient(#16a34a 0 50%, #d97706 50% 100%)' }} />
          )}
          {TEXT_CLIENT[estatAra]}
          {habAra ? ` · Hab. ${habAra}` : ''}
        </div>
      )}

      {noAcollir && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Aquest hoste està marcat com a <strong>no acollir</strong> a la llista interna. Revisa les
          notes objectives abans de decidir. La decisió no pot basar-se en característiques protegides.
        </div>
      )}

      {/* Estadísticas */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <Card key={s.label}>
              <CardBody className="flex items-center gap-3">
                <div className="rounded-lg bg-slate-100 p-2.5">
                  <Icon className="h-5 w-5 text-slate-600" />
                </div>
                <div>
                  <p className="text-lg font-bold text-slate-900">{s.value}</p>
                  <p className="text-xs text-slate-500">{s.label}</p>
                </div>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Contacto / dirección */}
          <Card>
            <CardHeader>
              <CardTitle>Dades de contacte</CardTitle>
            </CardHeader>
            <CardBody>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <dt className="text-xs uppercase text-slate-400">Email</dt>
                  <dd className="text-sm break-words">{huesped.email ?? '—'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs uppercase text-slate-400">Telèfon</dt>
                  <dd className="text-sm break-words">{huesped.telefon ?? '—'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs uppercase text-slate-400">Nacionalitat</dt>
                  <dd className="text-sm break-words">{huesped.nacionalitat ?? '—'}</dd>
                </div>
                <div className="col-span-2 min-w-0">
                  <dt className="text-xs uppercase text-slate-400">Adreça</dt>
                  <dd className="text-sm break-words">
                    {[huesped.adreca, huesped.codiPostal, huesped.municipi ?? huesped.localitat, huesped.provincia, huesped.pais]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </dd>
                </div>
              </dl>
            </CardBody>
          </Card>

          {/* Historial de estancias */}
          <Card>
            <CardHeader>
              <CardTitle>Historial d’estades</CardTitle>
            </CardHeader>
            <CardBody>
              {estancies.length === 0 ? (
                <EmptyState>Sense estades.</EmptyState>
              ) : (
                <Table>
                  <Thead>
                    <tr>
                      <Th>Contracte</Th>
                      <Th>Entrada</Th>
                      <Th>Sortida</Th>
                      <Th>Nits</Th>
                      <Th>Estat</Th>
                      {canEdit && <Th>Accions</Th>}
                    </tr>
                  </Thead>
                  <tbody>
                    {estancies.map((e) => (
                      <Tr key={e.id}>
                        <Td>
                          <Link href={`/estancies/${e.id}`} className="text-brand-700 hover:underline">
                            {e.numContracte}/{e.anyContracte}
                          </Link>
                        </Td>
                        <Td>{formatDate(e.dataEntrada)}</Td>
                        <Td>{formatDate(e.dataSortida)}</Td>
                        <Td>{e.dataEntrada && e.dataSortida ? nights(e.dataEntrada, e.dataSortida) : '—'}</Td>
                        <Td>
                          {(() => {
                            const ef = estatEfectiu(e, now);
                            const color = colorEstada(custodia(e), now);
                            return (
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <Badge tone={toEstada(ef, color)}>{ETIQUETA_ESTAT[ef]}</Badge>
                                {ef === 'EN_CURS' && color === 'turquesa' && (
                                  <span className="rounded-full border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800">Dipòsit</span>
                                )}
                                {ef === 'EN_CURS' && color === 'taronja' && (
                                  <span className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800">Fiança</span>
                                )}
                              </span>
                            );
                          })()}
                        </Td>
                        {canEdit && (
                          <Td>
                            <EliminarEstada
                              id={e.id}
                              contracte={`${e.numContracte}/${e.anyContracte}`}
                              comunicada={e.enviaments.some(
                                (x) => x.estat === 'ENVIAT' || x.estat === 'ACCEPTAT',
                              )}
                              nFactures={e.factures.length}
                              redirectTo={null}
                              iconOnly
                            />
                          </Td>
                        )}
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </CardBody>
          </Card>

          {/* Valoracions de l'hoste (de la pàgina de benvinguda) */}
          {valoracions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Valoracions ({valoracions.length})</CardTitle>
              </CardHeader>
              <CardBody className="space-y-3">
                {valoracions.map((v) => (
                  <div key={v.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-amber-500" title={`${v.puntuacio}/5`}>
                        {estrelles(v.puntuacio)}
                      </span>
                      {v.habitacio && <Badge tone="neutral">Habitació {v.habitacio}</Badge>}
                      <span className="ml-auto text-xs text-slate-400">{formatDate(v.createdAt)}</span>
                    </div>
                    {v.comentari && <p className="mt-1 text-sm text-slate-600">“{v.comentari}”</p>}
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>

        {/* Documentos + Anotaciones */}
        <div className="space-y-6">
          <DocumentsHuesped
            huespedId={huesped.id}
            canWrite={canEdit}
            documents={huesped.documents.map((d) => ({
              id: d.id,
              tipus: d.tipus,
              fitxerNom: d.fitxerNom,
              mime: d.mime,
              dataSubida: d.dataSubida.toISOString(),
            }))}
          />

          <MascotesPanel
            title="Mascotes"
            huespedId={huesped.id}
            canWrite={canEdit}
            mascotes={huesped.animals.map((a) => ({ id: a.id, nom: a.nom, especie: a.especie, mida: a.mida }))}
          />

          <NotesPanel
            huespedId={huesped.id}
            canWrite={canEdit}
            notes={huesped.anotacions.map((a) => ({
              id: a.id,
              sentit: a.sentit,
              descripcio: a.descripcio,
              noAcollir: a.noAcollir,
              data: a.data.toISOString(),
            }))}
          />
        </div>
      </div>
    </div>
  );
}
