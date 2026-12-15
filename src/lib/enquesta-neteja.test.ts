import { describe, expect, it } from 'vitest';
import { enviadaFaPoc, idiomaEnquesta, nomDePila, textEnquestaNeteja, urlEnquestaNeteja } from './enquesta-neteja';

describe('enquesta de neteja', () => {
  it('l’enllaç porta només el codi i l’idioma (per defecte, castellà)', () => {
    expect(urlEnquestaNeteja('K7x2abc', 'ca')).toBe('https://hostalcoll.com/neteja.html?c=K7x2abc&lang=ca');
    expect(urlEnquestaNeteja('K7x2abc', 'de')).toBe('https://hostalcoll.com/neteja.html?c=K7x2abc&lang=es');
    expect(idiomaEnquesta(null)).toBe('es');
  });

  it('saluda pel nom de pila, ben escrit', () => {
    expect(nomDePila('MARTA LUCIA')).toBe('Marta');
    expect(nomDePila('  joan ')).toBe('Joan');
    expect(nomDePila(null)).toBe('');
  });

  it('el text va en l’idioma de l’hoste i porta l’enllaç', () => {
    const u = 'https://hostalcoll.com/neteja.html?c=X&lang=ca';
    expect(textEnquestaNeteja('ca', 'MARTA', u)).toBe(
      `Hola, Marta! Avui hem netejat la teva habitació. Ens diries com l’has trobada? Només és un minut: ${u} Gràcies!`,
    );
    expect(textEnquestaNeteja('es', 'MARTA', u)).toContain('¡Hola, Marta! Hoy hemos limpiado tu habitación.');
    expect(textEnquestaNeteja('en', '', u)).toMatch(/^Hi! We cleaned your room today\./);
    expect(textEnquestaNeteja('fr', 'ana', u)).toContain('Bonjour Ana !');
  });

  it('avisa si n’hi has enviat una fa menys d’una setmana', () => {
    const ara = new Date('2026-12-15T12:00:00Z');
    expect(enviadaFaPoc('2026-12-10T12:00:00Z', ara)).toBe(true);
    expect(enviadaFaPoc('2026-12-07T12:00:00Z', ara)).toBe(false);
    expect(enviadaFaPoc(null, ara)).toBe(false);
  });
});
