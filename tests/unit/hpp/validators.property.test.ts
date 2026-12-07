/**
 * Propiedades de la validacion del cuerpo: todo cuerpo aceptado conserva su huella y cualquier dato
 * extra o identificador danado lo hace rechazar.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { huellaCanonica } from '../../../src/domain/hpp/canonical.js';
import { validarSincronizacionHpp } from '../../../src/http/validators/hpp.validators.js';
import { atencion, conClavesBarajadas } from '../../helpers/hpp-arbitraries.js';
import { NUM_RUNS } from '../../helpers/property.js';

const versionesBase = fc.constantFrom<string | null>(null, 'AAAAAAAAAAE=', 'AAAAAAAAB9A=');

describe('validarSincronizacionHpp (propiedades)', () => {
  it('todo cuerpo valido se acepta, y su huella no cambia al validarlo ni al pasar por JSON', () => {
    fc.assert(
      fc.property(atencion(), versionesBase, (entrada, versionBase) => {
        const cuerpo = { versionBase, atencion: entrada };
        const aceptado = validarSincronizacionHpp(JSON.parse(JSON.stringify(cuerpo)));

        expect(aceptado.versionBase).toBe(versionBase);
        expect(huellaCanonica(aceptado.atencion)).toBe(huellaCanonica(entrada));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('el orden de las claves del JSON recibido no cambia el resultado', () => {
    fc.assert(
      fc.property(atencion(), fc.integer({ min: 0, max: 1_000_000 }), (entrada, semilla) => {
        const barajado = conClavesBarajadas({ versionBase: null, atencion: entrada }, semilla);
        expect(huellaCanonica(validarSincronizacionHpp(barajado).atencion)).toBe(huellaCanonica(entrada));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('un campo adicional en cualquier objeto del cuerpo siempre lo hace rechazar', () => {
    fc.assert(
      fc.property(
        atencion(),
        fc.integer({ min: 0, max: 2 }),
        fc.string({ minLength: 1, maxLength: 12 }),
        (entrada, nivel, nombre) => {
          const cuerpo = structuredClone({ versionBase: null, atencion: entrada }) as {
            versionBase: null;
            atencion: { estados: object[]; eventos: { inicio: object }[] };
          } & Record<string, unknown>;
          const campo = `extra_${nombre}`;
          const destino =
            nivel === 0
              ? cuerpo
              : nivel === 1
                ? cuerpo.atencion
                : (cuerpo.atencion.eventos[0]?.inicio ?? cuerpo.atencion);
          Object.assign(destino, { [campo]: 'valor' });
          expect(() => validarSincronizacionHpp(cuerpo)).toThrow();
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('cambiar un solo caracter de un identificador por uno que no es hexadecimal lo hace rechazar', () => {
    fc.assert(
      fc.property(atencion(), fc.integer({ min: 0, max: 35 }), (entrada, posicion) => {
        const caracteres = [...entrada.episodioId];
        if (caracteres[posicion] === '-') {
          return;
        }
        caracteres[posicion] = 'g';
        const cuerpo = { versionBase: null, atencion: { ...entrada, episodioId: caracteres.join('') } };
        expect(() => validarSincronizacionHpp(cuerpo)).toThrow();
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
