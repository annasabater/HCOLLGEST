import { describe, expect, it } from 'vitest';
import { ambDipositsCadena, colorEstada, estatClient, estatEfectiu, toEstada, type EstadaPerEstat } from './estat-estada';

const now = new Date('2026-12-13T10:00:00Z');
const e = (p: Partial<EstadaPerEstat>): EstadaPerEstat => ({
  estat: 'EN_CURS',
  dataEntrada: new Date('2026-12-03T00:00:00Z'),
  dataSortida: new Date('2026-12-14T00:00:00Z'),
  diposits: [],
  ...p,
});

describe('estat d’una estada', () => {
  it('color: verd, turquesa (dipòsit), taronja (fiança, mana), vermell', () => {
    expect(colorEstada(e({}), now)).toBe('verd');
    expect(colorEstada(e({ diposits: [{ esDiposit: true }] }), now)).toBe('turquesa');
    expect(colorEstada(e({ diposits: [{ esDiposit: false }] }), now)).toBe('taronja');
    expect(colorEstada(e({ diposits: [{ esDiposit: true }, { esDiposit: false }] }), now)).toBe('taronja');
    expect(colorEstada(e({ dataSortida: new Date('2026-12-13T00:00:00Z') }), now)).toBe('vermell');
  });

  it('estat efectiu i to de l’etiqueta', () => {
    expect(estatEfectiu(e({ dataSortida: new Date('2026-12-10T00:00:00Z') }), now)).toBe('FINALITZADA');
    expect(estatEfectiu(e({ dataEntrada: new Date('2026-12-14T00:00:00Z') }), now)).toBe('RESERVA');
    expect(toEstada('RESERVA', 'vermell')).toBe('info');
    expect(toEstada('EN_CURS', 'turquesa')).toBe('custodia');
    expect(toEstada('FINALITZADA', 'vermell')).toBe('danger');
  });
});

describe('estatClient', () => {
  it('dipòsit ≠ fiança', () => {
    expect(estatClient([])).toBe('fora');
    expect(estatClient([{ diposits: [{ esDiposit: true, estat: 'EN_CUSTODIA' }], teCobraments: true }])).toBe('turquesa');
    expect(estatClient([{ diposits: [{ esDiposit: false, estat: 'EN_CUSTODIA' }], teCobraments: true }])).toBe('mixt');
    expect(estatClient([{ diposits: [{ esDiposit: false, estat: 'EN_CUSTODIA' }], teCobraments: false }])).toBe('taronja');
    expect(estatClient([{ diposits: [{ esDiposit: true, estat: 'TORNAT' }], teCobraments: true }])).toBe('verd');
  });

  it('el dipòsit de l’estada original val per a l’ampliació (Gema)', () => {
    const ampliacio = {
      diposits: [] as { esDiposit: boolean; estat: string }[],
      origen: { diposits: [{ esDiposit: true, estat: 'EN_CUSTODIA' }], ampliacions: [{ diposits: [] }] },
    };
    expect(estatClient([{ diposits: ambDipositsCadena(ampliacio), teCobraments: true }])).toBe('turquesa');
    expect(colorEstada(e({ diposits: ambDipositsCadena(ampliacio) }), now)).toBe('turquesa');
    expect(ambDipositsCadena({ diposits: [{ esDiposit: false }] })).toEqual([{ esDiposit: false }]);
  });
});
