import Link from 'next/link';
import { Plus, CalendarArrowUp, CalendarArrowDown, Users, BedDouble } from 'lucide-react';
import { prisma } from '@/lib/db';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Paginacio } from '@/components/ui/paginacio';
import { EstanciesOrdre } from '@/components/estancia/estancies-ordre';
import { EstanciesCerca } from '@/components/estancia/estancies-cerca';
import { ImprimirEstades } from '@/components/estancia/imprimir-estades';
import { getSessionUser } from '@/lib/auth/session';
import { teVistaRestringida } from '@/lib/auth/restriccions';
import { ROLES_WRITE } from '@/lib/auth/rbac';
import { formatDate } from '@/lib/utils';
import { ESTAT_ENVIAMENT_LABELS } from '@/lib/validation/enums';
import type { EstatEnviament, EstatEstancia, Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

const ESTAT_CONFIG: Record<EstatEstancia, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning'; dot: string }> = {
  RESERVA:     { label: 'Reserva',      tone: 'info',    dot: 'bg-sky-400'    },
  EN_CURS:     { label: 'En curs',      tone: 'warning', dot: 'bg-amber-400'  },
  FINALITZADA: { label: 'Finalitzada',  tone: 'success', dot: 'bg-green-400'  },
  CANCELLADA:  { label: 'Cancel·lada', tone: 'neutral', dot: 'bg-slate-300'  },
};

const ENV_TONE: Record<EstatEnviament, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  PENDENT: 'warning', ENVIAT: 'info', ACCEPTAT: 'success', REBUTJAT: 'danger', ERROR: 'danger',
};

// El color de l'avatar indica si l'hoste hi és ara:
//  verd = hi és · turquesa = hi és amb dipòsit · taronja = hi és amb fiança · vermell = no hi és.
const STATUS_AVATAR = {
  verd: 'bg-emerald-100 text-emerald-700',
  turquesa: 'bg-teal-100 text-teal-800',
  taronja: 'bg-amber-100 text-amber-700',
  vermell: 'bg-rose-100 text-rose-700',
} as const;
type EstatEstada = keyof typeof STATUS_AVATAR;

// Vora esquerra de la targeta amb el mateix codi: verd hi és / turquesa amb dipòsit / taronja amb fiança / vermell no hi és.
const STATUS_BORDER: Record<EstatEstada, string> = {
  verd: 'border-l-emerald-400',
  turquesa: 'border-l-teal-500',
  taronja: 'border-l-amber-400',
  vermell: 'border-l-rose-400',
};

