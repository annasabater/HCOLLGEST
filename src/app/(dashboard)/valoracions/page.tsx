import Link from 'next/link';
import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/auth/session';
import { hasRole, ROLES_WRITE } from '@/lib/auth/rbac';
import { BackLink } from '@/components/ui/back-link';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EliminarValoracio } from '@/components/valoracio/eliminar-valoracio';
import { formatDate } from '@/lib/utils';
import { respostesNeteja } from '@/lib/services/enquesta-neteja';

export const dynamic = 'force-dynamic';

const LANG_LABEL: Record<string, string> = {
  ca: 'Català',
  es: 'Castellà',
  en: 'Anglès',
  fr: 'Francès',
};

/** Estrelles plenes + buides (p. ex. 4 → ★★★★☆). */
function estrelles(n: number): string {
  const v = Math.max(0, Math.min(5, n));
  return '★★★★★☆☆☆☆☆'.slice(5 - v, 10 - v);
}

export default async function ValoracionsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  if (tab === 'neteja') return <ValoracionsNeteja />;
  const valoracions = await prisma.valoracio.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  // Relaciona cada valoració amb el seu client (titular de l'estada via estanciaId).
  const estanciaIds = [...new Set(valoracions.map((v) => v.estanciaId).filter(Boolean))] as string[];
  const estancies = estanciaIds.length
    ? await prisma.estancia.findMany({
        where: { id: { in: estanciaIds } },
        select: {
          id: true,
          viatgers: {
            where: { esTitular: true },
            include: { huesped: { select: { id: true, nom: true, cognom1: true } } },
          },
        },
      })
    : [];
  const clientPerEstancia = new Map<string, { id: string; nom: string }>();
  for (const e of estancies) {
    const h = e.viatgers[0]?.huesped;
    if (h) clientPerEstancia.set(e.id, { id: h.id, nom: `${h.nom} ${h.cognom1}` });
  }

  const user = await getSessionUser();
  const canWrite = user ? hasRole(user.role, ROLES_WRITE) : false;

  const ara = Date.now();
  const esNova = (d: Date) => ara - new Date(d).getTime() < 3 * 24 * 60 * 60 * 1000;

  return (
    <>
      <BackLink fallback="/huespedes">Clients</BackLink>
      <PageHeader
        title="Valoracions"
        subtitle="El que ens diuen els hostes des de la pàgina de benvinguda, després de la primera nit."
      />
      <PestanyesValoracions actiu="primera" />

      {valoracions.length === 0 ? (
        <Card>
          <CardBody>
            <p className="text-sm text-slate-400">Encara no hi ha cap valoració.</p>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-3">
          {valoracions.map((v) => {
            const client = v.estanciaId ? clientPerEstancia.get(v.estanciaId) : null;
            return (
              <Card key={v.id}>
                <CardBody className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg leading-none text-amber-500" title={`${v.puntuacio}/5`}>
                      {estrelles(v.puntuacio)}
                    </span>
                    {client ? (
                      <Link
                        href={`/huespedes/${client.id}`}
                        className="text-sm font-medium text-brand-700 hover:underline"
                        title="Veure la fitxa del client"
                      >
                        {client.nom}
                      </Link>
                    ) : (
                      <span className="text-sm font-medium text-slate-700">
                        {v.nom || 'Hoste sense identificar'}
                      </span>
                    )}
                    {v.habitacio && <Badge tone="neutral">Habitació {v.habitacio}</Badge>}
                    {v.idioma && LANG_LABEL[v.idioma] && <Badge tone="info">{LANG_LABEL[v.idioma]}</Badge>}
                    {esNova(v.createdAt) && <Badge tone="success">Nova</Badge>}
                    <span className="ml-auto text-xs text-slate-400">{formatDate(v.createdAt)}</span>
                    {canWrite && <EliminarValoracio id={v.id} />}
                  </div>
                  {v.comentari && <p className="text-sm text-slate-600">“{v.comentari}”</p>}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

/** Pestanyes: «Primera nit» (benvinguda) i «Neteja» (enquesta després de netejar). */
async function PestanyesValoracions({ actiu }: { actiu: 'primera' | 'neteja' }) {
  const noves = await prisma.enquestaNeteja.count({ where: { deletedAt: null, respostaAt: { not: null }, vista: false } });
  const cls = (on: boolean) =>
    `-mb-px border-b-2 px-1 py-2.5 text-sm font-semibold ${on ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`;
  return (
    <div className="ui-pestanyes mb-4 flex gap-6 border-b border-slate-200" role="tablist" aria-label="Quines valoracions">
      <Link href="/valoracions" role="tab" aria-selected={actiu === 'primera'} className={`ui-pestanya ${cls(actiu === 'primera')}`}>
        Primera nit
      </Link>
      <Link href="/valoracions?tab=neteja" role="tab" aria-selected={actiu === 'neteja'} className={`ui-pestanya ${cls(actiu === 'neteja')}`}>
        Neteja
        {noves > 0 && <span className="ml-1.5 rounded-full bg-brand-700 px-1.5 py-0.5 text-[11px] font-bold text-white">{noves}</span>}
      </Link>
    </div>
  );
}

/** «Neteja»: respostes de l'enquesta de neteja, amb la mitjana del mes i per persona. */
async function ValoracionsNeteja() {
  const respostes = await respostesNeteja();
  const user = await getSessionUser();
  const isAdmin = user?.role === 'ADMIN';
  const ara = new Date();
  const mesActual = (d: Date) => d.getFullYear() === ara.getFullYear() && d.getMonth() === ara.getMonth();
  const delMes = respostes.filter((r) => r.respostaAt && mesActual(r.respostaAt) && r.puntuacio != null);
  const mitjana = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1).replace('.', ',') : '—');
  // Per persona de neteja (només l'administradora ho veu).
  const perPersona = new Map<string, number[]>();
  for (const r of respostes) {
    if (r.puntuacio == null || !r.treballador) continue;
    perPersona.set(r.treballador, [...(perPersona.get(r.treballador) ?? []), r.puntuacio]);
  }

  return (
    <>
      <BackLink fallback="/huespedes">Clients</BackLink>
      <PageHeader title="Valoracions" subtitle="El que ens diuen els hostes després de netejar-los l’habitació (Neteja → «Enquesta neteja»)." />
      <PestanyesValoracions actiu="neteja" />
      {respostes.length === 0 ? (
        <Card>
          <CardBody>
            <p className="text-sm text-slate-500">
              Encara no ha respost ningú. L’enquesta s’envia des de Neteja → Full del dia (en una habitació feta) o des de la fitxa de l’estada.
            </p>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <Card className="min-w-48 flex-1">
              <CardBody>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Mitjana d’aquest mes</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {mitjana(delMes.map((r) => r.puntuacio!))} <span className="text-amber-500">★</span>{' '}
                  <span className="text-sm font-medium text-slate-500">de {delMes.length} respostes</span>
                </p>
              </CardBody>
            </Card>
            {isAdmin && perPersona.size > 0 && (
              <Card className="min-w-48 flex-[2]">
                <CardBody>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Per persona (tot)</p>
                  <p className="mt-1 text-sm text-slate-800">
                    {[...perPersona.entries()].map(([nom, xs]) => `${nom} ${mitjana(xs)} ★ (${xs.length})`).join(' · ')}
                  </p>
                </CardBody>
              </Card>
            )}
          </div>
          {respostes.map((r) => {
            const t = r.estancia.viatgers[0]?.huesped;
            return (
              <Card key={r.id}>
                <CardBody className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg leading-none text-amber-500" title={`${r.puntuacio}/5`}>
                      {estrelles(r.puntuacio ?? 0)}
                    </span>
                    {t ? (
                      <Link href={`/estancies/${r.estancia.id}`} className="text-sm font-medium text-brand-700 hover:underline" title="Veure l’estada">
                        {`${t.nom} ${t.cognom1}`}
                      </Link>
                    ) : (
                      <span className="text-sm font-medium text-slate-700">{r.nom || 'Hoste'}</span>
                    )}
                    {r.habitacio && <Badge tone="neutral">Habitació {r.habitacio}</Badge>}
                    {r.treballador && <span className="text-xs text-slate-500">neteja de {r.treballador}{r.dataNeteja ? ` (${formatDate(r.dataNeteja)})` : ''}</span>}
                    {!r.vista && <Badge tone="success">Nova</Badge>}
                    <span className="ml-auto text-xs text-slate-500">{r.respostaAt ? formatDate(r.respostaAt) : ''}</span>
                  </div>
                  {r.comentari && <p className="text-sm text-slate-600">“{r.comentari}”</p>}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
