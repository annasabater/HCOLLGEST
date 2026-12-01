import { describe, it, expect } from 'vitest';
import { dataAmbDia, missatgePressupost, nomSalutacio, telefonWhatsApp } from './pressupost-whatsapp';

describe('dataAmbDia', () => {
  it('posa el dia de la setmana i el mes en cada idioma', () => {
    expect(dataAmbDia('2026-12-07', 'ca')).toBe('dilluns 7 de desembre');
    expect(dataAmbDia('2026-04-02', 'ca')).toBe('dijous 2 d’abril');
    expect(dataAmbDia('2026-12-07', 'es')).toBe('lunes 7 de diciembre');
    expect(dataAmbDia('2026-12-07', 'fr')).toBe('lundi 7 décembre');
    expect(dataAmbDia('2026-12-07', 'en')).toBe('Monday 7 December');
  });
});

describe('nomSalutacio', () => {
  it('agafa el primer nom i el posa en format propi', () => {
    expect(nomSalutacio('GEMA CORTES GARCIA')).toBe('Gema');
    expect(nomSalutacio('  ')).toBe('');
    expect(nomSalutacio(null)).toBe('');
  });
});

describe('missatgePressupost', () => {
  const base = {
    idioma: 'ca' as const,
    clientNom: 'GEMA CORTES GARCIA',
    entrada: '2026-12-07',
    sortida: '2026-12-14',
    signatura: 'Anna · Hostal Coll',
  };

  it('les dates a la frase, sense conceptes ni imports (van al PDF)', () => {
    const m = missatgePressupost(base);
    expect(m).toBe(
      [
        'Bones, Gema!',
        '',
        'T’envio el pressupost per a l’estada a l’Hostal Coll del dilluns 7 de desembre al dilluns 14 de desembre (7 nits).',
        '',
        'Qualsevol cosa, em dius. Gràcies!',
        'Anna · Hostal Coll',
      ].join('\n'),
    );
  });

  it('en castellà', () => {
    const m = missatgePressupost({ ...base, idioma: 'es' });
    expect(m).toContain('¡Hola, Gema!');
    expect(m).toContain('del lunes 7 de diciembre al lunes 14 de diciembre (7 noches).');
    expect(m).not.toContain('€');
  });

  it('sense dates ni nom', () => {
    const m = missatgePressupost({ ...base, clientNom: '', entrada: null, sortida: null, idioma: 'en' });
    expect(m.split('\n').slice(0, 4)).toEqual(['Hi!', '', 'Here is the quote for your stay at Hostal Coll.', '']);
  });
});

describe('telefonWhatsApp', () => {
  it('normalitza el número per a wa.me', () => {
    expect(telefonWhatsApp('+34 612 345 678')).toBe('34612345678');
    expect(telefonWhatsApp('612345678')).toBe('34612345678');
    expect(telefonWhatsApp('0033 6 12 34 56 78')).toBe('33612345678');
    expect(telefonWhatsApp('+44 7700 900123')).toBe('447700900123');
    expect(telefonWhatsApp('123')).toBe('');
    expect(telefonWhatsApp(null)).toBe('');
  });
});
