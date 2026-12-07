/**
 * Reporte periodico de ejecucion (`runtime.stats`): la saturacion del servicio sale de aqui.
 *
 * Cada intervalo escribe un registro con el uso del grupo de conexiones, las peticiones en curso y
 * en cola, el retraso del ciclo de eventos, la memoria y los reintentos por interbloqueo ocurridos
 * desde el reporte anterior. Solo contiene numeros: nunca datos de peticiones.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Logger } from './logger.js';

export interface UsoDelGrupo {
  tamano: number;
  disponibles: number;
  enUso: number;
  enEspera: number;
}

export interface RetrasoDelCiclo {
  /** Percentil 99 del retraso desde el reporte anterior, en milisegundos. */
  p99Ms: number;
  maxMs: number;
}

export interface FuentesDeEstadisticas {
  grupo?: () => UsoDelGrupo;
  peticiones?: () => { enCurso: number; enCola: number };
  /** Reintentos por interbloqueo acumulados desde el arranque. */
  reintentosPorInterbloqueo?: () => number;
  /** Mide y reinicia el retraso del ciclo de eventos. Por omision usa `perf_hooks`. */
  retrasoDelCiclo?: () => RetrasoDelCiclo;
  memoria?: () => { rss: number; heapUsed: number };
  uptimeSegundos?: () => number;
}

const aMegabytes = (bytes: number): number => Math.round((bytes / (1024 * 1024)) * 10) / 10;

const aMilisegundos = (nanosegundos: number): number =>
  Number.isFinite(nanosegundos) ? Math.round((nanosegundos / 1e6) * 10) / 10 : 0;

/** Medidor del ciclo de eventos basado en `perf_hooks`: devuelve la lectura y la reinicia. */
export const medidorDeCicloDeEventos = (): (() => RetrasoDelCiclo) => {
  const histograma = monitorEventLoopDelay({ resolution: 20 });
  histograma.enable();
  return () => {
    const lectura = { p99Ms: aMilisegundos(histograma.percentile(99)), maxMs: aMilisegundos(histograma.max) };
    histograma.reset();
    return lectura;
  };
};

/** Construye la funcion que arma el contenido de un reporte (los reintentos se informan como delta). */
export const crearReporteDeEjecucion = (
  fuentes: FuentesDeEstadisticas,
): (() => Record<string, number>) => {
  let reintentosAnteriores = 0;
  const memoria = fuentes.memoria ?? ((): { rss: number; heapUsed: number } => process.memoryUsage());
  const uptime = fuentes.uptimeSegundos ?? ((): number => process.uptime());

  return () => {
    const reporte: Record<string, number> = {};
    const grupo = fuentes.grupo?.();
    if (grupo) {
      reporte['grupoTamano'] = grupo.tamano;
      reporte['grupoEnUso'] = grupo.enUso;
      reporte['grupoDisponibles'] = grupo.disponibles;
      reporte['grupoEnEspera'] = grupo.enEspera;
    }
    const peticiones = fuentes.peticiones?.();
    if (peticiones) {
      reporte['peticionesEnCurso'] = peticiones.enCurso;
      reporte['peticionesEnCola'] = peticiones.enCola;
    }
    const retraso = fuentes.retrasoDelCiclo?.();
    if (retraso) {
      reporte['retrasoCicloP99Ms'] = retraso.p99Ms;
      reporte['retrasoCicloMaxMs'] = retraso.maxMs;
    }
    const acumulados = fuentes.reintentosPorInterbloqueo?.();
    if (acumulados !== undefined) {
      reporte['reintentosInterbloqueo'] = acumulados - reintentosAnteriores;
      reintentosAnteriores = acumulados;
    }
    const uso = memoria();
    reporte['memoriaRssMb'] = aMegabytes(uso.rss);
    reporte['memoriaHeapMb'] = aMegabytes(uso.heapUsed);
    reporte['uptimeSegundos'] = Math.round(uptime());
    return reporte;
  };
};

export interface OpcionesDelReporte {
  logger: Logger;
  /** Intervalo en segundos; 0 desactiva el reporte. */
  intervaloSegundos: number;
  fuentes: FuentesDeEstadisticas;
  /** Inyectables para las pruebas. */
  programar?: (tarea: () => void, milisegundos: number) => { detener: () => void };
}

const programarReal = (tarea: () => void, milisegundos: number): { detener: () => void } => {
  const temporizador = setInterval(tarea, milisegundos);
  // El reporte nunca debe impedir que el proceso termine.
  temporizador.unref();
  return {
    detener: () => {
      clearInterval(temporizador);
    },
  };
};

/**
 * Inicia el reporte periodico y devuelve la funcion que lo detiene.
 */
export const iniciarReporteDeEjecucion = (opciones: OpcionesDelReporte): (() => void) => {
  if (opciones.intervaloSegundos <= 0) {
    return () => undefined;
  }
  const fuentes: FuentesDeEstadisticas = {
    ...opciones.fuentes,
    retrasoDelCiclo: opciones.fuentes.retrasoDelCiclo ?? medidorDeCicloDeEventos(),
  };
  const armar = crearReporteDeEjecucion(fuentes);
  const programar = opciones.programar ?? programarReal;
  const tarea = programar(() => {
    opciones.logger.info('runtime.stats', armar());
  }, opciones.intervaloSegundos * 1000);
  return tarea.detener;
};
