/**
 * Pruebas del controlador del PUT de sincronizacion: traduccion del resultado del servicio al sobre
 * de respuesta y validaciones previas.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import type { HppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type { ResultadoSincronizacion, SolicitudSincronizacion } from '../../../src/domain/hpp/types.js';
import { crearHppController } from '../../../src/http/controllers/hpp.controller.js';
import {
  atencionDePrueba,
  INSTALACION,
  USUARIO_A,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import {
  crearPeticionFalsa,
  crearRespuestaFalsa,
  ejecutarMiddleware,
  type RespuestaFalsa,
} from '../../helpers/http-doubles.js';

const VERSION = 'AAAAAAAAAAE=';

interface Escenario {
  respuesta: RespuestaFalsa;
  error: unknown;
  llamadas: SolicitudSincronizacion[];
}

const ejecutar = async (
  resultado: ResultadoSincronizacion | Error,
  cambios: { cabeceras?: Record<string, string>; cuerpo?: unknown; atencionId?: string; sinSesion?: boolean } = {},
): Promise<Escenario> => {
  const llamadas: SolicitudSincronizacion[] = [];
  const servicio: HppSyncService = {
    sincronizar: async (solicitud) => {
      llamadas.push(solicitud);
      if (resultado instanceof Error) {
        throw resultado;
      }
      return resultado;
    },
  };
  const controlador = crearHppController({ servicio });
  const atencion = atencionDePrueba();
  const req = crearPeticionFalsa({
    cabeceras: { 'Idempotency-Key': uuidDePrueba(1, 'f'), ...(cambios.cabeceras ?? {}) },
    params: { atencionId: cambios.atencionId ?? atencion.episodioId },
    extra: {
      body: 'cuerpo' in cambios ? cambios.cuerpo : { versionBase: null, atencion },
      ...(cambios.sinSesion
        ? {}
        : { sesion: { uuidUsuario: USUARIO_A, email: 'x@y.co', sessionId: 's1' }, apiKey: { uuid: INSTALACION } }),
      idPeticion: 'peticion-0001',
    },
  });
  const respuesta = crearRespuestaFalsa();
  const { error } = await ejecutarMiddleware(controlador.sincronizar, req, respuesta.respuesta);
  return { respuesta, error, llamadas };
};

describe('PUT de sincronizacion (controlador)', () => {
  it('201 cuando el servicio crea la atencion, con el usuario del token y la instalacion de la API Key', async () => {
    const { respuesta, llamadas, error } = await ejecutar({ tipo: 'creada', version: VERSION });

    expect(error).toBeUndefined();
    expect(respuesta.estado()).toBe(201);
    expect(respuesta.cuerpo()).toEqual({
      message: 'Atencion creada.',
      error: null,
      code: 0,
      data: { version: VERSION, estado: 'APLICADA' },
    });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({
      idempotencyKey: uuidDePrueba(1, 'f'),
      usuarioId: USUARIO_A,
      instalacionId: INSTALACION,
      versionBase: null,
    });
  });

  it('200 cuando se actualiza o se repite el envio', async () => {
    const { respuesta } = await ejecutar({ tipo: 'aplicada', version: VERSION });
    expect(respuesta.estado()).toBe(200);
    expect(respuesta.cuerpo()).toMatchObject({ error: null, data: { version: VERSION, estado: 'APLICADA' } });
  });

  it('409 con la version del servidor y el resumen cuando hay conflicto', async () => {
    const resumen = { eventos: 2, estados: 1, cerrada: false };
    const { respuesta } = await ejecutar({ tipo: 'conflicto', versionServidor: VERSION, resumen });
    expect(respuesta.estado()).toBe(409);
    expect(respuesta.cuerpo()).toEqual({
      message: 'La atencion cambio en el servidor. Sincronice de nuevo.',
      error: { codigo: 'HPP_VERSION_CONFLICTO', detalles: [] },
      code: 409,
      data: { versionServidor: VERSION, resumen },
    });
  });

  it('el identificador de la ruta debe ser el del episodio del cuerpo', async () => {
    const { error, llamadas } = await ejecutar(
      { tipo: 'creada', version: VERSION },
      { atencionId: uuidDePrueba(77, 'a') },
    );
    expect(error).toMatchObject({ codigo: 'HPP_IDENTIFICADOR_INCONSISTENTE', status: 400 });
    expect(llamadas).toHaveLength(0);
  });

  it('una clave de idempotencia ausente o invalida es un error de validacion que nombra el campo', async () => {
    for (const cabeceras of [{ 'Idempotency-Key': 'no-es-uuid' }, { 'Idempotency-Key': '' }]) {
      const { error, llamadas } = await ejecutar({ tipo: 'creada', version: VERSION }, { cabeceras });
      const issues = (error as { issues: { path: string[] }[] }).issues;
      expect(issues[0]?.path).toEqual(['Idempotency-Key']);
      expect(llamadas).toHaveLength(0);
    }
  });

  it('un cuerpo invalido no llega al servicio', async () => {
    const { error, llamadas } = await ejecutar(
      { tipo: 'creada', version: VERSION },
      { cuerpo: { versionBase: null, atencion: { episodioId: 'x' } } },
    );
    expect(error).toBeDefined();
    expect(llamadas).toHaveLength(0);
  });

  it('sin sesion o sin API Key responde 401 (la cadena de autenticacion esta mal armada)', async () => {
    const { error, llamadas } = await ejecutar({ tipo: 'creada', version: VERSION }, { sinSesion: true });
    expect(error).toMatchObject({ codigo: 'NO_AUTENTICADO', status: 401 });
    expect(llamadas).toHaveLength(0);
  });

  it('los errores del servicio pasan al manejador de errores', async () => {
    const fallo = new Error('Base caida');
    const { error } = await ejecutar(fallo);
    expect(error).toBe(fallo);
  });

  it('deja el codigo de evento del catalogo para el registro por peticion', async () => {
    const casos: [ResultadoSincronizacion, string][] = [
      [{ tipo: 'creada', version: VERSION }, 'SYNC_PUT_APPLIED'],
      [{ tipo: 'aplicada', version: VERSION }, 'SYNC_PUT_APPLIED'],
      [{ tipo: 'repetida', version: VERSION }, 'SYNC_PUT_REPLAY'],
      [
        { tipo: 'conflicto', versionServidor: VERSION, resumen: { eventos: 0, estados: 0, cerrada: false } },
        'SYNC_PUT_CONFLICT',
      ],
    ];
    for (const [resultado, evento] of casos) {
      const { respuesta } = await ejecutar(resultado);
      expect(respuesta.locals()['evento']).toBe(evento);
    }
  });

  it('un envio repetido responde 200 con la version original', async () => {
    const { respuesta } = await ejecutar({ tipo: 'repetida', version: VERSION });
    expect(respuesta.estado()).toBe(200);
    expect(respuesta.cuerpo()).toMatchObject({ error: null, data: { version: VERSION, estado: 'APLICADA' } });
  });

  it('el codigo de error de una respuesta de conflicto queda para el registro', async () => {
    const { respuesta } = await ejecutar({
      tipo: 'conflicto',
      versionServidor: VERSION,
      resumen: { eventos: 1, estados: 1, cerrada: true },
    });
    expect(respuesta.locals()['codigoError']).toBe('HPP_VERSION_CONFLICTO');
  });
});
