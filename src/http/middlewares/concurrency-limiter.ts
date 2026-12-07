/**
 * Limitador de concurrencia: protege la base de datos de una avalancha de envios.
 *
 * Deja pasar hasta `maxEnCurso` peticiones a la vez; las demas esperan en una cola de hasta
 * `maxCola`. Si la cola esta llena, o una peticion espera mas de `esperaMaximaMs`, responde 503 con
 * `Retry-After` (base mas un poco de azar para que los clientes no vuelvan todos al mismo tiempo).
 * La plaza se libera exactamente una vez cuando termina la respuesta o se corta la conexion.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { RequestHandler, Response } from 'express';
import type { Logger } from '../../shared/logger.js';
import { crearRetryAfter } from '../../shared/retry-after.js';
import { responderError } from '../http-response.js';

/** Espera maxima en la cola antes de rechazar, en milisegundos. */
export const ESPERA_MAXIMA_EN_COLA_MS = 10_000;

export interface OpcionesLimitadorDeConcurrencia {
  maxEnCurso: number;
  maxCola: number;
  retryAfterBaseSeconds: number;
  retryAfterJitterSeconds: number;
  esperaMaximaMs?: number;
  /** Fuente de azar en [0, 1): inyectable para las pruebas. */
  aleatorio?: () => number;
  logger: Logger;
}

export interface LimitadorDeConcurrencia {
  middleware: RequestHandler;
  /** Peticiones en curso y en espera, para el reporte de ejecucion. */
  estado: () => { enCurso: number; enCola: number };
}

interface Esperando {
  iniciar: () => void;
  rechazar: () => void;
  temporizador: NodeJS.Timeout;
}

/** Crea el limitador. */
export const crearLimitadorDeConcurrencia = (
  opciones: OpcionesLimitadorDeConcurrencia,
): LimitadorDeConcurrencia => {
  const esperaMaximaMs = opciones.esperaMaximaMs ?? ESPERA_MAXIMA_EN_COLA_MS;
  let enCurso = 0;
  const cola: Esperando[] = [];

  const retryAfter = crearRetryAfter({
    baseSegundos: opciones.retryAfterBaseSeconds,
    azarMaximoSegundos: opciones.retryAfterJitterSeconds,
    ...(opciones.aleatorio ? { aleatorio: opciones.aleatorio } : {}),
  });

  const rechazar = (res: Response, motivo: 'cola_llena' | 'espera_agotada'): void => {
    const segundos = retryAfter();
    opciones.logger.warn('hpp.sync.rechazada_por_carga', { motivo, enCurso, enCola: cola.length });
    res.setHeader('Retry-After', String(segundos));
    responderError(res, 503, 'SERVIDOR_OCUPADO', 'El servicio esta ocupado. Intente de nuevo mas tarde.');
  };

  /** Libera una plaza y le da paso a quien lleva mas tiempo esperando. */
  const liberar = (): void => {
    enCurso -= 1;
    const siguiente = cola.shift();
    if (siguiente) {
      clearTimeout(siguiente.temporizador);
      siguiente.iniciar();
    }
  };

  const middleware: RequestHandler = (_req, res, next) => {
    const ejecutar = (): void => {
      enCurso += 1;
      let liberada = false;
      const soltar = (): void => {
        if (liberada) {
          return;
        }
        liberada = true;
        liberar();
      };
      res.once('finish', soltar);
      res.once('close', soltar);
      next();
    };

    if (enCurso < opciones.maxEnCurso) {
      ejecutar();
      return;
    }
    if (cola.length >= opciones.maxCola) {
      rechazar(res, 'cola_llena');
      return;
    }

    const espera: Esperando = {
      iniciar: ejecutar,
      rechazar: () => {
        rechazar(res, 'espera_agotada');
      },
      temporizador: setTimeout(() => {
        const posicion = cola.indexOf(espera);
        if (posicion >= 0) {
          cola.splice(posicion, 1);
          espera.rechazar();
        }
      }, esperaMaximaMs),
    };
    cola.push(espera);
    // Si el cliente se va mientras espera, se libera su lugar en la cola.
    res.once('close', () => {
      const posicion = cola.indexOf(espera);
      if (posicion >= 0) {
        cola.splice(posicion, 1);
        clearTimeout(espera.temporizador);
      }
    });
  };

  return { middleware, estado: () => ({ enCurso, enCola: cola.length }) };
};
