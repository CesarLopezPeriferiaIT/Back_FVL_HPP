/**
 * Propiedades del cuerpo canonico y de la huella de la atencion HPP.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  fechaCanonica,
  huellaCanonica,
  jsonOrdenado,
  normalizarAtencion,
  serializarCanonico,
} from '../../../src/domain/hpp/canonical.js';
import type { AtencionDto, EventoDto } from '../../../src/domain/hpp/types.js';
import { atencion, barajar, conClavesBarajadas } from '../../helpers/hpp-arbitraries.js';
import { atencionDePrueba } from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

describe('fechaCanonica', () => {
  it('completa los decimales y reemplaza Z por +00:00', () => {
    expect(fechaCanonica('2026-12-03T15:42:10Z')).toBe('2026-12-03T15:42:10.000+00:00');
    expect(fechaCanonica('2026-12-03T15:42:10.5-05:00')).toBe('2026-12-03T15:42:10.500-05:00');
    expect(fechaCanonica('2026-12-03T15:42:10.123+02:00')).toBe('2026-12-03T15:42:10.123+02:00');
  });

  it.each(['2026-12-03', '2026-12-03T15:42:10', '2026-12-03 15:42:10Z', '', 'ayer'])(
    'rechaza %j',
    (valor: string) => {
      expect(() => fechaCanonica(valor)).toThrow(TypeError);
    },
  );
});

describe('jsonOrdenado', () => {
  it('ordena las claves alfabeticamente, sin espacios y omite los indefinidos', () => {
    expect(jsonOrdenado({ b: 1, a: { d: null, c: [2, { z: 1, y: 2 }] }, e: undefined })).toBe(
      '{"a":{"c":[2,{"y":2,"z":1}],"d":null},"b":1}',
    );
  });
});

describe('cuerpo canonico', () => {
  it('produce un texto estable y conocido para una atencion de ejemplo', () => {
    const texto = serializarCanonico(atencionDePrueba());
    expect(texto.startsWith('{"atencion":{"abiertoEn":"2026-12-03T15:42:10.123-05:00",')).toBe(true);
    expect(texto).not.toContain(' ');
    expect(texto).not.toContain('versionBase');
    expect(huellaCanonica(atencionDePrueba())).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ida y vuelta: interpretar el texto canonico devuelve la atencion normalizada', () => {
    fc.assert(
      fc.property(atencion(), (entrada) => {
        const vuelta = JSON.parse(serializarCanonico(entrada)) as { atencion: AtencionDto };
        expect(vuelta.atencion).toEqual(normalizarAtencion(entrada));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('normalizar es idempotente', () => {
    fc.assert(
      fc.property(atencion(), (entrada) => {
        const una = normalizarAtencion(entrada);
        expect(normalizarAtencion(una)).toEqual(una);
        expect(huellaCanonica(una)).toBe(huellaCanonica(entrada));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('no depende del orden de las claves ni del orden de las listas', () => {
    fc.assert(
      fc.property(atencion(), fc.integer({ min: 0, max: 1_000_000 }), (entrada, semilla) => {
        const barajada = conClavesBarajadas(
          {
            ...entrada,
            estados: barajar(entrada.estados, semilla),
            eventos: barajar(entrada.eventos, semilla + 1),
          },
          semilla,
        ) as AtencionDto;
        expect(huellaCanonica(barajada)).toBe(huellaCanonica(entrada));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('escrituras equivalentes de una fecha dan la misma huella', () => {
    const base = { ...atencionDePrueba(), abiertoEn: '2026-12-03T20:42:10Z' };
    const equivalente = { ...base, abiertoEn: '2026-12-03T20:42:10.000+00:00' };
    expect(huellaCanonica(equivalente)).toBe(huellaCanonica(base));
    expect(huellaCanonica({ ...base, abiertoEn: '2026-12-03T20:42:10.0Z' })).toBe(
      huellaCanonica(base),
    );
  });

  it('el desplazamiento horario forma parte de lo que se guarda: otro desplazamiento cambia la huella', () => {
    const base = { ...atencionDePrueba(), abiertoEn: '2026-12-03T20:42:10.000+00:00' };
    const otraZona = { ...base, abiertoEn: '2026-12-03T15:42:10.000-05:00' };
    expect(huellaCanonica(otraZona)).not.toBe(huellaCanonica(base));
  });

  it('la huella cambia ante cualquier cambio en un evento', () => {
    fc.assert(
      fc.property(atencion(), fc.integer({ min: 0, max: 5 }), (entrada, indice) => {
        const posicion = indice % entrada.eventos.length;
        const original = entrada.eventos[posicion];
        if (!original) {
          return;
        }
        // Cambio propio de cada clase: el detalle de inicio, el de la medicion, el de la activacion, el del contacto o el de la actuacion.
        const cambiarDetalle = (evento: EventoDto): EventoDto => {
          if (evento.clase === 'HPP_INICIO') {
            return {
              ...evento,
              inicio: {
                ...evento.inicio,
                complejidad: evento.inicio.complejidad === 'BAJA' ? 'MEDIANA_ALTA' : 'BAJA',
              },
            };
          }
          if (evento.clase === 'HPP_MEDICION') {
            return {
              ...evento,
              medicion: { ...evento.medicion, sangradoMl: evento.medicion.sangradoMl + 1 },
            };
          }
          if (evento.clase === 'CONTACTO') {
            return {
              ...evento,
              contacto: {
                motivo: evento.contacto.motivo === 'ESTADIO' ? 'CONFIRMACION_HPP' : 'ESTADIO',
              },
            };
          }
          if (evento.clase === 'ACTUACION') {
            return {
              ...evento,
              actuacion: { ...evento.actuacion, realizada: !evento.actuacion.realizada },
            };
          }
          return {
            ...evento,
            activacion: {
              ...evento.activacion,
              equipoDefinido: !evento.activacion.equipoDefinido,
            },
          };
        };
        const detalle = cambiarDetalle(original);
        const cambios: EventoDto[] = [
          detalle,
          { ...original, motivoCorreccion: 'cambio' },
          { ...original, parametroVersionId: original.parametroVersionId === null ? 'x' : null },
        ];
        for (const cambio of cambios) {
          const modificada: AtencionDto = {
            ...entrada,
            eventos: entrada.eventos.map((e, i) => (i === posicion ? cambio : e)),
          };
          expect(huellaCanonica(modificada)).not.toBe(huellaCanonica(entrada));
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('la huella cambia al agregar un evento o un estado', () => {
    const base = atencionDePrueba();
    const evento = atencionDePrueba({ n: 2 }).eventos[0];
    const estado = atencionDePrueba({ n: 2, cerrada: true }).estados[1];
    if (!evento || !estado) {
      throw new Error('Datos de prueba incompletos');
    }
    expect(huellaCanonica({ ...base, eventos: [...base.eventos, evento] })).not.toBe(
      huellaCanonica(base),
    );
    expect(huellaCanonica({ ...base, estados: [...base.estados, estado] })).not.toBe(
      huellaCanonica(base),
    );
  });
});
