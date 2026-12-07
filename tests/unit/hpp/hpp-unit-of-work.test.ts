/**
 * Pruebas de la unidad de trabajo SQL del modulo hpp con transacciones falsas: ciclo de vida,
 * reintentos por interbloqueo, limites de tiempo y traduccion de errores del driver.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it, vi } from 'vitest';
import { CarreraDeEscritura } from '../../../src/domain/hpp/errors.js';
import { createHppUnitOfWork } from '../../../src/infrastructure/database/hpp-unit-of-work.js';
import { AppError } from '../../../src/shared/errors.js';
import type { Logger } from '../../../src/shared/logger.js';
import { atencionDePrueba } from '../../helpers/hpp-in-memory.js';
import { crearTransaccionesFalsas, errorDeDriver } from '../../helpers/hpp-sql-doubles.js';
import type { OpcionesTransaccionesFalsas } from '../../helpers/hpp-sql-doubles.js';

const loggerSilencioso = (): Logger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
});

const montar = (
  opciones: OpcionesTransaccionesFalsas = {},
  extra: {
    ahora?: () => number;
    transactionTimeoutMs?: number;
    alReintentar?: () => void;
  } = {},
): {
  falsas: ReturnType<typeof crearTransaccionesFalsas>;
  esperas: number[];
  logger: Logger;
  ejecutar: ReturnType<typeof createHppUnitOfWork>['ejecutar'];
} => {
  const falsas = crearTransaccionesFalsas(opciones);
  const esperas: number[] = [];
  const logger = loggerSilencioso();
  const unidad = createHppUnitOfWork({
    transacciones: falsas.fabrica,
    logger,
    transactionTimeoutMs: extra.transactionTimeoutMs ?? 10_000,
    lockTimeoutMs: 5000,
    ...(extra.ahora ? { ahora: extra.ahora } : {}),
    ...(extra.alReintentar ? { alReintentarPorInterbloqueo: extra.alReintentar } : {}),
    esperar: async (ms) => {
      esperas.push(ms);
    },
  });
  return { falsas, esperas, logger, ejecutar: unidad.ejecutar.bind(unidad) };
};

describe('ciclo de vida de la transaccion', () => {
  it('abre, fija XACT_ABORT y LOCK_TIMEOUT, ejecuta, restaura la sesion y confirma', async () => {
    const { falsas, ejecutar } = montar();

    const resultado = await ejecutar(async (repositorios) => {
      await repositorios.atenciones.cargarBloqueando(atencionDePrueba().episodioId);
      return 'listo';
    });

    expect(resultado).toBe('listo');
    expect(falsas.ciclo).toEqual(['iniciar', 'confirmar']);
    const textos = falsas.consultas.map((c) => c.sql);
    expect(textos[0]).toBe('SET XACT_ABORT ON; SET LOCK_TIMEOUT 5000;');
    expect(textos[1]).toContain('UPDLOCK, HOLDLOCK');
    expect(textos[2]).toBe('SET XACT_ABORT OFF; SET LOCK_TIMEOUT -1;');
  });

  it('si el trabajo falla revierte, restaura la sesion y relanza el mismo error de negocio', async () => {
    const { falsas, ejecutar } = montar();
    const negocio = new AppError('PRUEBA', 'Fallo de negocio', 422);

    await expect(ejecutar(() => Promise.reject(negocio))).rejects.toBe(negocio);

    expect(falsas.ciclo).toEqual(['iniciar', 'revertir']);
    expect(falsas.consultas.map((c) => c.sql)).toContain(
      'SET XACT_ABORT OFF; SET LOCK_TIMEOUT -1;',
    );
  });

  it('un fallo al revertir no oculta el error original', async () => {
    const { logger, ejecutar } = montar({ fallarAlRevertir: new Error('conexion perdida') });
    const negocio = new AppError('PRUEBA', 'Fallo de negocio', 422);

    await expect(ejecutar(() => Promise.reject(negocio))).rejects.toBe(negocio);
    expect(logger.warn).toHaveBeenCalledWith('hpp.reversa_fallida', expect.anything());
  });

  it('un fallo al confirmar revierte y se traduce', async () => {
    const { falsas, ejecutar } = montar({
      fallarAlConfirmar: () => errorDeDriver({ code: 'ESOCKET' }),
    });
    await expect(ejecutar(async () => 1)).rejects.toMatchObject({
      codigo: 'BASE_NO_DISPONIBLE',
      status: 503,
    });
    expect(falsas.ciclo).toEqual(['iniciar', 'revertir']);
  });
});

describe('interbloqueos', () => {
  it('repite hasta dos veces y termina bien si la tercera sale', async () => {
    const { falsas, esperas, ejecutar } = montar({
      fallarAlIniciar: (n) => (n <= 2 ? errorDeDriver({ number: 1205 }) : undefined),
    });

    const resultado = await ejecutar(async () => 'ok');

    expect(resultado).toBe('ok');
    expect(falsas.creadas()).toBe(3);
    expect(esperas).toEqual([50, 100]);
  });

  it('avisa cada reintento para el reporte de ejecucion, pero no el error final', async () => {
    let avisos = 0;
    const alReintentar = (): void => {
      avisos += 1;
    };
    const interbloqueo = errorDeDriver({ number: 1205 });
    const { ejecutar } = montar({ fallarAlIniciar: () => interbloqueo }, { alReintentar });

    await expect(ejecutar(async () => 'ok')).rejects.toBe(interbloqueo);
    expect(avisos).toBe(2);
  });

  it('no repite mas de dos veces: la tercera victima sale como error', async () => {
    const interbloqueo = errorDeDriver({ number: 1205 });
    const { falsas, ejecutar } = montar({ fallarAlIniciar: () => interbloqueo });

    await expect(ejecutar(async () => 'ok')).rejects.toBe(interbloqueo);
    expect(falsas.creadas()).toBe(3);
  });

  it('el interbloqueo dentro del trabajo tambien se repite con una transaccion nueva', async () => {
    const { falsas, ejecutar } = montar();
    let intentos = 0;
    const resultado = await ejecutar(async () => {
      intentos += 1;
      if (intentos === 1) {
        throw errorDeDriver({ number: 1205 });
      }
      return intentos;
    });
    expect(resultado).toBe(2);
    expect(falsas.ciclo).toEqual(['iniciar', 'revertir', 'iniciar', 'confirmar']);
  });
});

describe('traduccion de errores del driver', () => {
  it.each([2627, 2601])(
    'la clave duplicada %i es una carrera de escritura',
    async (numero: number) => {
      const { ejecutar } = montar();
      await expect(
        ejecutar(() => Promise.reject(errorDeDriver({ number: numero }))),
      ).rejects.toBeInstanceOf(CarreraDeEscritura);
    },
  );

  it('una carrera de escritura de un repositorio pasa sin cambio', async () => {
    const { ejecutar } = montar();
    const carrera = new CarreraDeEscritura();
    await expect(ejecutar(() => Promise.reject(carrera))).rejects.toBe(carrera);
  });

  it('una referencia inexistente (547) responde 422', async () => {
    const { ejecutar } = montar();
    await expect(
      ejecutar(() => Promise.reject(errorDeDriver({ number: 547 }))),
    ).rejects.toMatchObject({
      codigo: 'HPP_REFERENCIA_INVALIDA',
      status: 422,
    });
  });

  it.each([{ code: 'ETIMEOUT' }, { code: 'ECONNCLOSED' }, { number: 1222 }])(
    'una base que no responde (%j) responde 503',
    async (datos: { code?: string; number?: number }) => {
      const { ejecutar, logger } = montar();
      await expect(ejecutar(() => Promise.reject(errorDeDriver(datos)))).rejects.toMatchObject({
        codigo: 'BASE_NO_DISPONIBLE',
        status: 503,
      });
      expect(logger.warn).toHaveBeenCalledWith('hpp.base_no_disponible', expect.anything());
    },
  );

  it('un error desconocido llega tal cual y uno que no es Error se envuelve', async () => {
    const { ejecutar } = montar();
    const raro = new Error('inesperado');
    await expect(ejecutar(() => Promise.reject(raro))).rejects.toBe(raro);
    // Prueba deliberada: el rechazo no es un Error.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    await expect(ejecutar(() => Promise.reject('texto'))).rejects.toThrow('texto');
  });
});

describe('limite de la transaccion', () => {
  it('pasado el limite no se emiten mas consultas y responde 503', async () => {
    let reloj = 1_000;
    const { falsas, ejecutar } = montar({}, { ahora: () => reloj, transactionTimeoutMs: 10_000 });

    await expect(
      ejecutar(async (repositorios) => {
        await repositorios.atenciones.cargarBloqueando(atencionDePrueba().episodioId);
        reloj += 10_001;
        await repositorios.atenciones.versionDe(atencionDePrueba().visitaId);
      }),
    ).rejects.toMatchObject({ codigo: 'BASE_NO_DISPONIBLE', status: 503 });

    expect(falsas.consultas.some((c) => c.sql.includes('version_fila FROM dbo.mat_visita'))).toBe(
      false,
    );
    expect(falsas.ciclo).toEqual(['iniciar', 'revertir']);
  });

  it('exige enteros no negativos para los limites que se interpolan en SET', () => {
    const base = {
      transacciones: crearTransaccionesFalsas().fabrica,
      logger: loggerSilencioso(),
      transactionTimeoutMs: 10_000,
    };
    for (const invalido of [-1, 1.5, Number.NaN]) {
      expect(() => createHppUnitOfWork({ ...base, lockTimeoutMs: invalido })).toThrow(RangeError);
    }
    expect(() =>
      createHppUnitOfWork({ ...base, lockTimeoutMs: 5000, transactionTimeoutMs: -5 }),
    ).toThrow(RangeError);
  });
});
