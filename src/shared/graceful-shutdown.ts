/**
 * Apagado ordenado: la sonda de disponibilidad falla, el servidor deja de aceptar conexiones, se
 * espera a que terminen las peticiones en curso hasta un limite y se cierran los recursos.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { Logger } from './logger.js';

/** Lo minimo que se necesita de `http.Server`. */
export interface ServidorApagable {
  close: (alTerminar: (error?: Error) => void) => unknown;
  /** Cierra las conexiones inactivas para que `close` no espere a las que mantienen vivas. */
  closeIdleConnections?: () => void;
  /** Cierra todas las conexiones, activas o no: ultimo recurso al agotarse el limite. */
  closeAllConnections?: () => void;
}

export interface OpcionesDeApagado {
  servidor: ServidorApagable;
  /** Hace fallar la sonda de disponibilidad. */
  marcarApagado: () => void;
  /** Libera lo que quede abierto (grupo de conexiones, temporizadores). */
  cerrarRecursos: () => Promise<void>;
  logger: Logger;
  /** Tiempo maximo de espera por las peticiones en curso, en milisegundos. */
  esperaMaximaMs: number;
  /** Termina el proceso; inyectable para las pruebas. */
  salir: (codigo: number) => void;
}

/** Devuelve la funcion que ejecuta el apagado; las senales repetidas se ignoran. */
export const crearApagadoOrdenado = (opciones: OpcionesDeApagado): ((senal: string) => Promise<void>) => {
  let iniciado = false;

  return async (senal: string): Promise<void> => {
    if (iniciado) {
      return;
    }
    iniciado = true;
    opciones.logger.info('SHUTDOWN_STARTED', { senal });
    opciones.marcarApagado();

    let codigo = 0;
    const servidorCerrado = new Promise<void>((resolver) => {
      opciones.servidor.close((error) => {
        if (error) {
          codigo = 1;
          opciones.logger.error('Fallo al cerrar el servidor HTTP', { causa: error.name });
        }
        resolver();
      });
      // Las conexiones sin peticion en curso se cierran ya; las activas terminan su respuesta.
      opciones.servidor.closeIdleConnections?.();
    });

    let temporizador: NodeJS.Timeout | undefined;
    const limite = new Promise<'limite'>((resolver) => {
      temporizador = setTimeout(() => {
        resolver('limite');
      }, opciones.esperaMaximaMs);
    });
    const resultado = await Promise.race([servidorCerrado.then(() => 'cerrado' as const), limite]);
    clearTimeout(temporizador);

    if (resultado === 'limite') {
      codigo = 1;
      opciones.logger.warn('Se agoto la espera del apagado; se cierran las conexiones restantes', {
        esperaMaximaMs: opciones.esperaMaximaMs,
      });
      opciones.servidor.closeAllConnections?.();
    }

    try {
      await opciones.cerrarRecursos();
    } catch (error) {
      codigo = 1;
      opciones.logger.error('No fue posible cerrar los recursos', {
        causa: error instanceof Error ? error.name : 'desconocida',
      });
    }
    opciones.salir(codigo);
  };
};
