/**
 * Pruebas de las utilidades criptograficas.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { LONGITUD_PREFIJO_LOG, prefijoDeClave, sha256 } from '../../src/shared/crypto.js';

describe('sha256', () => {
  it('produce el mismo hash para la misma entrada', () => {
    expect(sha256('clave')).toBe(sha256('clave'));
  });

  it('produce un hash de 64 caracteres hexadecimales', () => {
    expect(sha256('clave')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('produce hashes distintos para entradas distintas', () => {
    expect(sha256('clave')).not.toBe(sha256('otra-clave'));
  });
});

describe('prefijoDeClave', () => {
  it('expone solo los primeros ocho caracteres', () => {
    const clave = 'fvl_abcdefghijklmnop';
    expect(prefijoDeClave(clave)).toBe('fvl_abcd');
    expect(prefijoDeClave(clave)).toHaveLength(LONGITUD_PREFIJO_LOG);
  });
});
