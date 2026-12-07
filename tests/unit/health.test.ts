/**
 * Pruebas de las sondas de salud: proceso, disponibilidad con cache y tope, y apagado.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { createHealthService } from '../../src/domain/health-service.js';
import { crearHealthController } from '../../src/http/controllers/health.controller.js';
import {
  crearPeticionFalsa,
  crearRespuestaFalsa,
  ejecutarMiddleware,
} from '../helpers/http-doubles.js';
import { loggerSilencioso } from '../helpers/limitador.js';

const base = (
  extra: Partial<Parameters<typeof createHealthService>[0]> = {},
): Parameters<typeof createHealthService>[0] => ({
  ambiente: 'dev',
  version: 1,
  ...extra,
});

/** Base falsa que cuenta las comprobaciones y se puede hacer fallar o colgar. */
const baseFalsa = (): {
  comprobarBase: () => Promise<void>;
  llamadas: () => number;
  fallar: (valor: boolean) => void;
  colgar: (valor: boolean) => void;
} => {
  let llamadas = 0;
  let falla = false;
  let cuelga = false;
  return {
    comprobarBase: async () => {
      llamadas += 1;
      if (cuelga) {
        await new Promise<void>(() => undefined);
      }
      if (falla) {
        throw new Error('base caida con datos internos');
      }
    },
    llamadas: () => llamadas,
    fallar: (valor) => {
      falla = valor;
    },
    colgar: (valor) => {
      cuelga = valor;
    },
  };
};

describe('sonda de proceso', () => {
  it('responde ok con ambiente y version sin consultar la base', () => {
    const falsa = baseFalsa();
    const salud = createHealthService(base({ comprobarBase: falsa.comprobarBase }));
    expect(salud.proceso()).toEqual({ estado: 'ok', ambiente: 'dev', version: 1 });
    expect(falsa.llamadas()).toBe(0);
  });
});

describe('sonda de disponibilidad', () => {
  it('sin comprobacion de base solo depende del apagado', async () => {
    const salud = createHealthService(base());
    expect(await salud.disponibilidad()).toEqual({ estado: 'ok' });
    salud.marcarApagado();
    expect(await salud.disponibilidad()).toEqual({ estado: 'no_disponible' });
  });

  it('reutiliza el resultado durante la ventana de cache y vuelve a consultar al vencer', async () => {
    const falsa = baseFalsa();
    let reloj = 1000;
    const salud = createHealthService(
      base({ comprobarBase: falsa.comprobarBase, cacheMs: 5000, ahora: () => reloj }),
    );

    await salud.disponibilidad();
    reloj += 4999;
    await salud.disponibilidad();
    expect(falsa.llamadas()).toBe(1);

    reloj += 2;
    await salud.disponibilidad();
    expect(falsa.llamadas()).toBe(2);
  });

  it('las consultas simultaneas comparten una sola comprobacion', async () => {
    const falsa = baseFalsa();
    const salud = createHealthService(base({ comprobarBase: falsa.comprobarBase }));
    const resultados = await Promise.all(Array.from({ length: 20 }, () => salud.disponibilidad()));
    expect(falsa.llamadas()).toBe(1);
    expect(resultados.every((r) => r.estado === 'ok')).toBe(true);
  });

  it('una base que falla da no_disponible y el motivo solo queda en el registro', async () => {
    const falsa = baseFalsa();
    falsa.fallar(true);
    const logger = loggerSilencioso();
    const salud = createHealthService(base({ comprobarBase: falsa.comprobarBase, logger }));

    expect(await salud.disponibilidad()).toEqual({ estado: 'no_disponible' });
    expect(logger.warn).toHaveBeenCalledWith('READY_FAILED', { causa: 'Error' });
  });

  it('una base que no responde da no_disponible al agotar el tope', async () => {
    const falsa = baseFalsa();
    falsa.colgar(true);
    const salud = createHealthService(base({ comprobarBase: falsa.comprobarBase, timeoutMs: 20 }));
    expect(await salud.disponibilidad()).toEqual({ estado: 'no_disponible' });
  });

  it('se recupera cuando la base vuelve y vence la cache', async () => {
    const falsa = baseFalsa();
    falsa.fallar(true);
    let reloj = 0;
    const salud = createHealthService(
      base({ comprobarBase: falsa.comprobarBase, cacheMs: 100, ahora: () => reloj }),
    );
    expect((await salud.disponibilidad()).estado).toBe('no_disponible');
    falsa.fallar(false);
    expect((await salud.disponibilidad()).estado).toBe('no_disponible');
    reloj += 101;
    expect((await salud.disponibilidad()).estado).toBe('ok');
  });

  it('al apagarse falla de inmediato aunque el resultado en cache sea ok', async () => {
    const falsa = baseFalsa();
    const salud = createHealthService(base({ comprobarBase: falsa.comprobarBase }));
    expect((await salud.disponibilidad()).estado).toBe('ok');
    salud.marcarApagado();
    expect((await salud.disponibilidad()).estado).toBe('no_disponible');
  });
});

describe('manejadores de las sondas', () => {
  const ejecutar = async (
    salud: ReturnType<typeof createHealthService>,
    cual: 'proceso' | 'disponibilidad',
  ): Promise<{ estado: number | undefined; cuerpo: unknown; cabeceras: Record<string, string> }> => {
    const controlador = crearHealthController(salud);
    const respuesta = crearRespuestaFalsa();
    await ejecutarMiddleware(controlador[cual], crearPeticionFalsa(), respuesta.respuesta);
    return {
      estado: respuesta.estado(),
      cuerpo: respuesta.cuerpo(),
      cabeceras: respuesta.cabeceras(),
    };
  };

  it('/health responde con el mismo cuerpo que usaba antes', async () => {
    const salud = createHealthService(base());
    const { estado, cuerpo } = await ejecutar(salud, 'proceso');
    expect(estado).toBe(200);
    expect(cuerpo).toEqual({
      message: 'Servicio saludable.',
      error: null,
      code: 0,
      data: { estado: 'ok', ambiente: 'dev', version: 1 },
    });
  });

  it('/health/ready responde solo el estado cuando esta lista', async () => {
    const salud = createHealthService(base());
    const { estado, cuerpo } = await ejecutar(salud, 'disponibilidad');
    expect(estado).toBe(200);
    expect(cuerpo).toMatchObject({ error: null, data: { estado: 'ok' } });
    expect(Object.keys((cuerpo as { data: object }).data)).toEqual(['estado']);
  });

  it('/health/ready responde 503 con Retry-After y sin detalles cuando no esta lista', async () => {
    const falsa = baseFalsa();
    falsa.fallar(true);
    const salud = createHealthService(base({ comprobarBase: falsa.comprobarBase }));
    const { estado, cuerpo, cabeceras } = await ejecutar(salud, 'disponibilidad');
    expect(estado).toBe(503);
    expect(cabeceras['retry-after']).toBe('5');
    expect(cuerpo).toEqual({
      message: 'El servicio no esta disponible.',
      error: { codigo: 'NO_DISPONIBLE', detalles: [] },
      code: 503,
      data: null,
    });
    expect(JSON.stringify(cuerpo)).not.toContain('base caida');
  });
});
