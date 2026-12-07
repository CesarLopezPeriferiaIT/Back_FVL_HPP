/**
 * Cuerpo canonico con mediciones (UoW-HU-03): el evento de medicion se normaliza con solo las
 * claves del contrato, la huella cambia con cualquier dato de la medicion y no con el orden de las
 * claves, y los eventos de inicio conservan exactamente la forma de la version 2 del contrato.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  huellaCanonica,
  normalizarAtencion,
  normalizarEvento,
  serializarCanonico,
} from '../../../src/domain/hpp/canonical.js';
import type { AtencionDto, MedicionDto } from '../../../src/domain/hpp/types.js';
import { atencion, medicion } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conMedicion,
  eventoMedicionDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

const CLAVES_DE_MEDICION = [
  'colapsoCoagulopatia',
  'fc',
  'hemoglobinaEstado',
  'hemoglobinaGdl',
  'llenadoCapilar',
  'metodo',
  'perfusion',
  'sangradoMl',
  'sensorio',
  'tad',
  'tas',
  'temperaturaC',
  'tiempoSangrado',
  'tonoAnormal',
  'versionReglas',
];

describe('normalizarEvento de una medicion', () => {
  it('conserva solo las claves del contrato y la fecha en forma canonica', () => {
    const conSobrante = {
      ...eventoMedicionDePrueba(1, 50),
      sucedidoEn: '2026-12-03T20:50:00Z',
      sobrante: 'x',
      medicion: { ...eventoMedicionDePrueba().medicion, ic: 1.1 },
    };
    const normal = normalizarEvento(conSobrante);
    expect(Object.keys(normal).sort()).toEqual(
      [
        'clase',
        'contenidoVersionId',
        'corrigeEventoId',
        'id',
        'medicion',
        'motivoCorreccion',
        'parametroVersionId',
        'sucedidoEn',
      ].sort(),
    );
    expect(normal.clase === 'HPP_MEDICION' && Object.keys(normal.medicion).sort()).toEqual(
      CLAVES_DE_MEDICION,
    );
    expect(normal.sucedidoEn).toBe('2026-12-03T20:50:00.000+00:00');
  });

  it('es idempotente: normalizar dos veces da lo mismo que una', () => {
    fc.assert(
      fc.property(atencion(), (entrada) => {
        const una = normalizarAtencion(entrada);
        expect(normalizarAtencion(una)).toEqual(una);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('los eventos de inicio mantienen la forma de la version 2 (sin claves de medicion)', () => {
    const [inicio] = normalizarAtencion(atencionDePrueba()).eventos;
    expect(inicio && Object.keys(inicio).sort()).toEqual(
      [
        'clase',
        'contenidoVersionId',
        'corrigeEventoId',
        'id',
        'inicio',
        'motivoCorreccion',
        'parametroVersionId',
        'sucedidoEn',
      ].sort(),
    );
  });
});

describe('huella con mediciones', () => {
  const base = (): AtencionDto => conMedicion(atencionDePrueba());

  it('es hexadecimal de 64 caracteres y estable', () => {
    expect(huellaCanonica(base())).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaCanonica(base())).toBe(huellaCanonica(base()));
  });

  it('agregar una medicion cambia la huella', () => {
    expect(huellaCanonica(base())).not.toBe(huellaCanonica(atencionDePrueba()));
  });

  it.each([
    ['sangradoMl', { sangradoMl: 601 }],
    ['tas', { tas: 101 }],
    ['tad', { tad: 61 }],
    ['fc', { fc: 111 }],
    ['temperaturaC', { temperaturaC: 36.6 }],
    ['hemoglobinaGdl', { hemoglobinaGdl: 9.6 }],
    ['hemoglobinaEstado', { hemoglobinaEstado: 'NO_DISPONIBLE' as const }],
    ['metodo', { metodo: 'PESO_COMPRESAS' as const }],
    ['tonoAnormal', { tonoAnormal: true }],
    ['un opcional que pasa a null', { sensorio: null }],
    ['versionReglas', { versionReglas: 'HPP-PARAM-2027-01-01' }],
  ])('cambiar %s cambia la huella', (_nombre, cambio) => {
    expect(huellaCanonica(conMedicion(atencionDePrueba(), 1, 50, cambio))).not.toBe(
      huellaCanonica(base()),
    );
  });

  it('el orden de las claves de la medicion no cambia la huella', () => {
    fc.assert(
      fc.property(medicion(), (datos) => {
        const alReves = Object.fromEntries(
          Object.entries(datos).reverse(),
        ) as unknown as MedicionDto;
        const a = conMedicion(atencionDePrueba(), 1, 50, datos);
        const b = conMedicion(atencionDePrueba(), 1, 50, alReves);
        expect(huellaCanonica(b)).toBe(huellaCanonica(a));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('el orden de la lista de eventos no cambia la huella', () => {
    const una = base();
    const alReves: AtencionDto = { ...una, eventos: [...una.eventos].reverse() };
    expect(huellaCanonica(alReves)).toBe(huellaCanonica(una));
  });

  it('el texto canonico escribe los decimales como la app (36.5 y no 36.50)', () => {
    const texto = serializarCanonico(base());
    expect(texto).toContain('"temperaturaC":36.5,');
    expect(texto).toContain('"hemoglobinaGdl":9.5,');
    expect(texto).toContain('"sangradoMl":600,');
    expect(texto).not.toMatch(/\d\.0[,}]/);
  });

  it('un valor entero se escribe sin decimales aunque sea decimal con .0 (37 y no 37.0)', () => {
    const texto = serializarCanonico(
      conMedicion(atencionDePrueba(), 1, 50, { temperaturaC: 37, hemoglobinaGdl: 10 }),
    );
    expect(texto).toContain('"temperaturaC":37,');
    expect(texto).toContain('"hemoglobinaGdl":10,');
  });
});
