/**
 * Pruebas del servicio de sincronizacion de la atencion HPP: una rama de F7 por caso.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { huellaCanonica } from '../../../src/domain/hpp/canonical.js';
import { CarreraDeEscritura } from '../../../src/domain/hpp/errors.js';
import {
  createHppSyncService,
  type HppSyncService,
} from '../../../src/domain/hpp/sync-service.js';
import type { RepositoriosHpp, UnitOfWork } from '../../../src/domain/hpp/ports.js';
import type { AtencionDto, EventoInicioDto } from '../../../src/domain/hpp/types.js';
import {
  USUARIO_B,
  atencionDePrueba,
  crearBancoHpp,
  inicioDe,
  numeroDeVersion,
  solicitudDePrueba,
  uuidDePrueba,
  type BancoHpp,
} from '../../helpers/hpp-in-memory.js';

let banco: BancoHpp;
let servicio: HppSyncService;

beforeEach(() => {
  banco = crearBancoHpp();
  servicio = createHppSyncService({ unidad: banco.unidad });
});

const versionDe = (resultado: Awaited<ReturnType<HppSyncService['sincronizar']>>): string => {
  if (resultado.tipo === 'conflicto') {
    throw new Error('Se esperaba una escritura aplicada');
  }
  return resultado.version;
};

/** Crea la atencion con la clave 1 y devuelve su version. */
const crearInicial = async (atencion: AtencionDto = atencionDePrueba()): Promise<string> =>
  versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));

const eventoNuevo = (n: number, extra: Partial<EventoInicioDto> = {}): EventoInicioDto => ({
  id: uuidDePrueba(n, 'd'),
  clase: 'HPP_INICIO',
  sucedidoEn: '2026-12-03T15:50:00.000-05:00',
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: null,
  motivoCorreccion: null,
  inicio: { complejidad: 'MEDIANA_ALTA', nacimientoFecha: null, pesoKg: null },
  ...extra,
});

describe('creacion', () => {
  it('crea episodio, visita, estados, eventos y recibo en una transaccion', async () => {
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencionDePrueba()));

    expect(resultado.tipo).toBe('creada');
    const datos = banco.datos();
    expect(datos.episodios.size).toBe(1);
    expect(datos.visitas.size).toBe(1);
    expect(datos.estados.size).toBe(1);
    expect(datos.eventos.size).toBe(1);
    expect(datos.recibos.size).toBe(1);
    expect(banco.contadores()).toEqual({ confirmadas: 1, revertidas: 0 });
    const recibo = [...datos.recibos.values()][0];
    expect(recibo?.estado).toBe('APLICADA');
    expect(recibo?.huella).toBe(huellaCanonica(atencionDePrueba()));
    expect(recibo?.versionResultado).toBe(versionDe(resultado));
  });

  it('guarda como propietaria a la persona del token', async () => {
    await servicio.sincronizar(solicitudDePrueba(atencionDePrueba(), { usuarioId: USUARIO_B }));
    const episodio = [...banco.datos().episodios.values()][0];
    expect(episodio?.usuarioId).toBe(USUARIO_B);
  });
});

describe('reenvio con la misma clave (idempotencia)', () => {
  it('devuelve la misma version sin escribir nada mas', async () => {
    const primera = await crearInicial();
    const antes = banco.contadores();
    const repetida = await servicio.sincronizar(solicitudDePrueba(atencionDePrueba(), { clave: 1 }));

    expect(repetida).toEqual({ tipo: 'repetida', version: primera });
    expect(banco.datos().recibos.size).toBe(1);
    expect(banco.datos().eventos.size).toBe(1);
    expect(banco.contadores().confirmadas).toBe(antes.confirmadas + 1);
  });

  it('con el cuerpo en otro orden de claves y listas tambien se reconoce como el mismo envio', async () => {
    const original = atencionDePrueba({ cerrada: true });
    const primera = await crearInicial(original);
    const invertida: AtencionDto = { ...original, estados: [...original.estados].reverse() };
    const repetida = await servicio.sincronizar(solicitudDePrueba(invertida, { clave: 1 }));
    expect(repetida).toEqual({ tipo: 'repetida', version: primera });
  });

  it('con un cuerpo distinto responde 422 de clave reutilizada', async () => {
    await crearInicial();
    const distinta = atencionDePrueba({ complejidad: 'MEDIANA_ALTA' });
    await expect(servicio.sincronizar(solicitudDePrueba(distinta, { clave: 1 }))).rejects.toMatchObject({
      codigo: 'HPP_CLAVE_REUTILIZADA',
      status: 422,
    });
  });

  it('usada por otro usuario responde 403', async () => {
    await crearInicial();
    await expect(
      servicio.sincronizar(solicitudDePrueba(atencionDePrueba(), { clave: 1, usuarioId: USUARIO_B })),
    ).rejects.toMatchObject({ codigo: 'HPP_ATENCION_AJENA', status: 403 });
  });
});