function Initials({ nom, estat }: { nom: string; estat: EstatEstada }) {
  const parts = nom.trim().split(' ');
  const ini = (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '');
  return (
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold uppercase ${STATUS_AVATAR[estat]}`}>
      {ini}
    </span>
  );
}

const ORDRE_MAP: Record<string, Prisma.EstanciaOrderByWithRelationInput | Prisma.EstanciaOrderByWithRelationInput[]> = {
  'entrada-desc': { dataEntrada: 'desc' },
  'entrada-asc': { dataEntrada: 'asc' },
  'sortida-desc': { dataSortida: 'desc' },
  'sortida-asc': { dataSortida: 'asc' },
  'contracte-desc': [{ anyContracte: 'desc' }, { numContracte: 'desc' }],
  'creacio-desc': { createdAt: 'desc' },
};

export default async function EstanciesPage({
  searchParams,
}: {
  searchParams: Promise<{ estat?: string; pagina?: string; perPagina?: string; ordre?: string; q?: string }>;
}) {
  const { estat, pagina: paginaStr, perPagina: perPaginaStr, ordre: ordreStr, q: qStr } = await searchParams;
  const ordre = ordreStr && ORDRE_MAP[ordreStr] ? ordreStr : 'entrada-desc';

  const perPagina = [10, 25, 50].includes(Number(perPaginaStr)) ? Number(perPaginaStr) : 25;
  const pagina = Math.max(1, Number(paginaStr) || 1);
  const now = new Date();

  // «Finalitzada» és sobretot un estat CALCULAT (una estada EN_CURS amb la sortida
  // ja passada), no un valor guardat. Per això filtrem i comptem per l'estat
  // EFECTIU, no només pel guardat a la BD (si no, en surten molt poques).
  const estatSel = estat && ['RESERVA', 'EN_CURS', 'FINALITZADA', 'CANCELLADA'].includes(estat) ? estat : '';
  const whereEstat = (e: string): Prisma.EstanciaWhereInput => {
    switch (e) {
      // Reserva: les guardades com a RESERVA + els trams EN_CURS que encara no han
      // començat (entrada futura, p. ex. una ampliació que arrenca més endavant).
      case 'RESERVA':
        return { OR: [{ estat: 'RESERVA' }, { estat: 'EN_CURS', dataEntrada: { gt: now } }] };
      // En curs = l'hoste hi és ARA: entrada ja passada (o sense data) i sortida
      // encara no arribada (o sense data).
      case 'EN_CURS':
        return {
          estat: 'EN_CURS',
          AND: [
            { OR: [{ dataEntrada: null }, { dataEntrada: { lte: now } }] },
            { OR: [{ dataSortida: null }, { dataSortida: { gt: now } }] },
          ],
        };
      case 'FINALITZADA': return { OR: [{ estat: 'FINALITZADA' }, { estat: 'EN_CURS', dataSortida: { lte: now } }] };
      case 'CANCELLADA': return { estat: 'CANCELLADA' };
      default: return {};
    }
  };
  // Cerca de client: cada paraula ha de coincidir amb el nom, cognoms o document de
  // QUALSEVOL viatger de l'estada, o amb el número de contracte.
  const q = (qStr ?? '').trim().slice(0, 80);
  const tokens = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const cercaWhere: Prisma.EstanciaWhereInput = tokens.length
    ? {
        AND: tokens.map((t) => ({
          OR: [
            { numContracte: { contains: t, mode: 'insensitive' as const } },
            {
              viatgers: {
                some: {
                  huesped: {
                    OR: [
                      { nom: { contains: t, mode: 'insensitive' as const } },
                      { cognom1: { contains: t, mode: 'insensitive' as const } },
                      { cognom2: { contains: t, mode: 'insensitive' as const } },
                      { numDocument: { contains: t, mode: 'insensitive' as const } },
                    ],
                  },
                },
              },
            },
          ],
        })),
      }
    : {};
  const where: Prisma.EstanciaWhereInput = { AND: [{ deletedAt: null }, whereEstat(estatSel), cercaWhere] };
  const total = await prisma.estancia.count({ where });
  const user = await getSessionUser();

  const estancies = await prisma.estancia.findMany({
    where,
    orderBy: ORDRE_MAP[ordre],
    skip: (pagina - 1) * perPagina,
    take: perPagina,
    include: {
      viatgers: { include: { huesped: true }, orderBy: { esTitular: 'desc' } },
      enviaments: { orderBy: { createdAt: 'desc' }, take: 1 },
      habitacio: true,
      // Fiança (es torna en marxar) i dipòsit documentat (`esDiposit`) es pinten diferent.
      diposits: { where: { estat: 'EN_CUSTODIA' }, select: { esDiposit: true } },
      // Cobraments previstos NO pagats (per marcar l'estada en lila).
      pagamentsPrevistos: { where: { pagat: false }, select: { id: true }, take: 1 },
    },
  });

  // Comptadors per estat EFECTIU (mateixa lògica que el filtre).
  const base: Prisma.EstanciaWhereInput = { AND: [{ deletedAt: null }, cercaWhere] };
  const [cTotes, cReserva, cEnCurs, cFinalitzada] = await Promise.all([
    prisma.estancia.count({ where: base }),
    prisma.estancia.count({ where: { AND: [base, whereEstat('RESERVA')] } }),
    prisma.estancia.count({ where: { AND: [base, whereEstat('EN_CURS')] } }),
    prisma.estancia.count({ where: { AND: [base, whereEstat('FINALITZADA')] } }),
  ]);

  const tabs: { key: string; label: string; count?: number }[] = [
    { key: '', label: 'Totes', count: cTotes },
    { key: 'EN_CURS', label: 'En curs', count: cEnCurs },
    { key: 'RESERVA', label: 'Reserva', count: cReserva },
    { key: 'FINALITZADA', label: 'Finalitzada', count: cFinalitzada },
  ];

  return (
    <div>
      <PageHeader
        title="Estades"
        subtitle={`${total} estades`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ImprimirEstades potDocument={!!user && !teVistaRestringida(user) && ROLES_WRITE.includes(user.role)} />
            <Link href="/estancies/nou">
              <Button><Plus className="h-4 w-4" /> Nova estada</Button>
            </Link>
          </div>
        }
      />

      {/* Tabs de filtre + ordenació */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const isActive = (estat ?? '') === tab.key;
          const qs = new URLSearchParams();
          if (tab.key) qs.set('estat', tab.key);
          if (ordre !== 'entrada-desc') qs.set('ordre', ordre);
          if (q) qs.set('q', q);
          const href = qs.toString() ? `/estancies?${qs.toString()}` : '/estancies';
          return (
            <Link key={tab.key} href={href}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-brand-700 text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:border-brand-300 hover:text-brand-700'
              }`}>
              {tab.label}
              {tab.count !== undefined && (
                <span className={`rounded-full px-1.5 py-0.5 text-xs ${isActive ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                  {tab.count}
                </span>
              )}
            </Link>
          );
        })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <EstanciesCerca actual={q} />
          <EstanciesOrdre actual={ordre} />
        </div>
      </div>

      {/* Llegenda del color de l'avatar */}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Hi és ara</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-teal-500" /> Hi és amb dipòsit</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Hi és amb fiança</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> No hi és</span>
      </div>

      {estancies.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 py-16 text-center">
          <BedDouble className="h-10 w-10 text-slate-300" />
          <p className="text-sm text-slate-400">
            {q ? (
              <>Cap estada coincideix amb «{q}».</>
            ) : (
              <>
                Encara no hi ha estades.{' '}
                <Link href="/estancies/nou" className="font-medium text-brand-700 underline">Crea la primera</Link>.
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {estancies.map((e) => {
            const titularRow = e.viatgers.find((v) => v.esTitular) ?? e.viatgers[0];
            const titular = titularRow?.huesped;
            const nomTitular = titular ? `${titular.nom} ${titular.cognom1}` : '—';
            const acompanyants = e.viatgers
              .filter((v) => v.huespedId !== titularRow?.huespedId && v.huesped)
              .map((v) => `${v.huesped!.nom} ${v.huesped!.cognom1}${v.huesped!.cognom2 ? ` ${v.huesped!.cognom2}` : ''}`);
            const env = e.enviaments[0];
            // Hi és ara: ha entrat (entrada ja passada) i encara no ha marxat (sortida
            // futura o SENSE sortida —estada oberta—), i no està cancel·lada.
            const estaAra =
              e.estat !== 'CANCELLADA' &&
              !!e.dataEntrada && e.dataEntrada <= now &&
              (!e.dataSortida || e.dataSortida > now);
            // Si en té de les dues, mana la fiança.
            const teFianca = e.diposits.some((d) => !d.esDiposit);
            const teDiposit = e.diposits.some((d) => d.esDiposit);
            const estatColor: EstatEstada = estaAra ? (teFianca ? 'taronja' : teDiposit ? 'turquesa' : 'verd') : 'vermell';
            // Estat EFECTIU (per dates): un tram EN_CURS amb la sortida ja passada
            // en realitat ha finalitzat; i un amb l'entrada encara futura (p. ex. una
            // ampliació que arrenca més endavant) és, ara mateix, una reserva.
            const estatEfectiu: EstatEstancia =
              e.estat === 'EN_CURS' && !!e.dataSortida && e.dataSortida <= now
                ? 'FINALITZADA'
                : e.estat === 'EN_CURS' && !!e.dataEntrada && e.dataEntrada > now
                  ? 'RESERVA'
                  : e.estat;
            const cfg = ESTAT_CONFIG[estatEfectiu];
            // Color del badge coordinat amb l'avatar: verd hi és · taronja amb fiança ·
            // vermell no hi és (reserva futura en blau, cancel·lada en neutre).
            const badgeTone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'custodia' =
              estatEfectiu === 'RESERVA' ? 'info'
              : estatEfectiu === 'CANCELLADA' ? 'neutral'
              : estatColor === 'verd' ? 'success'
              : estatColor === 'taronja' ? 'warning'
              : estatColor === 'turquesa' ? 'custodia'
              : 'danger';
            // Cobrament pendent (lila): en Reserva/En curs amb algun cobrament previst
            // sense pagar. No es marca si ja ha finalitzat o s'ha cancel·lat.
            const teCobramentPendent =
              e.pagamentsPrevistos.length > 0 && estatEfectiu !== 'FINALITZADA' && estatEfectiu !== 'CANCELLADA';

            return (
              <Link key={e.id} href={`/estancies/${e.id}`}
                className={`group flex items-center gap-4 rounded-2xl border border-l-4 bg-white px-4 py-3.5 transition-all hover:shadow-md ${teCobramentPendent ? 'border-violet-300 border-l-violet-500 hover:border-violet-400' : `border-slate-200 hover:border-slate-300 ${STATUS_BORDER[estatColor]}`}`}>

                <Initials nom={nomTitular} estat={estatColor} />

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900 group-hover:text-brand-700 truncate">
                      {nomTitular}
                    </span>
                    <span className="text-xs text-slate-400">
                      {e.numContracte}/{e.anyContracte}
                    </span>
                    <Badge tone={badgeTone}>{cfg.label}</Badge>
                    {estatColor === 'turquesa' && (
                      <span className="rounded-full border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800">Dipòsit</span>
                    )}
                    {teCobramentPendent && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                        € Cobrament pendent
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                    <span className="flex items-center gap-1">
                      <CalendarArrowUp className="h-3.5 w-3.5" />{formatDate(e.dataEntrada)}
                    </span>
                    <span className="text-slate-300">→</span>
                    <span className="flex items-center gap-1">
                      <CalendarArrowDown className="h-3.5 w-3.5" />{formatDate(e.dataSortida)}
                    </span>
                    {e.habitacio && (
                      <span className="flex items-center gap-1">
                        <BedDouble className="h-3.5 w-3.5" /> Hab. {e.habitacio.nom}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" /> {e.numViatgers}
                    </span>
                  </div>
                  {acompanyants.length > 0 && (
                    <div className="mt-1 ml-0.5 space-y-0.5 border-l border-slate-100 pl-3">
                      {acompanyants.map((nom, i) => (
                        <div key={i} className="text-xs text-slate-500">{nom}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  {env
                    ? <Badge tone={ENV_TONE[env.estat]}>{ESTAT_ENVIAMENT_LABELS[env.estat]}</Badge>
                    : <Badge tone="warning">Sense enviar</Badge>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
      <Paginacio total={total} pagina={pagina} perPagina={perPagina} />
    </div>
  );
}
