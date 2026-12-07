/**
 * Sincronizacion de las actuaciones (UoW-HU-14, contrato v6; causas 4T y segunda linea, v7): cada paso o dosis es un evento nuevo que
 * se guarda con su codigo, via y numero, la anulacion de uno equivocado es otro evento que lo senala y
 * se inserta despues de el, el cuerpo completo conserva todos, reenviar no cambia nada, uno ya guardado
 * con otro contenido se rechaza y conviven con las demas clases.
 *
 * @author Jorge Vidal Orozco
 * @version 1.1.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createHppSyncService, type HppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type { EventoActuacionDto, ResultadoSincronizacion } from '../../../src/domain/hpp/types.js';
import {
  atencionDePrueba,
  conActivacion,
  conActuacion,
  conContacto,
  conMedicion,
  crearBancoHpp,
  eventoActuacionDePrueba,
  solicitudDePrueba,
  type BancoHpp,
} from '../../helpers/hpp-in-memory.js';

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

const actuacionesGuardadas = (): EventoActuacionDto[] =>
  [...banco.datos().eventos.values()].filter(
    (e): e is EventoActuacionDto & { visitaId: string; usuarioId: string } =>
      e.clase === 'ACTUACION',
  );

const misoprostol = { codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1 } as const;

describe('guardar actuaciones', () => {
  it('guarda el paso con su codigo, sin via ni numero, y sin correccion ni versiones', async () => {
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencionDePrueba())));
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conActuacion(atencionDePrueba(), 1, 52), { clave: 2, versionBase: v1 }),
    );
    expect(resultado.tipo).toBe('aplicada');
    const [guardado] = actuacionesGuardadas();
    expect(guardado?.actuacion).toEqual({
      dominio: 'HPP_AB_CDE',
      codigo: 'VIA_AEREA_PERMEABLE',
      realizada: true,
      via: null,
      dosisOrdinal: null,
      causas: null,
    });
    expect(guardado).toMatchObject({
      corrigeEventoId: null,
      motivoCorreccion: null,
      parametroVersionId: null,
      contenidoVersionId: null,
    });
  });

  it('una atencion nueva puede llegar ya con sus actuaciones (201)', async () => {
    const atencion = conActuacion(conActuacion(atencionDePrueba(), 1, 52), 2, 53, misoprostol);
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencion));
    expect(resultado.tipo).toBe('creada');
    expect(actuacionesGuardadas()).toHaveLength(2);
  });

  it('cada «Hecho» agrega un evento y los anteriores no cambian', async () => {
    const primero = conActuacion(atencionDePrueba(), 1, 52);
    const segundo = conActuacion(primero, 2, 53, { codigo: 'OXITOCINA', dosisOrdinal: 1 });
    const tercero = conActuacion(segundo, 3, 59, { codigo: 'OXITOCINA', dosisOrdinal: 2 });
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(primero, { clave: 1 })));
    const v2 = versionDe(
      await servicio.sincronizar(solicitudDePrueba(segundo, { clave: 2, versionBase: v1 })),
    );
    await servicio.sincronizar(solicitudDePrueba(tercero, { clave: 3, versionBase: v2 }));
    expect(
      actuacionesGuardadas()
        .map((e) => `${e.actuacion.codigo}/${String(e.actuacion.dosisOrdinal)}`)
        .sort(),
    ).toEqual(['OXITOCINA/1', 'OXITOCINA/2', 'VIA_AEREA_PERMEABLE/null']);
  });

  it('conviven con el inicio, las mediciones, las activaciones y los contactos del mismo cuerpo', async () => {
    const atencion = conActuacion(
      conContacto(conActivacion(conMedicion(atencionDePrueba()), 1, 56), 1, 50),
      1,
      52,
    );
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencion));
    expect(resultado.tipo).toBe('creada');
    const clases = [...banco.datos().eventos.values()].map((e) => e.clase).sort();
    expect(clases).toEqual([
      'ACTUACION',
      'CONTACTO',
      'HPP_ACTIVACION',
      'HPP_INICIO',
      'HPP_MEDICION',
    ]);
  });
});

describe('anular una actuacion equivocada', () => {
  const registro = eventoActuacionDePrueba(1, 52, misoprostol);

  it('guarda la anulacion como otro evento que senala al registro, con el motivo fijo', async () => {
    const v1 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba(conActuacion(atencionDePrueba(), 1, 52, misoprostol), { clave: 1 }),
      ),
    );
    const conAnulacion = conActuacion(
      conActuacion(atencionDePrueba(), 1, 52, misoprostol),
      2,
      54,
      misoprostol,
      registro,
    );
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conAnulacion, { clave: 2, versionBase: v1 }),
    );
    expect(resultado.tipo).toBe('aplicada');
    const guardadas = actuacionesGuardadas();
    expect(guardadas).toHaveLength(2);
    const anulacion = guardadas.find((e) => e.corrigeEventoId !== null);
    expect(anulacion).toMatchObject({
      corrigeEventoId: registro.id,
      motivoCorreccion: 'ERROR_DE_REGISTRO',
      actuacion: { realizada: false, codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1 },
    });
    // El registro equivocado sigue guardado, sin cambios.
    expect(guardadas.find((e) => e.id === registro.id)?.actuacion.realizada).toBe(true);
  });

  it('acepta el registro y su anulacion en el mismo envio, en cualquier orden de la lista', async () => {
    const atencion = conActuacion(
      conActuacion(atencionDePrueba(), 1, 52, misoprostol),
      2,
      54,
      misoprostol,
      registro,
    );
    const alReves = { ...atencion, eventos: [...atencion.eventos].reverse() };
    expect((await servicio.sincronizar(solicitudDePrueba(alReves))).tipo).toBe('creada');
    expect(actuacionesGuardadas()).toHaveLength(2);
  });
});

describe('idempotencia e inmutabilidad', () => {
  it('reenviar el mismo cuerpo no cambia nada', async () => {
    const atencion = conActuacion(atencionDePrueba(), 1, 52, misoprostol);
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    const repetido = await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 }));
    expect(repetido.tipo).toBe('repetida');
    expect(versionDe(repetido)).toBe(v1);
    expect(actuacionesGuardadas()).toHaveLength(1);
  });

  it.each([
    ['la via', { via: 'INTRARRECTAL' }],
    ['el numero de la dosis', { dosisOrdinal: 2 }],
    ['el codigo', { codigo: 'OXITOCINA', via: null }],
  ] as const)('cambiar %s de una actuacion ya guardada se rechaza', async (_, cambio) => {
    const atencion = conActuacion(atencionDePrueba(), 1, 52, misoprostol);
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    const alterada = conActuacion(atencionDePrueba(), 1, 52, { ...misoprostol, ...cambio });
    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });
  });

  it('cambiar la hora de una actuacion ya guardada se rechaza', async () => {
    const atencion = conActuacion(atencionDePrueba(), 1, 52);
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(conActuacion(atencionDePrueba(), 1, 55), { clave: 2, versionBase: v1 }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
  });
});

describe('causas 4T y medidas de segunda linea (contrato v7)', () => {
  const diagnostico = (
    n: number,
    minuto: number,
    causas: EventoActuacionDto['actuacion']['causas'],
  ) => eventoActuacionDePrueba(n, minuto, { codigo: 'DIAGNOSTICO_4T', causas });
  const atencionCon = (...eventos: EventoActuacionDto[]) => ({
    ...atencionDePrueba(),
    eventos: [...atencionDePrueba().eventos, ...eventos],
  });

  it('guarda cada seleccion de causas, el «Hecho» del paso D y las medidas de segunda linea', async () => {
    const atencion = atencionCon(
      diagnostico(1, 52, ['TROMBINA', 'TONO']),
      diagnostico(2, 53, ['TONO']),
      diagnostico(3, 54, null),
      eventoActuacionDePrueba(4, 55, { codigo: 'EVITAR_HIPOTERMIA' }),
      eventoActuacionDePrueba(5, 56, { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'TANN' }),
      eventoActuacionDePrueba(6, 57, {
        dominio: 'HPP_SEGUNDA_LINEA',
        codigo: 'BALON_HEMOSTATICO',
      }),
    );
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencion));
    expect(resultado.tipo).toBe('creada');
    expect(
      actuacionesGuardadas().map(
        (e) => `${e.actuacion.dominio}/${e.actuacion.codigo}/${JSON.stringify(e.actuacion.causas)}`,
      ),
    ).toEqual([
      'HPP_AB_CDE/DIAGNOSTICO_4T/["TONO","TROMBINA"]',
      'HPP_AB_CDE/DIAGNOSTICO_4T/["TONO"]',
      'HPP_AB_CDE/DIAGNOSTICO_4T/null',
      'HPP_AB_CDE/EVITAR_HIPOTERMIA/null',
      'HPP_SEGUNDA_LINEA/TANN/null',
      'HPP_SEGUNDA_LINEA/BALON_HEMOSTATICO/null',
    ]);
  });

  it('reenviar la seleccion con las causas en otro orden es el mismo evento, no uno modificado', async () => {
    const v1 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba(atencionCon(diagnostico(1, 52, ['TROMBINA', 'TONO'])), { clave: 1 }),
      ),
    );
    const repetido = await servicio.sincronizar(
      solicitudDePrueba(atencionCon(diagnostico(1, 52, ['TONO', 'TROMBINA'])), {
        clave: 2,
        versionBase: v1,
      }),
    );
    expect(repetido.tipo).toBe('aplicada');
    expect(actuacionesGuardadas()).toHaveLength(1);
  });

  it('cambiar las causas de una seleccion ya guardada se rechaza: un cambio es un evento nuevo', async () => {
    const v1 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba(atencionCon(diagnostico(1, 52, ['TONO'])), { clave: 1 }),
      ),
    );
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(atencionCon(diagnostico(1, 52, ['TRAUMA'])), {
          clave: 2,
          versionBase: v1,
        }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });
  });

  it('una seleccion vacia y el «Hecho» del paso D no son el mismo evento', async () => {
    const v1 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba(atencionCon(diagnostico(1, 52, [])), { clave: 1 }),
      ),
    );
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(atencionCon(diagnostico(1, 52, null)), { clave: 2, versionBase: v1 }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
  });
});
