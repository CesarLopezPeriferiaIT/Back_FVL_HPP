/**
 * Pruebas del reporte de ejecucion `runtime.stats`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import {
  crearReporteDeEjecucion,
  iniciarReporteDeEjecucion,
} from '../../src/shared/runtime-stats.js';
import { loggerSilencioso } from '../helpers/limitador.js';

describe('runtime.stats', () => {
  it('arma el reporte con grupo, peticiones, ciclo de eventos, memoria y uptime', () => {
    const reporte = crearReporteDeEjecucion({
      grupo: () => ({ tamano: 10, disponibles: 6, enUso: 4, enEspera: 1 }),
      peticiones: () => ({ enCurso: 7, enCola: 2 }),
      retrasoDelCiclo: () => ({ p99Ms: 12.5, maxMs: 40 }),
      memoria: () => ({ rss: 150 * 1024 * 1024, heapUsed: 52.34 * 1024 * 1024 }),
      uptimeSegundos: () => 3600.4,
    })();

    expect(reporte).toEqual({
      grupoTamano: 10,
      grupoEnUso: 4,
      grupoDisponibles: 6,
      grupoEnEspera: 1,
      peticionesEnCurso: 7,
      peticionesEnCola: 2,
      retrasoCicloP99Ms: 12.5,
      retrasoCicloMaxMs: 40,
      memoriaRssMb: 150,
      memoriaHeapMb: 52.3,
      uptimeSegundos: 3600,
    });
  });

  it('los reintentos por interbloqueo se informan como lo ocurrido desde el reporte anterior', () => {
    let acumulados = 0;
    const armar = crearReporteDeEjecucion({ reintentosPorInterbloqueo: () => acumulados });
    acumulados = 3;
    expect(armar()['reintentosInterbloqueo']).toBe(3);
    acumulados = 3;
    expect(armar()['reintentosInterbloqueo']).toBe(0);
    acumulados = 8;
    expect(armar()['reintentosInterbloqueo']).toBe(5);
  });

  it('omite lo que no tiene fuente y siempre informa memoria y uptime', () => {
    const reporte = crearReporteDeEjecucion({})();
    expect(Object.keys(reporte).sort()).toEqual(['memoriaHeapMb', 'memoriaRssMb', 'uptimeSegundos']);
  });

  it('escribe un registro runtime.stats en cada intervalo y se puede detener', () => {
    const logger = loggerSilencioso();
    let tarea: (() => void) | undefined;
    let detenido = false;
    const detener = iniciarReporteDeEjecucion({
      logger,
      intervaloSegundos: 60,
      fuentes: { peticiones: () => ({ enCurso: 1, enCola: 0 }), retrasoDelCiclo: () => ({ p99Ms: 0, maxMs: 0 }) },
      programar: (funcion, milisegundos) => {
        expect(milisegundos).toBe(60_000);
        tarea = funcion;
        return {
          detener: () => {
            detenido = true;
          },
        };
      },
    });

    tarea?.();
    expect(logger.info).toHaveBeenCalledWith(
      'runtime.stats',
      expect.objectContaining({ peticionesEnCurso: 1, peticionesEnCola: 0 }),
    );
    detener();
    expect(detenido).toBe(true);
  });

  it('con intervalo 0 no programa nada', () => {
    let programado = false;
    const detener = iniciarReporteDeEjecucion({
      logger: loggerSilencioso(),
      intervaloSegundos: 0,
      fuentes: {},
      programar: () => {
        programado = true;
        return { detener: () => undefined };
      },
    });
    detener();
    expect(programado).toBe(false);
  });
});
