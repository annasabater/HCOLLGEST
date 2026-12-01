import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { BackLink } from '@/components/ui/back-link';
import { PageHeader } from '@/components/ui/page-header';
import { PressupostForm, type PressupostData, type CalculOrigen } from '@/components/pressupost/pressupost-form';
import { toISODate } from '@/lib/dates';
import { nomPropi } from '@/lib/nom-propi';
import { etiquetaEstada } from '@/lib/pressupost-estada';
import { versioDe } from '@/lib/pressupost-versio';
import { GRUP_TARIFA, type GrupTarifa } from '@/lib/validation/tarifa-tipus';

export const dynamic = 'force-dynamic';

export default async function PressupostDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getSessionUser();
  if (user?.role !== 'ADMIN') redirect('/');

  const p = await prisma.pressupost.findFirst({
    where: { id, deletedAt: null },
    include: {
      linies: { orderBy: { createdAt: 'asc' } },
      liniesDetall: { orderBy: { createdAt: 'asc' } },
      estancia: {
        select: {
          numContracte: true,
          esBorrany: true,
          estat: true,
          anyContracte: true,
          dataEntrada: true,
          dataSortida: true,
          viatgers: { where: { esTitular: true }, take: 1, include: { huesped: true } },
        },
      },
    },
  });
  if (!p) notFound();

  // Si està enllaçat a una estada i el client és buit, mostra les dades del titular.
  const titular = p.estancia?.viatgers[0]?.huesped ?? null;

  const inicial: PressupostData = {
    id: p.id,
    numero: p.numero,
    data: toISODate(p.data),
    validesa: p.validesa ? toISODate(p.validesa) : null,
    idioma: (['ca', 'es', 'fr', 'en'].includes(p.idioma) ? p.idioma : 'ca') as 'ca' | 'es' | 'fr' | 'en',
    estanciaId: p.estanciaId,
    estanciaLabel: p.estancia ? etiquetaEstada(p.estancia, titular) : null,
    clientNom: p.clientNom || (titular ? [titular.nom, titular.cognom1, titular.cognom2].filter(Boolean).join(' ') : ''),
    clientNif: p.clientNif || (titular?.numDocument ? `${titular.tipusDocument ?? 'DNI'} ${titular.numDocument}` : ''),
    clientAdreca: p.clientAdreca || titular?.adreca || '',
    clientLocalitat: p.clientLocalitat || (titular ? [titular.codiPostal, titular.municipi || titular.localitat].filter(Boolean).join(' ') : ''),
    compte: p.compte ?? '',
    notes: p.notes ?? '',
    ivaPercent: Number(p.ivaPercent),
    ocultaIva: p.ocultaIva,
    linies: p.linies.length
      ? p.linies.map((l) => ({ descripcio: l.descripcio, import: String(Number(l.import)) }))
      : [{ descripcio: '', import: '' }],
    liniesDetall: p.liniesDetall.length
      ? p.liniesDetall.map((l) => ({ descripcio: l.descripcio, import: String(Number(l.import)) }))
      : [{ descripcio: '', import: '' }],
    // Si és buit i està enllaçat a una estada: el telèfon del titular i les dates de l'estada.
    telefon: p.telefon || titular?.telefon || '',
    entrada: p.entrada ? toISODate(p.entrada) : p.estancia?.dataEntrada ? toISODate(p.estancia.dataEntrada) : '',
    sortida: p.sortida ? toISODate(p.sortida) : p.estancia?.dataSortida ? toISODate(p.estancia.dataSortida) : '',
    whatsappEnviatEl: p.whatsappEnviatEl ? p.whatsappEnviatEl.toISOString() : null,
    whatsappVersio: p.whatsappVersio ? versioDe(p.whatsappVersio) : null,
  };
  const signatura = [user.nom.trim() ? nomPropi(user.nom.trim().split(/\s+/)[0]!) : '', 'Hostal Coll'].filter(Boolean).join(' · ');

  // Ve de la calculadora amb canvi d'habitació: permet mostrar-lo o amagar-lo.
  const calcul: CalculOrigen | null =
    sp.grup && GRUP_TARIFA.includes(sp.grup as GrupTarifa) && sp.entrada && sp.sortida
      ? { grup: sp.grup as GrupTarifa, entrada: sp.entrada, sortida: sp.sortida, mostrarCanvi: sp.canvi === '1' }
      : null;

  return (
    <div>
      <BackLink fallback="/pressupostos">Pressupostos</BackLink>
      <PageHeader title={`Pressupost ${p.numero}`} subtitle="Edita’l i imprimeix-lo" />
      <PressupostForm inicial={inicial} calcul={calcul} signatura={signatura} />
    </div>
  );
}
