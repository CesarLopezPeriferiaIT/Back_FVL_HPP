/**
 * Sincronizacion de mediciones (UoW-HU-03, E-08): una medicion se crea una vez, reenviarla no
 * cambia nada, una ya guardada con otro contenido se rechaza (nunca se edita) y el resultado no
 * depende del orden de la lista ni de cuantas veces se reenvie. Propiedades P35 y P36.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHppSyncService, type HppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type {
  AtencionDto,
  EventoMedicionDto,
  ResultadoSincronizacion,
} from '../../../src/domain/hpp/types.js';
import { barajar, eventoMedicion, medicion } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conMedicion,
  crearBancoHpp,
  eventoMedicionDePrueba,
  fotografia,
  solicitudDePrueba,
  uuidDePrueba,
  type BancoHpp,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

let banco: BancoHpp;
let servicio: HppSyncService;

beforeEach(() => {
  banco = crearBancoHpp();
  servicio = createHppSyncService({ unidad: banco.unidad });
});

const versionDe = (resultado: ResultadoSincronizacion): string => {
  if (resultado.tipo === 'conflicto') {
    throw new Error('Se esperaba una escritura aplicada');
  }
  return resultado.version;
};

const medicionesGuardadas = (): EventoMedicionDto[] =>
  [...banco.datos().eventos.values()].filter(
    (e): e is EventoMedicionDto & { visitaId: string; usuarioId: string } =>
      e.clase === 'HPP_MEDICION',
  );

describe('crear y agregar mediciones', () => {
  it('guarda la medicion con su version de reglas y avanza el paso de la atencion', async () => {
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencionDePrueba())));
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conMedicion(atencionDePrueba()), { clave: 2, versionBase: v1 }),
    );
    expect(resultado.tipo).toBe('aplicada');
    const [guardada] = medicionesGuardadas();
    expect(guardada?.medicion.versionReglas).toBe('HPP-PARAM-2026-12-03-borrador');
    expect(guardada?.medicion.sangradoMl).toBe(600);
    expect(guardada?.corrigeEventoId).toBeNull();
    expect([...banco.datos().visitas.values()][0]?.pasoActual).toBe('P05');
  });

  it('una atencion nueva puede llegar ya con su medicion (201)', async () => {
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conMedicion(atencionDePrueba())),
    );
    expect(resultado.tipo).toBe('creada');
    expect(medicionesGuardadas()).toHaveLength(1);
  });

  it('cada medicion nueva se agrega y las anteriores no cambian (cuerpo completo)', async () => {
    const base = atencionDePrueba();
    const una = conMedicion(base, 1, 50);
    const dos = {
      ...una,
      eventos: [...una.eventos, eventoMedicionDePrueba(2, 55, { sangradoMl: 900, fc: 125 })],
    };
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(una, { clave: 1 })));
    const v2 = versionDe(
      await servicio.sincronizar(solicitudDePrueba(dos, { clave: 2, versionBase: v1 })),
    );
    expect(v2).not.toBe(v1);
    expect(
      medicionesGuardadas()
        .map((m) => m.medicion.sangradoMl)
        .sort(),
    ).toEqual([600, 900]);
  });

  it('editar los datos de la paciente despues de medir conserva las mediciones (D3-22)', async () => {
    const una = conMedicion(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(una, { clave: 1 })));
    // La app reenvia el cuerpo completo con otra operacion: las mediciones siguen alli.
    const resultado = await servicio.sincronizar(
      solicitudDePrueba({ ...una, pasoActual: 'P05' }, { clave: 2, versionBase: v1 }),
    );
    expect(resultado.tipo).toBe('aplicada');
    expect(medicionesGuardadas()).toHaveLength(1);
  });
});

describe('las mediciones no se editan', () => {
  it('una medicion ya guardada con otro contenido responde 422 y no deja nada a medias', async () => {
    const una = conMedicion(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(una, { clave: 1 })));
    const antes = fotografia(banco);

    const alterada: AtencionDto = {
      ...una,
      eventos: [
        ...una.eventos.filter((e) => e.clase !== 'HPP_MEDICION'),
        eventoMedicionDePrueba(1, 50, { sangradoMl: 700 }),
      ],
    };
    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });
    expect(fotografia(banco)).toEqual(antes);
  });

  it.each([
    ['sangradoMl', { sangradoMl: 601 }],
    ['version de reglas', { versionReglas: 'HPP-PARAM-2027-01-01' }],
    ['temperatura', { temperaturaC: 36.6 }],
    ['un opcional que pasa a null', { hemoglobinaGdl: null }],
    ['el estado de la hemoglobina', { hemoglobinaEstado: 'NO_DISPONIBLE' as const }],
  ])('cambiar %s de una medicion guardada se rechaza', async (_nombre, cambio) => {
    const una = conMedicion(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(una, { clave: 1 })));
    const alterada = conMedicion(atencionDePrueba(), 1, 50, cambio);
    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
  });

  it('la misma medicion con otra fecha equivalente (Z o +00:00) es la misma', async () => {
    const original = eventoMedicionDePrueba(1, 50);
    const conZ: EventoMedicionDto = { ...original, sucedidoEn: '2026-12-03T20:50:00Z' };
    const conOffset: EventoMedicionDto = {
      ...original,
      sucedidoEn: '2026-12-03T20:50:00.000+00:00',
    };
    const base = atencionDePrueba();
    const v1 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba({ ...base, eventos: [...base.eventos, conZ] }, { clave: 1 }),
      ),
    );
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(
        { ...base, eventos: [...base.eventos, conOffset] },
        { clave: 2, versionBase: v1 },
      ),
    );
    expect(resultado.tipo).toBe('aplicada');
    expect(medicionesGuardadas()).toHaveLength(1);
  });
});

describe('idempotencia', () => {
  it('reenviar el mismo envio con la misma clave responde igual y no escribe', async () => {
    const solicitud = solicitudDePrueba(conMedicion(atencionDePrueba()), { clave: 1 });
    const primera = await servicio.sincronizar(solicitud);
    const antes = fotografia(banco);
    const segunda = await servicio.sincronizar(solicitud);
    expect(primera.tipo).toBe('creada');
    expect(segunda.tipo).toBe('repetida');
    expect(fotografia(banco)).toEqual(antes);
  });

  it('la misma clave con otra medicion es una clave reutilizada (422)', async () => {
    await servicio.sincronizar(solicitudDePrueba(conMedicion(atencionDePrueba()), { clave: 1 }));
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(conMedicion(atencionDePrueba(), 1, 50, { fc: 111 }), { clave: 1 }),
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
});

describe('propiedades (P35 y P36)', () => {
  it('P35: reenviar N veces el mismo lote de mediciones deja el mismo estado y la misma version', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(eventoMedicion(), { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 2, max: 5 }),
        async (mediciones, veces) => {
          const banco1 = crearBancoHpp();
          const servicio1 = createHppSyncService({ unidad: banco1.unidad });
          const base = atencionDePrueba();
          const unicas = mediciones.filter(
            (m, i) => mediciones.findIndex((o) => o.id === m.id) === i,
          );
          const atencion: AtencionDto = { ...base, eventos: [...base.eventos, ...unicas] };
          const primera = await servicio1.sincronizar(solicitudDePrueba(atencion, { clave: 1 }));
          const foto = fotografia(banco1);
          for (let i = 0; i < veces; i += 1) {
            const otra = await servicio1.sincronizar(solicitudDePrueba(atencion, { clave: 1 }));
            expect(otra).toEqual({ tipo: 'repetida', version: versionDe(primera) });
          }
          expect(fotografia(banco1)).toEqual(foto);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('P36: el orden de la lista de mediciones no cambia lo que se guarda', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(eventoMedicion(), { minLength: 2, maxLength: 6 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        async (mediciones, semilla) => {
          const unicas = mediciones.filter(
            (m, i) => mediciones.findIndex((o) => o.id === m.id) === i,
          );
          const base = atencionDePrueba();
          const guardar = async (lista: readonly EventoMedicionDto[]): Promise<unknown> => {
            const b = crearBancoHpp();
            const s = createHppSyncService({ unidad: b.unidad });
            await s.sincronizar(
              solicitudDePrueba({ ...base, eventos: [...base.eventos, ...lista] }, { clave: 1 }),
            );
            return fotografia(b);
          };
          expect(await guardar(barajar(unicas, semilla))).toEqual(await guardar(unicas));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('una medicion guardada nunca cambia: cualquier otro contenido con el mismo id se rechaza', async () => {
    await fc.assert(
      fc.asyncProperty(medicion(), medicion(), async (primera, segunda) => {
        if (JSON.stringify(primera) === JSON.stringify(segunda)) {
          return;
        }
        const b = crearBancoHpp();
        const s = createHppSyncService({ unidad: b.unidad });
        const base = atencionDePrueba();
        const con = (m: typeof primera): AtencionDto => ({
          ...base,
          eventos: [...base.eventos, { ...eventoMedicionDePrueba(1, 50), medicion: m }],
        });
        const v1 = versionDe(await s.sincronizar(solicitudDePrueba(con(primera), { clave: 1 })));
        await expect(
          s.sincronizar(solicitudDePrueba(con(segunda), { clave: 2, versionBase: v1 })),
        ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('conflicto de version con mediciones', () => {
  it('un envio con version vieja responde conflicto y cuenta las mediciones del servidor', async () => {
    const una = conMedicion(atencionDePrueba());
    await servicio.sincronizar(solicitudDePrueba(una, { clave: 1 }));
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(una, { clave: 2, versionBase: null }),
    );
    expect(resultado.tipo).toBe('conflicto');
    if (resultado.tipo === 'conflicto') {
      // Un evento de inicio y una medicion.
      expect(resultado.resumen.eventos).toBe(2);
    }
  });

  it('identificadores propios de cada atencion: dos atenciones guardan sus mediciones por separado', async () => {
    const a = conMedicion(atencionDePrueba({ n: 1 }), 1, 50);
    const b = conMedicion(atencionDePrueba({ n: 2 }), 2, 51, { sangradoMl: 800 });
    await servicio.sincronizar(solicitudDePrueba(a, { clave: 1 }));
    await servicio.sincronizar(solicitudDePrueba(b, { clave: 2 }));
    expect(
      medicionesGuardadas()
        .map((m) => m.id)
        .sort(),
    ).toEqual([uuidDePrueba(1, '8'), uuidDePrueba(2, '8')].sort());
  });
});
