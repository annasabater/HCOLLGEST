import { describe, expect, it } from 'vitest';
import { construeixLlistat, csvLlistat, opcionsDeParams, type TramLlistat } from './llistat-estades';

const t = (p: Partial<TramLlistat> & { id: string }): TramLlistat => ({
  origenId: null,
  numContracte: null,
  habitacio: '1',
  entrada: '2026-11-01',
  sortida: '2026-12-01',
  estat: 'EN_CURS',
  viatgers: [{ id: `h-${p.id}`, nom: `CLIENT ${p.id.toUpperCase()}`, telefon: null, document: null, esTitular: true }],
  cobrat: 0,
  fiancaEnCustodia: false,
  ...p,
});
const avui = '2026-12-12';

describe('construeixLlistat', () => {
  it('per defecte, una fila per estada com a Estades (cada ampliació a part, amb el seu número i estat)', () => {
    const r = construeixLlistat([
      t({ id: 'a', numContracte: '26011', entrada: '2026-11-17', sortida: '2026-12-17' }),
      t({ id: 'b', origenId: 'a', numContracte: '26011_1', entrada: '2026-12-17', sortida: '2027-01-17' }),
      t({ id: 'r', estat: 'RESERVA', entrada: '2026-12-01', sortida: '2026-12-31' }), // desada com a reserva
    ], { avui });
    expect(r.map((f) => [f.clau, f.numero, f.estat, f.nits])).toEqual([
      ['b', '26011_1', 'RESERVA', 31],
      ['r', null, 'RESERVA', 30],
      ['a', '26011', 'EN_CURS', 30],
    ]);
  });

  it('ajunta les ampliacions en un sol contracte (primera entrada, última sortida, nits de tots)', () => {
    const r = construeixLlistat([
      t({ id: 'a', numContracte: '26011', entrada: '2026-11-17', sortida: '2026-12-17', cobrat: 500 }),
      t({ id: 'b', origenId: 'a', numContracte: '26011_1', entrada: '2026-12-17', sortida: '2027-01-17', cobrat: 300 }),
    ], { avui, agrupar: true });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ clau: 'a', numero: '26011', entrada: '2026-11-17', sortida: '2027-01-17', nits: 61, cobrat: 800, estat: 'EN_CURS' });
  });

  it('estat com a Estades: reserva, en curs, amb fiança, finalitzada', () => {
    const r = construeixLlistat([
      t({ id: 'r', entrada: '2026-12-20', sortida: '2027-01-20' }),
      t({ id: 'c', entrada: '2026-12-01', sortida: '2026-12-20' }),
      t({ id: 'f', entrada: '2026-12-03', sortida: '2026-12-18', fiancaEnCustodia: true }),
      t({ id: 'x', entrada: '2026-07-29', sortida: '2026-09-02' }),
      t({ id: 's', entrada: '2026-12-01', sortida: '2026-12-12' }), // surt avui → finalitzada (com a Estades)
    ], { avui });
    const e = Object.fromEntries(r.map((f) => [f.clau, f.estat]));
    expect(e).toEqual({ r: 'RESERVA', c: 'EN_CURS', f: 'FIANCA', x: 'FINALITZADA', s: 'FINALITZADA' });
  });

  it('període: només les que s’hi solapen; sense període, totes', () => {
    const trams = [
      t({ id: 'jul', entrada: '2026-07-01', sortida: '2026-07-20' }),
      t({ id: 'set', entrada: '2026-08-25', sortida: '2026-09-05' }),
      t({ id: 'nov', entrada: '2026-11-01', sortida: '2026-11-10' }),
    ];
    expect(construeixLlistat(trams, { avui, desde: '2026-09-01', fins: '2026-09-30' }).map((f) => f.clau)).toEqual(['set']);
    expect(construeixLlistat(trams, { avui })).toHaveLength(3);
  });

  it('filtre «Quines»: la fiança compta com a «En curs»; cancel·lades fora per defecte', () => {
    const trams = [
      t({ id: 'f', entrada: '2026-12-03', sortida: '2026-12-18', fiancaEnCustodia: true }),
      t({ id: 'k', estat: 'CANCELLADA' }),
      t({ id: 'x', entrada: '2026-07-01', sortida: '2026-07-20' }),
    ];
    expect(construeixLlistat(trams, { avui }).map((f) => f.clau).sort()).toEqual(['f', 'x']);
    expect(construeixLlistat(trams, { avui, estats: ['EN_CURS'] }).map((f) => f.clau)).toEqual(['f']);
    expect(construeixLlistat(trams, { avui, estats: ['CANCELLADA'] }).map((f) => f.clau)).toEqual(['k']);
  });

  it('dipòsit (turquesa) ≠ fiança (taronja); si en té de les dues, mana la fiança', () => {
    const r = construeixLlistat([
      t({ id: 'd', entrada: '2026-12-03', sortida: '2026-12-20', dipositEnCustodia: true }),
      t({ id: 'f', entrada: '2026-12-03', sortida: '2026-12-20', fiancaEnCustodia: true }),
      t({ id: 'df', entrada: '2026-12-03', sortida: '2026-12-20', fiancaEnCustodia: true, dipositEnCustodia: true }),
      t({ id: 'x', entrada: '2026-07-01', sortida: '2026-07-20', dipositEnCustodia: true }),
    ], { avui, estats: ['EN_CURS', 'FINALITZADA'] });
    expect(Object.fromEntries(r.map((f) => [f.clau, f.estat]))).toEqual({ d: 'DIPOSIT', f: 'FIANCA', df: 'FIANCA', x: 'FINALITZADA' });
  });

  it('el dipòsit guardat val per a tota l’estada: l’ampliació també surt amb dipòsit', () => {
    const r = construeixLlistat([
      t({ id: 'g', entrada: '2026-11-20', sortida: '2026-12-05', dipositEnCustodia: true }),
      t({ id: 'g1', origenId: 'g', entrada: '2026-12-05', sortida: '2026-12-20' }),
    ], { avui, estats: ['EN_CURS', 'FINALITZADA'] });
    expect(Object.fromEntries(r.map((f) => [f.clau, f.estat]))).toEqual({ g: 'FINALITZADA', g1: 'DIPOSIT' });
  });

  it('la fiança és la del tram d’ara, no la d’un tram anterior', () => {
    const r = construeixLlistat([
      t({ id: 'a', entrada: '2026-10-14', sortida: '2026-11-14', fiancaEnCustodia: true }),
      t({ id: 'b', origenId: 'a', entrada: '2026-11-14', sortida: '2026-12-14' }),
      t({ id: 'c', origenId: 'b', entrada: '2026-12-14', sortida: '2027-01-14' }),
      // Al revés: el tram d'ara té fiança i l'ampliació que encara no ha començat no.
      t({ id: 'g', entrada: '2026-12-03', sortida: '2026-12-14', fiancaEnCustodia: true }),
      t({ id: 'g1', origenId: 'g', entrada: '2026-12-14', sortida: '2026-12-18' }),
    ], { avui, agrupar: true });
    expect(r.find((f) => f.clau === 'a')!.estat).toBe('EN_CURS');
    expect(r.find((f) => f.clau === 'g')!.estat).toBe('FIANCA');
  });

  it('una ampliació cancel·lada no allarga el contracte', () => {
    const r = construeixLlistat([
      t({ id: 'a', entrada: '2026-11-01', sortida: '2026-12-01' }),
      t({ id: 'b', origenId: 'a', entrada: '2026-12-01', sortida: '2027-01-01', estat: 'CANCELLADA' }),
    ], { avui, agrupar: true });
    expect(r[0]).toMatchObject({ sortida: '2026-12-01', nits: 30, estat: 'FINALITZADA' });
  });

  it('tots els clients, sense repetir, el titular primer', () => {
    const r = construeixLlistat([
      t({ id: 'a', viatgers: [{ id: 'h2', nom: 'B', telefon: null, document: null, esTitular: false }, { id: 'h1', nom: 'A', telefon: '600', document: null, esTitular: true }] }),
      t({ id: 'b', origenId: 'a', entrada: '2026-12-01', sortida: '2026-12-20', viatgers: [{ id: 'h1', nom: 'A', telefon: null, document: 'X1', esTitular: true }] }),
    ], { avui, agrupar: true });
    expect(r[0]!.persones).toEqual([
      { id: 'h1', nom: 'A', telefon: '600', document: 'X1' },
      { id: 'h2', nom: 'B', telefon: null, document: null },
    ]);
  });

  it('ordres i claus triades', () => {
    const trams = [
      t({ id: 'a', numContracte: '26002', habitacio: '5', entrada: '2026-06-01', sortida: '2026-06-10', viatgers: [{ id: 'z', nom: 'ZOE', telefon: null, document: null, esTitular: true }] }),
      t({ id: 'b', numContracte: null, habitacio: '2', entrada: '2026-08-01', sortida: '2026-08-10', viatgers: [{ id: 'y', nom: 'ANNA', telefon: null, document: null, esTitular: true }] }),
      t({ id: 'c', numContracte: '26010', habitacio: '10', entrada: '2026-07-01', sortida: '2026-07-10', viatgers: [{ id: 'x', nom: 'MARC', telefon: null, document: null, esTitular: true }] }),
    ];
    expect(construeixLlistat(trams, { avui }).map((f) => f.clau)).toEqual(['b', 'c', 'a']);
    expect(construeixLlistat(trams, { avui, ordre: 'contracte' }).map((f) => f.clau)).toEqual(['c', 'a', 'b']);
    expect(construeixLlistat(trams, { avui, ordre: 'habitacio' }).map((f) => f.clau)).toEqual(['b', 'a', 'c']);
    expect(construeixLlistat(trams, { avui, ordre: 'nom' }).map((f) => f.clau)).toEqual(['b', 'c', 'a']);
    expect(construeixLlistat(trams, { avui, claus: ['a', 'c'] }).map((f) => f.clau)).toEqual(['c', 'a']);
    expect(construeixLlistat(trams, { avui, excloses: ['b'] }).map((f) => f.clau)).toEqual(['c', 'a']);
  });
});

