import { describe, it, expect } from 'vitest';
import { ambVersio, versioDe } from './pressupost-versio';

const p = {
  numero: '00007',
  linies: [{ descripcio: 'Individual · 7 nits', import: 273.64 }],
  liniesDetall: [{ descripcio: 'Individual · 7 nits', import: 254.55 }, { descripcio: 'Suplement · 3 €/nit × 7 nits', import: 19.09 }],
  base: 273.64, iva: 27.36, total: 301,
  baseDetall: 273.64, ivaDetall: 27.36, totalDetall: 301,
};

describe('ambVersio', () => {
  it('client: tal qual', () => {
    expect(ambVersio(p, 'client')).toBe(p);
  });
  it('detall: les línies i els totals del detall, la resta igual', () => {
    const d = ambVersio({ ...p, total: 280 }, 'detall');
    expect(d.linies).toHaveLength(2);
    expect(d.total).toBe(301);
    expect(d.numero).toBe('00007');
  });
});

describe('versioDe', () => {
  it('per defecte, el del client', () => {
    expect(versioDe(null)).toBe('client');
    expect(versioDe('x')).toBe('client');
    expect(versioDe('detall')).toBe('detall');
  });
});
