/**
 * Pruebas del limitador de concurrencia: plazas, cola, rechazo con Retry-After y liberacion unica.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { crearLimitadorDeConcurrencia } from '../../../src/http/middlewares/concurrency-limiter.js';
import {
  crearPeticionFalsa,
  crearRespuestaFalsa,
  type RespuestaFalsa,
} from '../../helpers/http-doubles.js';
import { loggerSilencioso, opciones } from '../../helpers/limitador.js';

interface Intento {
  respuesta: RespuestaFalsa;
  iniciada: () => boolean;
}

/** Lanza una peticion contra el limitador y devuelve lo necesario para observarla. */
const lanzar = (limitador: ReturnType<typeof crearLimitadorDeConcurrencia>): Intento => {
  const respuesta = crearRespuestaFalsa();
  let iniciada = false;
  limitador.middleware(crearPeticionFalsa(), respuesta.respuesta, () => {
    iniciada = true;
  });
  return { respuesta, iniciada: () => iniciada };
};

describe('limitador de concurrencia', () => {
  it('deja pasar hasta el maximo, encola una y rechaza la siguiente con 503 y Retry-After', () => {
    const limitador = crearLimitadorDeConcurrencia(opciones());
    const [a, b, c, d] = [lanzar(limitador), lanzar(limitador), lanzar(limitador), lanzar(limitador)];

    expect([a.iniciada(), b.iniciada(), c.iniciada(), d.iniciada()]).toEqual([true, true, false, false]);
    expect(limitador.estado()).toEqual({ enCurso: 2, enCola: 1 });
    expect(d.respuesta.estado()).toBe(503);
    expect(d.respuesta.cabeceras()['retry-after']).toBe('35');
    expect(d.respuesta.cuerpo()).toMatchObject({ error: { codigo: 'SERVIDOR_OCUPADO' }, code: 503 });
  });

  it('al terminar una respuesta pasa la primera que esperaba y mantiene el orden', () => {
    const limitador = crearLimitadorDeConcurrencia(opciones({ maxCola: 2 }));
    const [a, b, c, d] = [lanzar(limitador), lanzar(limitador), lanzar(limitador), lanzar(limitador)];

    a.respuesta.terminar();
    expect([c.iniciada(), d.iniciada()]).toEqual([true, false]);
    b.respuesta.terminar();
    expect(d.iniciada()).toBe(true);
    expect(limitador.estado()).toEqual({ enCurso: 2, enCola: 0 });
  });

  it('libera la plaza una sola vez aunque lleguen finish y close', () => {
    const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso: 1, maxCola: 0 }));
    const a = lanzar(limitador);
    a.respuesta.terminar();
    a.respuesta.cortar();
    expect(limitador.estado().enCurso).toBe(0);
    const b = lanzar(limitador);
    expect(b.iniciada()).toBe(true);
    expect(limitador.estado().enCurso).toBe(1);
  });

  it('una conexion que se corta cuando va en curso libera su plaza', () => {
    const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso: 1, maxCola: 1 }));
    const a = lanzar(limitador);
    const b = lanzar(limitador);
    a.respuesta.cortar();
    expect(b.iniciada()).toBe(true);
  });

  it('un cliente que se va mientras espera libera su lugar en la cola', () => {
    const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso: 1, maxCola: 1 }));
    lanzar(limitador);
    const enEspera = lanzar(limitador);
    expect(limitador.estado().enCola).toBe(1);
    enEspera.respuesta.cortar();
    expect(limitador.estado().enCola).toBe(0);
    const nueva = lanzar(limitador);
    expect(nueva.respuesta.estado()).toBeUndefined();
    expect(limitador.estado().enCola).toBe(1);
  });

  it('una peticion que espera demasiado recibe 503 y sale de la cola', async () => {
    const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso: 1, maxCola: 1, esperaMaximaMs: 15 }));
    lanzar(limitador);
    const enEspera = lanzar(limitador);

    await new Promise((resolver) => setTimeout(resolver, 60));

    expect(enEspera.iniciada()).toBe(false);
    expect(enEspera.respuesta.estado()).toBe(503);
    expect(enEspera.respuesta.cabeceras()['retry-after']).toBeDefined();
    expect(limitador.estado().enCola).toBe(0);
  });

  it('el Retry-After queda entre la base y la base mas el azar maximo', () => {
    for (const [azar, esperado] of [
      [0, '30'],
      [0.999, '40'],
    ] as const) {
      const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso: 1, maxCola: 0, aleatorio: () => azar }));
      lanzar(limitador);
      expect(lanzar(limitador).respuesta.cabeceras()['retry-after']).toBe(esperado);
    }
  });

  it('registra el rechazo sin datos del cuerpo', () => {
    const logger = loggerSilencioso();
    const limitador = crearLimitadorDeConcurrencia(opciones({ maxEnCurso: 1, maxCola: 0, logger }));
    lanzar(limitador);
    lanzar(limitador);
    expect(logger.warn).toHaveBeenCalledWith('hpp.sync.rechazada_por_carga', {
      motivo: 'cola_llena',
      enCurso: 1,
      enCola: 0,
    });
  });
});