describe('opcionsDeParams', () => {
  it('llegeix la URL i descarta el que no és vàlid', () => {
    const o = opcionsDeParams(new URLSearchParams('desde=2026-01-01&fins=2025-01-01&estats=EN_CURS,XX&ordre=nom&treure=a,b'), avui);
    expect(o).toMatchObject({ desde: '2026-01-01', fins: '2026-01-01', estats: ['EN_CURS'], ordre: 'nom', excloses: ['a', 'b'], buit: false, agrupar: false });
    expect(opcionsDeParams(new URLSearchParams('agrupa=1'), avui).agrupar).toBe(true);
    expect(opcionsDeParams(new URLSearchParams('contractes=-'), avui)).toMatchObject({ desde: null, fins: null, estats: undefined, buit: true, claus: undefined });
  });
});

describe('csvLlistat', () => {
  it('columnes opcionals i format', () => {
    const files = construeixLlistat([t({ id: 'a', numContracte: '26001', cobrat: 1234.5, fiancaEnCustodia: true, entrada: '2026-12-01', sortida: '2026-12-20' })], { avui });
    const csv = csvLlistat(files, { imports: true }, (s) => s.toLowerCase());
    expect(csv.split('\r\n')).toEqual([
      '"Habitació";"Contracte";"Clients";"Entrada";"Sortida";"Nits";"Estat";"Cobrat"',
      '"1";"26001";"client a";"01/12/2026";"20/12/2026";"19";"En curs (fiança)";"1234,50"',
    ]);
  });
});
