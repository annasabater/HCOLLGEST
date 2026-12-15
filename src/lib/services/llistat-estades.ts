import { prisma } from '@/lib/db';
import { ocultaDelLlibre } from '@/lib/auth/restriccions';
import { tramsHabitacio, SELECT_CANVIS } from '@/lib/habitacio-trams';
import { construeixLlistat, type FilaLlistat, type OpcionsLlistat, type TramLlistat } from '@/lib/llistat-estades';

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Tots els trams (estades i ampliacions) no esborrats, per al llistat d'Estades. És un
 * hostal petit: es llegeixen tots i el filtre de període es fa a `construeixLlistat`.
 * Comptes de vista restringida: fora les estades ocultes del llibre i els cobraments «Altres».
 */
export async function getTramsLlistat(restringit: boolean): Promise<TramLlistat[]> {
  const estades = await prisma.estancia.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      estanciaOrigenId: true,
      numContracte: true,
      dataEntrada: true,
      dataSortida: true,
      estat: true,
      observacions: true,
      habitacioId: true,
      habitacio: { select: { nom: true } },
      ...SELECT_CANVIS,
      viatgers: {
        select: { esTitular: true, huesped: { select: { id: true, nom: true, cognom1: true, cognom2: true, telefon: true, numDocument: true } } },
      },
      cobraments: { select: { import: true, metode: true } },
      diposits: { where: { estat: 'EN_CUSTODIA' }, select: { esDiposit: true } },
    },
  });
  const noms = new Map((await prisma.habitacio.findMany({ select: { id: true, nom: true } })).map((h) => [h.id, h.nom]));
  // Si ha canviat d'habitació a mitja estada: «6 → 4» (no només la final).
  const habitacions = (e: (typeof estades)[number]): string | null => {
    const hs = tramsHabitacio(e).map((t) => (t.habitacioId ? noms.get(t.habitacioId) : undefined)).filter((h): h is string => !!h);
    const uniques = hs.filter((h, i) => i === 0 || h !== hs[i - 1]);
    return uniques.length ? uniques.join(' → ') : e.habitacio?.nom ?? null;
  };
  return estades
    .filter((e) => !(restringit && ocultaDelLlibre(e.observacions)))
    .map((e) => ({
      id: e.id,
      origenId: e.estanciaOrigenId,
      numContracte: e.numContracte || null,
      habitacio: habitacions(e),
      entrada: dia(e.dataEntrada),
      sortida: dia(e.dataSortida),
      estat: e.estat,
      viatgers: e.viatgers.map((v) => ({
        id: v.huesped.id,
        nom: [v.huesped.nom, v.huesped.cognom1, v.huesped.cognom2].filter(Boolean).join(' '),
        telefon: v.huesped.telefon,
        document: v.huesped.numDocument,
        esTitular: v.esTitular,
      })),
      cobrat: e.cobraments
        .filter((c) => !(restringit && c.metode === 'ALTRES'))
        .reduce((a, c) => a + Number(c.import), 0),
      // Fiança (es torna en marxar) i dipòsit documentat (`esDiposit`), per separat.
      fiancaEnCustodia: !restringit && e.diposits.some((d) => !d.esDiposit),
      dipositEnCustodia: !restringit && e.diposits.some((d) => d.esDiposit),
    }));
}

export async function getLlistatEstades(restringit: boolean, o: OpcionsLlistat): Promise<FilaLlistat[]> {
  return construeixLlistat(await getTramsLlistat(restringit), o);
}
