/**
 * Propiedades del servicio de sincronizacion de la atencion HPP: idempotencia, conmutatividad entre
 * atenciones distintas, version que nunca retrocede y concurrencia con un solo ganador.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createHppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type {
  AtencionDto,
  EventoInicioDto,
  ResultadoSincronizacion,
} from '../../../src/domain/hpp/types.js';
import { atencion, barajar } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  crearBancoHpp,
  fotografia,
  numeroDeVersion,
  solicitudDePrueba,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

const nuevoServicio = (): ReturnType<typeof montar> => montar();

const montar = (): {
  banco: ReturnType<typeof crearBancoHpp>;
  servicio: ReturnType<typeof createHppSyncService>;
} => {
  const banco = crearBancoHpp();
  return { banco, servicio: createHppSyncService({ unidad: banco.unidad }) };
};

const versionDe = (resultado: ResultadoSincronizacion): string => {
  if (resultado.tipo === 'conflicto') {
    throw new Error('Se esperaba una escritura aplicada');
  }
  return resultado.version;
};

/** Atencion que se sabe valida para el servidor: identificadores propios y numero de orden 1..n. */
const conIdentidad = (entrada: AtencionDto, n: number): AtencionDto => ({
  ...entrada,
  episodioId: uuidDePrueba(n, 'a'),
  visitaId: uuidDePrueba(n, 'b'),
});

const eventoExtra = (n: number): EventoInicioDto => ({
  id: uuidDePrueba(n, 'd'),
  clase: 'HPP_INICIO',
  sucedidoEn: '2026-12-03T16:00:00.000-05:00',
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: null,
  motivoCorreccion: null,
  inicio: { complejidad: 'BAJA', nacimientoFecha: null, pesoKg: null },
});

describe('sincronizar (propiedades)', () => {
  it('reenviar N veces el mismo lote deja el mismo estado final y la misma version', async () => {
    await fc.assert(
      fc.asyncProperty(atencion(), fc.integer({ min: 2, max: 6 }), async (entrada, veces) => {
        const { banco, servicio } = nuevoServicio();
        const envio = solicitudDePrueba(entrada, { clave: 1 });

        const primera = await servicio.sincronizar(envio);
        const despuesDeUno = fotografia(banco);
        // La repeticion responde 200 con la misma version, aunque el primer envio fuera 201.
        for (let i = 1; i < veces; i += 1) {
          expect(await servicio.sincronizar(envio)).toEqual({
            tipo: 'repetida',
            version: versionDe(primera),
          });
        }

        expect(fotografia(banco)).toEqual(despuesDeUno);
        expect(banco.datos().eventos.size).toBe(entrada.eventos.length);
        expect(banco.datos().estados.size).toBe(entrada.estados.length);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('el orden en que llegan atenciones distintas no cambia el resultado', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(atencion(), { minLength: 2, maxLength: 5 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        async (lote, semilla) => {
          const envios = lote.map((entrada, indice) =>
            solicitudDePrueba(conIdentidad(entrada, indice + 1), { clave: indice + 1 }),
          );
          const uno = nuevoServicio();
          const otro = nuevoServicio();

          for (const envio of envios) {
            await uno.servicio.sincronizar(envio);
          }
          for (const envio of barajar(envios, semilla)) {
            await otro.servicio.sincronizar(envio);
          }

          expect(fotografia(otro.banco)).toEqual(fotografia(uno.banco));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('la version de una atencion nunca retrocede', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), async (actualizaciones) => {
        const { servicio } = nuevoServicio();
        const base = atencionDePrueba();
        let version = versionDe(await servicio.sincronizar(solicitudDePrueba(base, { clave: 1 })));
        let eventos = [...base.eventos];

        for (let i = 0; i < actualizaciones; i += 1) {
          eventos = [...eventos, eventoExtra(i + 2)];
          const siguiente = versionDe(
            await servicio.sincronizar(
              solicitudDePrueba({ ...base, eventos }, { clave: i + 2, versionBase: version }),
            ),
          );
          expect(numeroDeVersion(siguiente)).toBeGreaterThan(numeroDeVersion(version));
          version = siguiente;
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('de dos envios simultaneos desde la misma version, uno aplica y el otro recibe conflicto', async () => {
    await fc.assert(
      fc.asyncProperty(fc.boolean(), async (invertir) => {
        const { banco, servicio } = nuevoServicio();
        const base = atencionDePrueba();
        const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(base, { clave: 1 })));
        const envios = [
          solicitudDePrueba({ ...base, eventos: [...base.eventos, eventoExtra(2)] }, {
            clave: 2,
            versionBase: v1,
          }),
          solicitudDePrueba({ ...base, eventos: [...base.eventos, eventoExtra(3)] }, {
            clave: 3,
            versionBase: v1,
          }),
        ];

        const resultados = await Promise.all(
          (invertir ? [...envios].reverse() : envios).map((envio) => servicio.sincronizar(envio)),
        );

        expect(resultados.map((r) => r.tipo).sort()).toEqual(['aplicada', 'conflicto']);
        expect(banco.datos().eventos.size).toBe(2);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('de dos envios simultaneos que crean la misma atencion, uno crea y el otro recibe conflicto', async () => {
    await fc.assert(
      fc.asyncProperty(atencion(), async (entrada) => {
        const { banco, servicio } = nuevoServicio();
        const resultados = await Promise.all([
          servicio.sincronizar(solicitudDePrueba(entrada, { clave: 1 })),
          servicio.sincronizar(solicitudDePrueba(entrada, { clave: 2 })),
        ]);
        expect(resultados.map((r) => r.tipo).sort()).toEqual(['conflicto', 'creada']);
        expect(banco.datos().episodios.size).toBe(1);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
