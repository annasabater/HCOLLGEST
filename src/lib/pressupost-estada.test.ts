import { describe, it, expect } from 'vitest';
import { etiquetaEstada, dataDeCerca } from './pressupost-estada';

describe('dataDeCerca', () => {
  const avui = new Date('2026-12-01T10:00:00Z');
  it('dates en diversos formats', () => {
    expect(dataDeCerca('15/12', avui)).toBe('2026-12-15');
    expect(dataDeCerca(' 5/1/2027 ', avui)).toBe('2027-01-05');
    expect(dataDeCerca('15-12-26', avui)).toBe('2026-12-15');
    expect(dataDeCerca('15.12.2026', avui)).toBe('2026-12-15');
  });
  it('no és una data', () => {
    expect(dataDeCerca('Adnan', avui)).toBeNull();
    expect(dataDeCerca('26012', avui)).toBeNull();
    expect(dataDeCerca('31/02', avui)).toBeNull();
    expect(dataDeCerca('12/13', avui)).toBeNull();
  });
});

describe('etiquetaEstada', () => {
  const base = { numContracte: '26012', anyContracte: 2026, esBorrany: false, estat: 'EN_CURS' };

  it('número + nom del titular (en majúscules → nom propi)', () => {
    expect(etiquetaEstada(base, { nom: 'ADNAN', cognom1: 'BESIC' })).toBe('Contracte 26012/2026 · Adnan Besic');
  });

  it('sense número, reserva i esborrany', () => {
    expect(etiquetaEstada({ ...base, numContracte: '', estat: 'RESERVA', esBorrany: true }, { nom: 'Nina', cognom1: 'Mokra' }))
      .toBe('Sense número · Nina Mokra (reserva, esborrany)');
  });

  it('sense titular', () => {
    expect(etiquetaEstada({ ...base, numContracte: ' ' }, null)).toBe('Sense número');
  });
});
