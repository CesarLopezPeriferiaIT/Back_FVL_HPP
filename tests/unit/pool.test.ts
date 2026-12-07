/**
 * Verify the SQL Server connection pool is created and closed with the expected settings.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.1.0
 */
import { describe, expect, it, vi } from 'vitest';
import { configDePrueba } from '../helpers/config.js';

const { connectSpy, closeSpy } = vi.hoisted(() => ({
  connectSpy: vi.fn(async () => undefined),
  closeSpy: vi.fn(async () => undefined),
}));

vi.mock('mssql', () => {
  class ConnectionPool {
    config: unknown;
    connect = connectSpy;
    close = closeSpy;

    constructor(config: unknown) {
      this.config = config;
    }
  }

  return { default: { ConnectionPool }, ConnectionPool };
});

const { closePool, createPool } = await import('../../src/infrastructure/database/pool.js');

interface PoolSimulado {
  config: {
    server: string;
    port: number;
    database: string;
    user: string;
    encrypt: boolean;
    trustServerCertificate: boolean;
    requestTimeout: number;
    options: { encrypt: boolean; trustServerCertificate: boolean };
    pool: { max: number; min: number; acquireTimeoutMillis: number };
  };
}

describe('pool de SQL Server', () => {
  it('conecta con la configuracion de la base de datos y el cifrado activo', async () => {
    connectSpy.mockClear();

    const pool = await createPool(configDePrueba());

    expect(connectSpy).toHaveBeenCalledTimes(1);
    const configuracion = (pool as unknown as PoolSimulado).config;
    expect(configuracion.server).toBe('localhost');
    expect(configuracion.port).toBe(1433);
    expect(configuracion.database).toBe('BD_CONTROL_PRENATAL');
    expect(configuracion.user).toBe('fvl_hpp_app');
    expect(configuracion.options.encrypt).toBe(true);
    expect(configuracion.options.trustServerCertificate).toBe(true);
    expect(configuracion.pool.max).toBe(5);
  });

  it('mantiene el minimo de conexiones y corta las consultas por tiempo', async () => {
    const base = configDePrueba();
    const pool = await createPool({
      ...base,
      db: { ...base.db, poolMin: 2, queryTimeoutMs: 1234, poolAcquireTimeoutMs: 4321 },
    });

    const configuracion = (pool as unknown as PoolSimulado).config;
    expect(configuracion.pool.min).toBe(2);
    expect(configuracion.requestTimeout).toBe(1234);
    expect(configuracion.pool.acquireTimeoutMillis).toBe(4321);
  });

  it('cierra el pool liberando los recursos del proceso', async () => {
    closeSpy.mockClear();

    const pool = await createPool(configDePrueba());
    await closePool(pool);

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