describe('actualizacion', () => {
  it('agrega solo lo nuevo y avanza la version', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const actualizada: AtencionDto = {
      ...inicial,
      pasoActual: 'P02',
      eventos: [...inicial.eventos, eventoNuevo(2)],
    };

    const resultado = await servicio.sincronizar(
      solicitudDePrueba(actualizada, { clave: 2, versionBase: v1 }),
    );

    expect(resultado.tipo).toBe('aplicada');
    expect(numeroDeVersion(versionDe(resultado))).toBeGreaterThan(numeroDeVersion(v1));
    expect(banco.datos().eventos.size).toBe(2);
    expect(banco.datos().estados.size).toBe(1);
    expect([...banco.datos().visitas.values()][0]?.pasoActual).toBe('P02');
  });

  it('cierra la atencion con un estado nuevo y la fecha de cierre', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const cerrada = atencionDePrueba({ cerrada: true });

    await servicio.sincronizar(solicitudDePrueba(cerrada, { clave: 2, versionBase: v1 }));

    const visita = [...banco.datos().visitas.values()][0];
    expect(visita?.finEn).toBe(cerrada.cerradoEn);
    expect(banco.datos().estados.size).toBe(2);
    expect([...banco.datos().episodios.values()][0]?.cerradoEn).toBe(cerrada.cerradoEn);
  });

  it('un evento ya guardado con el mismo contenido no se vuelve a insertar', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    await servicio.sincronizar(solicitudDePrueba(inicial, { clave: 2, versionBase: v1 }));
    expect(banco.datos().eventos.size).toBe(1);
  });

  it('un evento ya guardado con otro contenido responde 422 y revierte todo', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const antes = banco.datos();
    const alterada: AtencionDto = {
      ...inicial,
      pasoActual: 'P03',
      eventos: [
        ...inicial.eventos.map((e) => ({
          ...e,
          inicio: { complejidad: 'MEDIANA_ALTA' as const, nacimientoFecha: null, pesoKg: null },
        })),
        eventoNuevo(2),
      ],
    };

    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });

    expect(banco.datos()).toBe(antes);
    expect(banco.datos().eventos.size).toBe(1);
    expect(banco.datos().recibos.size).toBe(1);
    expect(banco.contadores().revertidas).toBe(1);
  });

  it('un estado ya guardado con otro contenido, o un orden ocupado por otro estado, responde 422', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const primero = inicial.estados[0];
    if (!primero) {
      throw new Error('Datos de prueba incompletos');
    }
    const contenido: AtencionDto = {
      ...inicial,
      estados: [{ ...primero, estado: 'PAUSADA' }],
    };
    await expect(
      servicio.sincronizar(solicitudDePrueba(contenido, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_ESTADO_MODIFICADO', status: 422 });

    const ordenOcupado: AtencionDto = {
      ...inicial,
      estados: [...inicial.estados, { ...primero, id: uuidDePrueba(9, 'c') }],
    };
    await expect(
      servicio.sincronizar(solicitudDePrueba(ordenOcupado, { clave: 3, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_ESTADO_MODIFICADO', status: 422 });
    expect(banco.datos().estados.size).toBe(1);
  });

  it('otra visita para el mismo episodio responde 422', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const otraVisita: AtencionDto = { ...inicial, visitaId: uuidDePrueba(7, 'b') };
    await expect(
      servicio.sincronizar(solicitudDePrueba(otraVisita, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_ATENCION_INCONSISTENTE', status: 422 });
  });

  it('una atencion de otro usuario responde 403 y no escribe nada', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const antes = banco.datos();
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(inicial, { clave: 2, versionBase: v1, usuarioId: USUARIO_B }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_ATENCION_AJENA', status: 403 });
    expect(banco.datos()).toBe(antes);
  });
});

describe('correcciones', () => {
  it('una correccion de un evento existente se guarda', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const original = inicial.eventos[0];
    if (!original) {
      throw new Error('Datos de prueba incompletos');
    }
    const correccion = eventoNuevo(3, {
      corrigeEventoId: original.id,
      motivoCorreccion: 'Error de digitacion',
      inicio: { complejidad: 'MEDIANA_ALTA', nacimientoFecha: null, pesoKg: null },
    });
    await servicio.sincronizar(
      solicitudDePrueba({ ...inicial, eventos: [...inicial.eventos, correccion] }, {
        clave: 2,
        versionBase: v1,
      }),
    );
    expect(banco.datos().eventos.get(correccion.id)?.corrigeEventoId).toBe(original.id);
    expect(inicioDe(banco.datos().eventos.get(original.id)).complejidad).toBe('BAJA');
  });

  it('una correccion de un evento que no existe responde 422', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const huerfana = eventoNuevo(3, { corrigeEventoId: uuidDePrueba(99, 'd') });
    await expect(
      servicio.sincronizar(
        solicitudDePrueba({ ...inicial, eventos: [...inicial.eventos, huerfana] }, {
          clave: 2,
          versionBase: v1,
        }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_ATENCION_INCONSISTENTE', status: 422 });
  });

  it('una cadena de correcciones nuevas se guarda aunque llegue en desorden', async () => {
    const original = eventoNuevo(2);
    const primera = eventoNuevo(3, { corrigeEventoId: original.id });
    const segunda = eventoNuevo(4, { corrigeEventoId: primera.id });
    const base = atencionDePrueba();
    await servicio.sincronizar(
      solicitudDePrueba({ ...base, eventos: [segunda, primera, original] }),
    );
    expect(banco.datos().eventos.size).toBe(3);
  });

  it('un ciclo entre correcciones responde 422', async () => {
    const a = eventoNuevo(2, { corrigeEventoId: uuidDePrueba(3, 'd') });
    const b = eventoNuevo(3, { corrigeEventoId: a.id });
    const base = atencionDePrueba();
    await expect(
      servicio.sincronizar(solicitudDePrueba({ ...base, eventos: [a, b] })),
    ).rejects.toMatchObject({ codigo: 'HPP_ATENCION_INCONSISTENTE', status: 422 });
    expect(banco.datos().episodios.size).toBe(0);
  });

  it('el original y su correccion pueden llegar en el mismo envio, en cualquier orden', async () => {
    const original = eventoNuevo(2);
    const correccion = eventoNuevo(3, { corrigeEventoId: original.id });
    const base = atencionDePrueba();
    const atencion: AtencionDto = { ...base, eventos: [correccion, original] };
    await servicio.sincronizar(solicitudDePrueba(atencion));
    expect(banco.datos().eventos.size).toBe(2);
  });
});

describe('conflictos de version', () => {
  it('una version vieja responde conflicto con la version y el resumen del servidor, sin escribir', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const v2 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba({ ...inicial, eventos: [...inicial.eventos, eventoNuevo(2)] }, {
          clave: 2,
          versionBase: v1,
        }),
      ),
    );

    const resultado = await servicio.sincronizar(
      solicitudDePrueba({ ...inicial, pasoActual: 'P09' }, { clave: 3, versionBase: v1 }),
    );

    expect(resultado).toEqual({
      tipo: 'conflicto',
      versionServidor: v2,
      resumen: { eventos: 2, estados: 1, cerrada: false },
    });
    expect([...banco.datos().visitas.values()][0]?.pasoActual).toBe('P01');
    expect(banco.datos().recibos.get(uuidDePrueba(3, 'f'))?.estado).toBe('CONFLICTO');
  });

  it('enviar sin version una atencion que ya existe es conflicto', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const resultado = await servicio.sincronizar(solicitudDePrueba(inicial, { clave: 2 }));
    expect(resultado).toMatchObject({ tipo: 'conflicto', versionServidor: v1 });
  });

  it('una version enviada para una atencion que no existe es conflicto sin version de servidor', async () => {
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(atencionDePrueba(), { versionBase: 'AAAAAAAAAAE=' }),
    );
    expect(resultado).toEqual({
      tipo: 'conflicto',
      versionServidor: null,
      resumen: { eventos: 0, estados: 0, cerrada: false },
    });
    expect(banco.datos().episodios.size).toBe(0);
  });

  it('repetir el envio que dio conflicto devuelve el conflicto con el estado actual', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const v2 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba({ ...inicial, eventos: [...inicial.eventos, eventoNuevo(2)] }, {
          clave: 2,
          versionBase: v1,
        }),
      ),
    );
    const envio = solicitudDePrueba(inicial, { clave: 3, versionBase: v1 });
    const primera = await servicio.sincronizar(envio);
    const segunda = await servicio.sincronizar(envio);
    expect(segunda).toEqual(primera);
    expect(segunda).toMatchObject({ tipo: 'conflicto', versionServidor: v2 });
  });

  it('repetir un conflicto de una atencion que nunca existio devuelve el conflicto vacio', async () => {
    const envio = solicitudDePrueba(atencionDePrueba(), { versionBase: 'AAAAAAAAAAE=' });
    const primera = await servicio.sincronizar(envio);
    expect(await servicio.sincronizar(envio)).toEqual(primera);
  });

  it('dos envios simultaneos desde la misma version: uno aplica y el otro recibe conflicto', async () => {
    const inicial = atencionDePrueba();
    const v1 = await crearInicial(inicial);
    const [a, b] = await Promise.all([
      servicio.sincronizar(
        solicitudDePrueba({ ...inicial, eventos: [...inicial.eventos, eventoNuevo(2)] }, {
          clave: 2,
          versionBase: v1,
        }),
      ),
      servicio.sincronizar(
        solicitudDePrueba({ ...inicial, eventos: [...inicial.eventos, eventoNuevo(3)] }, {
          clave: 3,
          versionBase: v1,
        }),
      ),
    ]);
    expect([a.tipo, b.tipo].sort()).toEqual(['aplicada', 'conflicto']);
    expect(banco.datos().eventos.size).toBe(2);
  });
});

