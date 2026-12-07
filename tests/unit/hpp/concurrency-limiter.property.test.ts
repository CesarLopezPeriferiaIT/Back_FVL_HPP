/**
 * Propiedades del limitador de concurrencia: nunca hay mas peticiones en curso que el maximo, se
 * aceptan exactamente las que caben entre plazas y cola, y cada rechazo trae un Retry-After valido.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { crearLimitadorDeConcurrencia } from '../../../src/http/middlewares/concurrency-limiter.js';
import { crearPeticionFalsa, crearRespuestaFalsa } from '../../helpers/http-doubles.js';
import { NUM_RUNS } from '../../helpers/property.js';
import { opciones } from '../../helpers/limitador.js';

describe('limitador de concurrencia (propiedades)', () => {
  it('con N peticiones simultaneas: min(N, M) en curso, min(resto, Q) en cola y el resto rechazado con Retry-After valido', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: 0, max: 30 }),
        (peticiones, maxEnCurso, maxCola, base, jitter) => {
          let azar = 0;
          const limitador = crearLimitadorDeConcurrencia(
            opciones({
              maxEnCurso,
              maxCola,
              retryAfterBaseSeconds: base,
              retryAfterJitterSeconds: jitter,
              // Recorre el rango del azar: 0, 0.13, 0.26...
              aleatorio: () => (azar++ % 8) / 8,
            }),
          );
          const respuestas = Array.from({ length: peticiones }, () => crearRespuestaFalsa());
          let iniciadas = 0;
          for (const respuesta of respuestas) {
            limitador.middleware(crearPeticionFalsa(), respuesta.respuesta, () => {
              iniciadas += 1;
            });
          }

          const enCurso = Math.min(peticiones, maxEnCurso);
          const enCola = Math.min(Math.max(peticiones - maxEnCurso, 0), maxCola);
          const rechazadas = peticiones - enCurso - enCola;
          expect(iniciadas).toBe(enCurso);
          expect(limitador.estado()).toEqual({ enCurso, enCola });
          const conRechazo = respuestas.filter((r) => r.estado() === 503);
          expect(conRechazo).toHaveLength(rechazadas);
          for (const rechazo of conRechazo) {
            const segundos = Number(rechazo.cabeceras()['retry-after']);
            expect(Number.isInteger(segundos)).toBe(true);
            expect(segundos).toBeGreaterThanOrEqual(base);
            expect(segundos).toBeLessThanOrEqual(base + jitter);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('al ir terminando las peticiones nunca hay mas del maximo en curso y todas las encoladas terminan por pasar', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 30 }),
        (peticiones, maxEnCurso, maxCola) => {
          const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso, maxCola }));
          const respuestas = Array.from({ length: peticiones }, () => crearRespuestaFalsa());
          const iniciadas: number[] = [];
          respuestas.forEach((respuesta, indice) => {
            limitador.middleware(crearPeticionFalsa(), respuesta.respuesta, () => {
              iniciadas.push(indice);
            });
          });
          const aceptadas = peticiones - respuestas.filter((r) => r.estado() === 503).length;

          const terminadas = new Set<number>();
          while (terminadas.size < aceptadas) {
            expect(limitador.estado().enCurso).toBeLessThanOrEqual(maxEnCurso);
            const siguiente = iniciadas.find((indice) => !terminadas.has(indice));
            if (siguiente === undefined) {
              throw new Error('Quedo una peticion aceptada sin iniciar');
            }
            terminadas.add(siguiente);
            respuestas[siguiente]?.terminar();
          }

          expect(iniciadas).toHaveLength(aceptadas);
          expect(limitador.estado()).toEqual({ enCurso: 0, enCola: 0 });
          // Se atiende en orden de llegada.
          expect(iniciadas).toEqual([...iniciadas].sort((a, b) => a - b));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
