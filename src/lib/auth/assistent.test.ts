import { describe, expect, it } from 'vitest';
import { esAssistent, esRutaMuse, nomOcupant, nomPilaMuse, rutaPermesaAssistent, titolMuse } from './assistent';

describe('compte de Muse (ASSISTENT)', () => {
  it('només pot obrir /muse i /api/muse', () => {
    for (const ok of ['/muse', '/muse/recordatoris', '/muse/calculadora', '/api/muse/recordatoris', '/api/muse/recordatoris/abc']) {
      expect(rutaPermesaAssistent(ok)).toBe(true);
    }
    for (const no of [
      '/', '/huespedes', '/huespedes/1', '/estancies/1', '/api/huespedes', '/api/documents/1', '/recordatoris',
      '/api/recordatoris', '/config', '/api/backup', '/musee', '/api/musex', '/assistent', '/api/assistent',
      '/muse/../huespedes', '/api/muse/..%2F..%2Fhuespedes', '/muse//x', '/llibre', '/api/estancies/1/fitxa-pdf',
    ]) {
      expect(rutaPermesaAssistent(no)).toBe(false);
    }
  });

  it('reconeix el rol i l’àrea', () => {
    expect(esAssistent({ role: 'ASSISTENT' })).toBe(true);
    expect(esAssistent({ role: 'ADMIN' })).toBe(false);
    expect(esAssistent(null)).toBe(false);
    expect(esRutaMuse('/muse/calculadora')).toBe(true);
    expect(esRutaMuse('/museu')).toBe(false);
  });

  it('nom de pila: només la primera paraula, mai el cognom', () => {
    expect(nomPilaMuse('DANIEL JOSÉ')).toBe('Daniel');
    expect(nomPilaMuse('  ànnA ')).toBe('Ànna');
    expect(nomPilaMuse('')).toBeNull();
    expect(nomPilaMuse(null)).toBeNull();
  });

  it('qui ocupa una habitació: complet, de pila o cap', () => {
    const h = { nom: 'DANIEL', cognom1: 'GARCIA' };
    expect(nomOcupant(h)).toBe('DANIEL GARCIA');
    expect(nomOcupant(h, 'pila')).toBe('Daniel');
    expect(nomOcupant(h, 'cap')).toBe('Ocupada');
    expect(nomOcupant(null, 'complet')).toBe('Ocupada');
  });

  it('títol que veu Muse', () => {
    expect(titolMuse('Cobrar el mes', '1', null)).toBe('Hab. 1 · Cobrar el mes');
    expect(titolMuse('Cobrar el mes', '1', 'Daniel')).toBe('Daniel · Hab. 1 · Cobrar el mes');
    expect(titolMuse('Revisar extintors', null, null)).toBe('Revisar extintors');
  });
});
