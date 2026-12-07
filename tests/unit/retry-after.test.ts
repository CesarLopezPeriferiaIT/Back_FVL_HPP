/**
 * Pruebas del calculo de Retry-After.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { crearRetryAfter } from '../../src/shared/retry-after.js';
import { NUM_RUNS } from '../helpers/property.js';

describe('Retry-After', () => {
  it('con azar 0 es la base y con azar casi 1 es base + maximo', () => {
    expect(crearRetryAfter({ baseSegundos: 30, azarMaximoSegundos: 10, aleatorio: () => 0 })()).toBe(30);
    expect(crearRetryAfter({ baseSegundos: 30, azarMaximoSegundos: 10, aleatorio: () => 0.999999 })()).toBe(40);
  });

  it('sin azar maximo siempre es la base', () => {
    expect(crearRetryAfter({ baseSegundos: 15, azarMaximoSegundos: 0, aleatorio: () => 0.9 })()).toBe(15);
  });

  it('siempre es un entero entre la base y la base mas el azar maximo', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 120 }),
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: 0, max: 999_999 }),
        (base, azarMaximo, millonesimas) => {
          const valor = crearRetryAfter({
            baseSegundos: base,
            azarMaximoSegundos: azarMaximo,
            aleatorio: () => millonesimas / 1_000_000,
          })();
          expect(Number.isInteger(valor)).toBe(true);
          expect(valor).toBeGreaterThanOrEqual(base);
          expect(valor).toBeLessThanOrEqual(base + azarMaximo);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
