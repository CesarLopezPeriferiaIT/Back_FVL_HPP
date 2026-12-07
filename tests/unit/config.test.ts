/**
 * Verifica la configuracion tipada del servicio HPP: valores por omision del catalogo, valores
 * definidos en el entorno, valores invalidos, las variables compartidas con login y el resumen sin
 * secretos que se escribe en el registro de arranque.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { configSegura, loadConfig } from '../../src/config/env.js';

const SECRETO = 'secreto-jwt-que-nunca-debe-salir-en-el-registro';
const CLAVE_DB = 'clave-de-base-que-nunca-debe-salir-en-el-registro';

const entorno = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  APP_ENV: 'dev',
  JWT_ACCESS_SECRET: SECRETO,
  DB_SERVER: 'servidor-interno',
  DB_DATABASE: 'prueba',
  DB_USER: 'usuario',
  DB_PASSWORD: CLAVE_DB,
  ...extra,
});

/** El mismo entorno sin la variable indicada. */
const sin = (env: NodeJS.ProcessEnv, nombre: string): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([clave]) => clave !== nombre));

describe('configuracion del servicio HPP', () => {
  it('usa los valores del catalogo cuando no se define nada', () => {
    const config = loadConfig(entorno());
    expect(config.db).toMatchObject({
      poolMin: 2,
      queryTimeoutMs: 5000,
      transactionTimeoutMs: 10000,
      lockTimeoutMs: 5000,
    });
    expect(config.http.requestTimeoutMs).toBe(15000);
    expect(config.sync).toEqual({
      maxBodyBytes: 1_048_576,
      maxInflight: 25,
      queueMax: 50,
      ratePerInstallation: 60,
      retryAfterBaseSeconds: 30,
      retryAfterJitterSeconds: 10,
    });
    expect(config.probes).toEqual({ readyTimeoutMs: 2000, readyCacheMs: 5000 });
    expect(config.shutdown.graceMs).toBe(15000);
    expect(config.runtimeStats.intervalSeconds).toBe(60);
  });

  it('toma los valores definidos en el entorno', () => {
    const config = loadConfig(
      entorno({
        DB_POOL_MIN: '0',
        DB_QUERY_TIMEOUT_MS: '1234',
        HPP_SYNC_MAX_BODY_BYTES: '2048',
        HPP_SYNC_QUEUE_MAX: '0',
        RATE_LIMIT_SYNC_PER_INSTALLATION: '7',
        RETRY_AFTER_JITTER_SECONDS: '0',
        READY_CACHE_MS: '0',
        RUNTIME_STATS_INTERVAL_SECONDS: '0',
      }),
    );
    expect(config.db.poolMin).toBe(0);
    expect(config.db.queryTimeoutMs).toBe(1234);
    expect(config.sync).toMatchObject({
      maxBodyBytes: 2048,
      queueMax: 0,
      ratePerInstallation: 7,
      retryAfterJitterSeconds: 0,
    });
    expect(config.probes.readyCacheMs).toBe(0);
    expect(config.runtimeStats.intervalSeconds).toBe(0);
  });

  it.each([
    ['DB_QUERY_TIMEOUT_MS', '0'],
    ['DB_TRANSACTION_TIMEOUT_MS', '-1'],
    ['DB_LOCK_TIMEOUT_MS', 'abc'],
    ['HPP_SYNC_MAX_BODY_BYTES', '0'],
    ['HPP_SYNC_MAX_BODY_BYTES', String(11 * 1_048_576)],
    ['HPP_SYNC_MAX_INFLIGHT', '0'],
    ['RATE_LIMIT_SYNC_PER_INSTALLATION', '0'],
    ['RETRY_AFTER_BASE_SECONDS', '0'],
    ['SHUTDOWN_GRACE_MS', '1.5'],
  ])('rechaza %s=%s', (nombre, valor) => {
    expect(() => loadConfig(entorno({ [nombre]: valor }))).toThrow(nombre);
  });

  it('exige el secreto de los tokens, de al menos 32 caracteres, y los datos de la base', () => {
    expect(() => loadConfig(sin(entorno(), 'JWT_ACCESS_SECRET'))).toThrow('JWT_ACCESS_SECRET');
    expect(() => loadConfig(entorno({ JWT_ACCESS_SECRET: 'demasiado-corto' }))).toThrow(
      'JWT_ACCESS_SECRET',
    );
    for (const nombre of ['DB_SERVER', 'DB_DATABASE', 'DB_USER', 'DB_PASSWORD']) {
      expect(() => loadConfig(sin(entorno(), nombre))).toThrow(nombre);
    }
  });

  it('usa por omision el emisor y la audiencia de login y no pide variables de correo', () => {
    const config = loadConfig(entorno());
    expect(config.jwt).toEqual({
      accessSecret: SECRETO,
      issuer: 'fvl-login',
      audience: 'fvl-clients',
    });
    expect(config).not.toHaveProperty('mail');
    expect(config).not.toHaveProperty('rateLimit');
  });

  it('rechaza un minimo de conexiones mayor que el maximo', () => {
    expect(() => loadConfig(entorno({ DB_POOL_MIN: '11', DB_POOL_MAX: '10' }))).toThrow(
      'DB_POOL_MIN',
    );
  });

  it('el resumen de arranque no contiene secretos, servidores ni credenciales', () => {
    const resumen = JSON.stringify(configSegura(loadConfig(entorno())));
    for (const prohibido of [SECRETO, CLAVE_DB, 'servidor-interno', 'usuario', 'prueba']) {
      expect(resumen).not.toContain(prohibido);
    }
    expect(resumen).toContain('"syncMaxBodyBytes":1048576');
  });
});