describe('carrera de escritura', () => {
  it('repite la transaccion una vez y aplica el envio', async () => {
    banco.fallarEn('insertarRecibo', new CarreraDeEscritura());
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencionDePrueba()));
    expect(resultado.tipo).toBe('creada');
    expect(banco.contadores()).toEqual({ confirmadas: 1, revertidas: 1 });
    expect(banco.datos().eventos.size).toBe(1);
  });

  it('si vuelve a chocar, responde 409 de conflicto de escritura y no queda nada escrito', async () => {
    banco.fallarEn('crear', new CarreraDeEscritura());
    // El segundo intento falla en la misma operacion: se inyecta al empezar la segunda transaccion.
    let intentos = 0;
    const unidad: UnitOfWork = {
      ejecutar: <T>(trabajo: (repositorios: RepositoriosHpp) => Promise<T>): Promise<T> => {
        intentos += 1;
        if (intentos === 2) {
          banco.fallarEn('crear', new CarreraDeEscritura());
        }
        return banco.unidad.ejecutar(trabajo);
      },
    };
    const servicioConChoques = createHppSyncService({ unidad });
    await expect(
      servicioConChoques.sincronizar(solicitudDePrueba(atencionDePrueba())),
    ).rejects.toMatchObject({ codigo: 'HPP_CONFLICTO_ESCRITURA', status: 409 });
    expect(intentos).toBe(2);
    expect(banco.datos().episodios.size).toBe(0);
  });

  it('un error distinto no se repite', async () => {
    const fallo = new Error('Base caida');
    banco.fallarEn('crear', fallo);
    await expect(servicio.sincronizar(solicitudDePrueba(atencionDePrueba()))).rejects.toBe(fallo);
    expect(banco.contadores()).toEqual({ confirmadas: 0, revertidas: 1 });
  });
});
