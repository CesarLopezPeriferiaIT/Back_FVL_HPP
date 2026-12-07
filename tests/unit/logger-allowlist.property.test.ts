/**
 * Propiedades del registro con lista de permitidos: ningun campo fuera de la lista llega al
 * registro, los valores son simples y los textos no conservan correos ni tokens.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CAMPO_DESCARTADOS,
  CAMPOS_PERMITIDOS,
  CAMPOS_SOLO_DESARROLLO,
  depurarTexto,
  filtrarContexto,
} from '../../src/shared/logger.js';
import { NUM_RUNS } from '../helpers/property.js';

const PERMITIDOS = new Set(CAMPOS_PERMITIDOS);
const PATRON_CORREO = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

const valor = fc.oneof(
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.string(), { maxLength: 3 }),
  fc.record({ cuerpo: fc.string(), paciente: fc.string() }),
);

/** Nombres que pueden venir de cualquier parte del codigo: los permitidos, los de desarrollo y ruido. */
const nombreDeCampo = fc.oneof(
  fc.constantFrom(...CAMPOS_PERMITIDOS),
  fc.constantFrom(...CAMPOS_SOLO_DESARROLLO, 'authorization', 'password', 'token', 'email', 'paciente', 'body', 'timestamp', 'nivel', 'mensaje'),
  fc.string({ minLength: 1, maxLength: 12 }),
);

const contexto = fc
  .array(fc.tuple(nombreDeCampo, valor), { maxLength: 12 })
  .map((pares) => Object.fromEntries(pares) as Record<string, unknown>);

const correo = fc
  .tuple(
    fc.constantFrom('jorge.vidal', 'paciente_01', 'a+b', 'x'),
    fc.constantFrom('fvl.org.co', 'gmail.com', 'periferia-it.com'),
  )
  .map(([local, dominio]) => `${local}@${dominio}`);

const hexadecimal = fc
  .array(fc.constantFrom(...'0123456789abcdef'.split('')), { minLength: 10, maxLength: 30 })
  .map((digitos) => digitos.join(''));

const jwt = fc
  .tuple(hexadecimal, hexadecimal)
  .map(([a, b]) => `eyJ${a}abcde.${b}fghij.firmaxyz`);

describe('registro con lista de permitidos (propiedades)', () => {
  it('ningun campo fuera de la lista llega al registro y los valores son simples', () => {
    fc.assert(
      fc.property(contexto, (entrada) => {
        const salida = filtrarContexto(entrada, PERMITIDOS);

        for (const [campo, dato] of Object.entries(salida)) {
          if (campo === CAMPO_DESCARTADOS) {
            expect(typeof dato).toBe('number');
            continue;
          }
          expect(PERMITIDOS.has(campo)).toBe(true);
          expect(['string', 'number', 'boolean'].includes(typeof dato) || dato === null).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('descarta justo lo que no esta permitido o no es un valor simple y lo cuenta', () => {
    fc.assert(
      fc.property(contexto, (entrada) => {
        const salida = filtrarContexto(entrada, PERMITIDOS);
        const conservados = Object.keys(salida).filter((campo) => campo !== CAMPO_DESCARTADOS).length;
        const total = Object.keys(entrada).length;
        expect(conservados + ((salida[CAMPO_DESCARTADOS] as number | undefined) ?? 0)).toBe(total);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('un campo nuevo que nadie agrego a la lista nunca se registra', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), fc.string(), (sufijo, dato) => {
        // El prefijo garantiza que el nombre no esta en la lista.
        const campo = `zz_${sufijo}`;
        const salida = filtrarContexto({ [campo]: dato }, PERMITIDOS);
        expect(Object.keys(salida)).toEqual([CAMPO_DESCARTADOS]);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('los textos depurados no conservan correos ni tokens', () => {
    fc.assert(
      fc.property(fc.string(), correo, jwt, fc.string(), (antes, mail, token, despues) => {
        const texto = `${antes} ${mail} ${despues} ${token} Bearer ${token}`;
        const limpio = depurarTexto(texto, 10_000);
        expect(PATRON_CORREO.test(limpio)).toBe(false);
        expect(limpio).not.toContain(mail);
        expect(limpio).not.toContain(token);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('los textos nunca superan la longitud maxima', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 3000 }), fc.integer({ min: 1, max: 600 }), (texto, maximo) => {
        expect(depurarTexto(texto, maximo).length).toBeLessThanOrEqual(maximo + 3);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('los campos reservados del registro no se pueden falsificar desde el contexto', () => {
    fc.assert(
      fc.property(fc.string(), (dato) => {
        const salida = filtrarContexto({ timestamp: dato, nivel: dato, mensaje: dato }, PERMITIDOS);
        expect(salida['timestamp']).toBeUndefined();
        expect(salida['nivel']).toBeUndefined();
        expect(salida['mensaje']).toBeUndefined();
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
