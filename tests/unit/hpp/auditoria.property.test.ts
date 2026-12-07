/**
 * Propiedades de la auditoria de cambios de datos criticos (UoW-HU-02, E-07):
 *
 * - P20: repetir el historial de auditoria desde el valor vacio reproduce el valor vigente (CA-E07.7).
 * - P24: el cuerpo canonico con eventos y auditoria es determinista, y normalizar es idempotente.
 * - P25: el servidor agrega el mismo conjunto de auditoria sin importar el orden de la lista.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc, { type Arbitrary } from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  huellaCanonica,
  normalizarAtencion,
  serializarCanonico,
} from '../../../src/domain/hpp/canonical.js';
import { createHppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type { AtencionDto, ResultadoSincronizacion } from '../../../src/domain/hpp/types.js';
import {
  atencion,
  barajar,
  conClavesBarajadas,
  fechaNacimiento,
  pesoKg,
} from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conDatosBasicos,
  crearBancoHpp,
  datosVigentes,
  fotografia,
  solicitudDePrueba,
  type DatosBasicosDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

const versionDe = (resultado: ResultadoSincronizacion): string => {
  if (resultado.tipo === 'conflicto') {
    throw new Error('Se esperaba una escritura aplicada');
  }
  return resultado.version;
};

const datosBasicos = (): Arbitrary<DatosBasicosDePrueba> =>
  fc.record({
    nacimientoFecha: fc.option(fechaNacimiento(), { nil: null }),
    pesoKg: fc.option(pesoKg(), { nil: null }),
  });

describe('P20 · repetir la auditoria reproduce el valor vigente', () => {
  it('para cualquier secuencia de guardados, el historial desde vacio termina en el valor de la ultima correccion', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(datosBasicos(), { minLength: 1, maxLength: 6 }), async (pasos) => {
        const banco = crearBancoHpp();
        const servicio = createHppSyncService({ unidad: banco.unidad });
        let actual: AtencionDto = atencionDePrueba();
        let version = versionDe(await servicio.sincronizar(solicitudDePrueba(actual, { clave: 1 })));

        pasos.forEach((datos) => {
          // La app no guarda si nada cambia: se salta el paso igual que ella.
          const vigente = datosVigentes(actual);
          if (
            vigente.nacimientoFecha === datos.nacimientoFecha &&
            vigente.pesoKg === datos.pesoKg
          ) {
            return;
          }
          actual = conDatosBasicos(actual, datos, actual.eventos.length + 1, 10 + actual.eventos.length);
        });
        // Cada guardado es un envio con la version del anterior; aqui se envia el estado final por pasos.
        let enviada: AtencionDto = atencionDePrueba();
        let clave = 2;
        for (const evento of actual.eventos.slice(1)) {
          const auditoria = actual.auditoria.filter((a) => a.eventoId === evento.id);
          enviada = {
            ...enviada,
            pasoActual: actual.pasoActual,
            eventos: [...enviada.eventos, evento],
            auditoria: [...enviada.auditoria, ...auditoria],
          };
          version = versionDe(
            await servicio.sincronizar(solicitudDePrueba(enviada, { clave, versionBase: version })),
          );
          clave += 1;
        }

        const historial = [...banco.datos().auditorias.values()].sort(
          (a, b) => Date.parse(a.ocurridoEn) - Date.parse(b.ocurridoEn) || (a.id < b.id ? -1 : 1),
        );
        const valores: Record<string, string | null> = { NACIMIENTO_FECHA: null, PESO_KG: null };
        for (const registro of historial) {
          // Cada registro parte del valor que dejo el anterior: la cadena no tiene huecos.
          expect(registro.valorAnterior).toBe(valores[registro.campo]);
          valores[registro.campo] = registro.valorNuevo;
        }
        const vigente = datosVigentes(actual);
        expect(valores['NACIMIENTO_FECHA']).toBe(vigente.nacimientoFecha);
        expect(valores['PESO_KG']).toBe(vigente.pesoKg === null ? null : vigente.pesoKg.toFixed(1));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('P24 · cuerpo canonico con auditoria', () => {
  it('la huella no depende del orden de las claves ni del orden de las listas', () => {
    fc.assert(
      fc.property(atencion(), fc.integer({ min: 1, max: 1_000_000 }), (entrada, semilla) => {
        const barajada = conClavesBarajadas(
          {
            ...entrada,
            auditoria: barajar(entrada.auditoria, semilla),
            eventos: barajar(entrada.eventos, semilla + 1),
          },
          semilla,
        ) as AtencionDto;
        expect(huellaCanonica(barajada)).toBe(huellaCanonica(entrada));
        expect(serializarCanonico(barajada)).toBe(serializarCanonico(entrada));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('normalizar es idempotente', () => {
    fc.assert(
      fc.property(atencion(), (entrada) => {
        const una = normalizarAtencion(entrada);
        expect(normalizarAtencion(una)).toEqual(una);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('la huella cambia ante cualquier cambio en un registro de auditoria', () => {
    fc.assert(
      fc.property(atencion(), fc.nat({ max: 10 }), (entrada, indice) => {
        if (entrada.auditoria.length === 0) {
          return;
        }
        const posicion = indice % entrada.auditoria.length;
        const registro = entrada.auditoria[posicion];
        if (!registro) {
          return;
        }
        const cambios = [
          { ...registro, valorNuevo: `${registro.valorNuevo ?? ''}!` },
          { ...registro, campo: registro.campo === 'PESO_KG' ? 'NACIMIENTO_FECHA' : 'PESO_KG' },
          { ...registro, ocurridoEn: '2027-06-01T00:00:00.000+00:00' },
        ] as const;
        for (const cambio of cambios) {
          const modificada: AtencionDto = {
            ...entrada,
            auditoria: entrada.auditoria.map((r, i) => (i === posicion ? cambio : r)),
          };
          expect(huellaCanonica(modificada)).not.toBe(huellaCanonica(entrada));
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('P25 · el agregado de auditoria no depende del orden', () => {
  it('enviar la lista de auditoria en cualquier orden deja las mismas filas', async () => {
    await fc.assert(
      fc.asyncProperty(
        datosBasicos(),
        fc.integer({ min: 1, max: 1_000_000 }),
        async (datos, semilla) => {
          const inicial = atencionDePrueba();
          const conDatos = conDatosBasicos(inicial, datos);
          const baraja: AtencionDto = { ...conDatos, auditoria: barajar(conDatos.auditoria, semilla) };

          const enOrden = crearBancoHpp();
          const servicioA = createHppSyncService({ unidad: enOrden.unidad });
          const v1 = versionDe(await servicioA.sincronizar(solicitudDePrueba(inicial, { clave: 1 })));
          await servicioA.sincronizar(solicitudDePrueba(conDatos, { clave: 2, versionBase: v1 }));

          const barajado = crearBancoHpp();
          const servicioB = createHppSyncService({ unidad: barajado.unidad });
          const w1 = versionDe(await servicioB.sincronizar(solicitudDePrueba(inicial, { clave: 1 })));
          await servicioB.sincronizar(solicitudDePrueba(baraja, { clave: 2, versionBase: w1 }));

          expect(fotografia(barajado)).toEqual(fotografia(enOrden));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
