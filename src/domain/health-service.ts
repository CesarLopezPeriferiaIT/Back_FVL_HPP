/**
 * Sondas de salud: `/health` responde si el proceso vive y `/health/ready` si puede atender.
 *
 * La sonda de disponibilidad consulta la base con un tope de tiempo y guarda el resultado unos
 * segundos para que un orquestador que pregunte a menudo no cargue la base. Mientras se apaga, la
 * sonda falla para que el balanceador deje de enviar trafico.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { Logger } from '../shared/logger.js';

/** Respuesta de la sonda de proceso. */
export interface EstadoDeProceso {
  estado: 'ok';
  ambiente: string;
  version: number;
}

/** Respuesta de la sonda de disponibilidad: nunca revela el motivo del fallo. */
export interface EstadoDeDisponibilidad {
  estado: 'ok' | 'no_disponible';
}

export interface HealthService {
  proceso: () => EstadoDeProceso;
  disponibilidad: () => Promise<EstadoDeDisponibilidad>;
  /** Hace fallar la sonda de disponibilidad desde ahora (inicio del apagado). */
  marcarApagado: () => void;
}

export interface HealthServiceDeps {
  ambiente: string;
  version: number;
  /** Comprobacion de la base: debe rechazar si no responde. Sin ella la sonda solo mira el apagado. */
  comprobarBase?: () => Promise<void>;
  /** Tope de la comprobacion de la base, en milisegundos. */
  timeoutMs?: number;
  /** Tiempo que se reutiliza un resultado, en milisegundos. */
  cacheMs?: number;
  logger?: Logger;
  ahora?: () => number;
}

const TIMEOUT_POR_OMISION_MS = 2000;
const CACHE_POR_OMISION_MS = 5000;

/** Rechaza si la promesa no termina antes del tope; el temporizador se cancela al terminar. */
const conTope = async (promesa: Promise<void>, topeMs: number): Promise<void> => {
  let temporizador: NodeJS.Timeout | undefined;
  const agotado = new Promise<never>((_resolver, rechazar) => {
    temporizador = setTimeout(() => {
      rechazar(new Error('La comprobacion de la base agoto su tiempo.'));
    }, topeMs);
  });
  try {
    await Promise.race([promesa, agotado]);
  } finally {
    clearTimeout(temporizador);
  }
};

export const createHealthService = (deps: HealthServiceDeps): HealthService => {
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_POR_OMISION_MS;
  const cacheMs = deps.cacheMs ?? CACHE_POR_OMISION_MS;
  const ahora = deps.ahora ?? Date.now;
  let apagando = false;
  let ultimo: { resultado: EstadoDeDisponibilidad; vigenteHasta: number } | undefined;
  let enCurso: Promise<EstadoDeDisponibilidad> | undefined;

  const comprobar = async (): Promise<EstadoDeDisponibilidad> => {
    if (!deps.comprobarBase) {
      return { estado: 'ok' };
    }
    try {
      await conTope(deps.comprobarBase(), timeoutMs);
      return { estado: 'ok' };
    } catch (error) {
      // El motivo queda solo en el registro del servidor; la respuesta es siempre la misma.
      deps.logger?.warn('READY_FAILED', {
        causa: error instanceof Error ? error.name : 'desconocida',
      });
      return { estado: 'no_disponible' };
    }
  };

  return {
    proceso: () => ({ estado: 'ok', ambiente: deps.ambiente, version: deps.version }),

    disponibilidad: async () => {
      if (apagando) {
        return { estado: 'no_disponible' };
      }
      if (ultimo && ahora() < ultimo.vigenteHasta) {
        return ultimo.resultado;
      }
      // Las consultas que llegan mientras otra comprobacion sigue en curso comparten su resultado.
      enCurso ??= comprobar().then((resultado) => {
        ultimo = { resultado, vigenteHasta: ahora() + cacheMs };
        enCurso = undefined;
        return resultado;
      });
      return apagando ? { estado: 'no_disponible' } : enCurso;
    },

    marcarApagado: () => {
      apagando = true;
    },
  };
};
