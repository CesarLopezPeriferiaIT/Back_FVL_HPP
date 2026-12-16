/**
 * Verifica la configuracion tipada del servicio HPP: valores por omision del catalogo, valores
 * definidos en el entorno, valores invalidos, las variables compartidas con login y el resumen sin
 * secretos que se escribe en el registro de arranque.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { configSegura, loadConfig } from '../../src/config/env.js';
import { parDePrueba } from '../helpers/llaves.js';

const SECRETO = 'secreto-jwt-que-nunca-debe-salir-en-el-registro';
const CLAVE_DB = 'clave-de-base-que-nunca-debe-salir-en-el-registro';

const entorno = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  APP_ENV: 'dev',
  JWT_PUBLIC_KEY: parDePrueba(0).publicaPem,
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

  it('exige la llave publica de los tokens (o el secreto obsoleto de 32 caracteres) y la base', () => {
    expect(() => loadConfig(sin(entorno(), 'JWT_PUBLIC_KEY'))).toThrow('JWT_PUBLIC_KEY');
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
      publicKeys: [parDePrueba(0).publicaPem.trim()],
      issuer: 'fvl-login',
      audience: 'fvl-clients',
    });
    expect(config.jwt.accessSecret).toBeUndefined();
    expect(config).not.toHaveProperty('mail');
    expect(config).not.toHaveProperty('rateLimit');
  });

  it('rechaza un minimo de conexiones mayor que el maximo', () => {
    expect(() => loadConfig(entorno({ DB_POOL_MIN: '11', DB_POOL_MAX: '10' }))).toThrow(
      'DB_POOL_MIN',
    );
  });

  it('el resumen de arranque no contiene secretos, servidores ni credenciales', () => {
    const resumen = JSON.stringify(
      configSegura(loadConfig(entorno({ JWT_ACCESS_SECRET: SECRETO }))),
    );
    for (const prohibido of [
      SECRETO,
      CLAVE_DB,
      'servidor-interno',
      'usuario',
      'prueba',
      'BEGIN PUBLIC KEY',
    ]) {
      expect(resumen).not.toContain(prohibido);
    }
    expect(resumen).toContain('"syncMaxBodyBytes":1048576');
  });
});

describe('llaves publicas de los tokens en la configuracion', () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'llaves-jwt-hpp-'));
  afterAll(() => {
    rmSync(carpeta, { recursive: true, force: true });
  });

  const archivo = (nombre: string, contenido: string): string => {
    const ruta = join(carpeta, nombre);
    writeFileSync(ruta, contenido, { mode: 0o600 });
    return ruta;
  };
  const publica = (indice = 0): string => parDePrueba(indice).publicaPem;
  const sinLlave = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv =>
    entorno({ JWT_PUBLIC_KEY: undefined, ...extra });

  it('acepta la llave publica con saltos de linea literales', () => {
    const enUnaLinea = publica().trim().replace(/\n/g, '\\n');
    const config = loadConfig(entorno({ JWT_PUBLIC_KEY: enUnaLinea }));

    expect(config.jwt.publicKeys).toHaveLength(1);
  });

  it('acepta la llave publica desde un archivo', () => {
    const ruta = archivo('publica.pem', publica());

    expect(loadConfig(sinLlave({ JWT_PUBLIC_KEY_FILE: ruta })).jwt.publicKeys).toEqual([
      publica().trim(),
    ]);
  });

  it('rechaza definir la variable y el archivo a la vez', () => {
    const ruta = archivo('doble.pem', publica());

    expect(() => loadConfig(entorno({ JWT_PUBLIC_KEY_FILE: ruta }))).toThrow('no las dos');
  });

  it('informa el archivo ilegible', () => {
    expect(() =>
      loadConfig(sinLlave({ JWT_PUBLIC_KEY_FILE: join(carpeta, 'no-existe.pem') })),
    ).toThrow('JWT_PUBLIC_KEY_FILE');
  });

  it('acepta varias llaves seguidas, la vigente y la anterior', () => {
    const config = loadConfig(entorno({ JWT_PUBLIC_KEY: `${publica(1)}\n${publica(0)}` }));

    expect(config.jwt.publicKeys).toHaveLength(2);
  });

  it('trata variables vacias como no definidas', () => {
    expect(() => loadConfig(entorno({ JWT_PUBLIC_KEY: '', JWT_ACCESS_SECRET: '' }))).toThrow(
      'JWT_PUBLIC_KEY',
    );
  });

  it('rechaza texto sin ningun bloque PEM y llaves que no se pueden leer', () => {
    expect(() => loadConfig(entorno({ JWT_PUBLIC_KEY: 'texto-sin-pem' }))).toThrow(
      'ninguna llave publica',
    );
    expect(() =>
      loadConfig(
        entorno({ JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----' }),
      ),
    ).toThrow('JWT_PUBLIC_KEY');
  });

  it('rechaza una llave RSA de menos de 2048 bits', () => {
    expect(() => loadConfig(entorno({ JWT_PUBLIC_KEY: parDePrueba(7, 1024).publicaPem }))).toThrow(
      '2048',
    );
  });

  it('admite el secreto obsoleto como transicion fuera de prd, sin llave publica', () => {
    const config = loadConfig(sinLlave({ JWT_ACCESS_SECRET: SECRETO }));

    expect(config.jwt.publicKeys).toEqual([]);
    expect(config.jwt.accessSecret).toBe(SECRETO);
  });

  it('en prd exige la llave publica y no admite el secreto obsoleto', () => {
    expect(() => loadConfig(sinLlave({ APP_ENV: 'prd', JWT_ACCESS_SECRET: SECRETO }))).toThrow(
      'prd',
    );
    expect(() => loadConfig(entorno({ APP_ENV: 'prd', JWT_ACCESS_SECRET: SECRETO }))).toThrow(
      'prd',
    );
    expect(loadConfig(entorno({ APP_ENV: 'prd' })).ambiente).toBe('prd');
  });

  it('el resumen de arranque dice con que se verifica, sin mostrar llaves', () => {
    expect(configSegura(loadConfig(entorno()))).toMatchObject({
      jwtVerificacion: 'RS256',
      jwtLlavesPublicas: 1,
    });
    expect(configSegura(loadConfig(entorno({ JWT_ACCESS_SECRET: SECRETO })))).toMatchObject({
      jwtVerificacion: 'RS256+HS256-obsoleto',
    });
    expect(configSegura(loadConfig(sinLlave({ JWT_ACCESS_SECRET: SECRETO })))).toMatchObject({
      jwtVerificacion: 'HS256-obsoleto',
      jwtLlavesPublicas: 0,
    });
  });
});
