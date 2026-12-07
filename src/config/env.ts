/**
 * Carga y valida la configuracion del servicio desde variables de entorno.
 *
 * La validacion falla de forma explicita cuando falta un valor obligatorio o un secreto no alcanza
 * la longitud minima, porque los lineamientos prohiben valores por omision en los ambientes de
 * despliegue.
 *
 * Este servicio comparte con `Back_FVL_Login` el secreto de los tokens de acceso (`JWT_ACCESS_SECRET`),
 * el emisor y la audiencia, y la base de datos: los tres deben coincidir con los de login.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { z } from 'zod';

/** Ambientes en los que puede ejecutarse el servicio. */
export type Ambiente = 'dev' | 'qas' | 'prd';

/** Niveles de detalle disponibles para los logs estructurados. */
export type NivelLog = 'debug' | 'info' | 'warn' | 'error';

const ambienteSchema = z.enum(['dev', 'qas', 'prd']);
const nivelLogSchema = z.enum(['debug', 'info', 'warn', 'error']);
const booleanoSchema = z.enum(['true', 'false']).transform((valor) => valor === 'true');
const listaSeparadaSchema = z
  .string()
  .default('')
  .transform((valor) =>
    valor
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  );

/** Tope absoluto del cuerpo de sincronizacion: una configuracion mayor se considera un error. */
const MAXIMO_CUERPO_BYTES = 10 * 1_048_576;

const envSchema = z.object({
  APP_ENV: ambienteSchema.default('dev'),
  API_VERSION: z.coerce.number().int().positive().default(1),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  // Deben coincidir con los de Back_FVL_Login: este servicio solo verifica los tokens que emite.
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1).default('fvl-login'),
  JWT_AUDIENCE: z.string().min(1).default('fvl-clients'),

  DB_SERVER: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(1433),
  DB_DATABASE: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_ENCRYPT: booleanoSchema.default(false),
  DB_TRUST_SERVER_CERTIFICATE: booleanoSchema.default(false),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  // Conexiones que el pool mantiene abiertas: evita que la primera peticion tras un periodo
  // de reposo pague el handshake completo contra la base remota.
  DB_POOL_MIN: z.coerce.number().int().min(0).default(2),
  DB_POOL_CONNECT_TIMEOUT: z.coerce.number().int().positive().default(15000),
  DB_POOL_ACQUIRE_TIMEOUT: z.coerce.number().int().positive().default(60000),
  DB_QUERY_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  DB_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  DB_LOCK_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),

  HTTP_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  HPP_SYNC_MAX_BODY_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .max(MAXIMO_CUERPO_BYTES)
    .default(1_048_576),
  HPP_SYNC_MAX_INFLIGHT: z.coerce.number().int().positive().default(25),
  HPP_SYNC_QUEUE_MAX: z.coerce.number().int().min(0).default(50),
  RATE_LIMIT_SYNC_PER_INSTALLATION: z.coerce.number().int().positive().default(60),
  RETRY_AFTER_BASE_SECONDS: z.coerce.number().int().positive().default(30),
  RETRY_AFTER_JITTER_SECONDS: z.coerce.number().int().min(0).default(10),
  READY_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  READY_CACHE_MS: z.coerce.number().int().min(0).default(5000),
  SHUTDOWN_GRACE_MS: z.coerce.number().int().positive().default(15000),
  RUNTIME_STATS_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(60),

  CORS_ALLOWED_ORIGINS: listaSeparadaSchema,
  TRUSTED_PROXY_CIDRS: listaSeparadaSchema,

  LOG_LEVEL: nivelLogSchema.default('info'),
});

/** Configuracion efectiva del servicio, ya validada y normalizada. */
export interface AppConfig {
  ambiente: Ambiente;
  apiVersion: number;
  port: number;
  jwt: {
    accessSecret: string;
    issuer: string;
    audience: string;
  };
  db: {
    server: string;
    port: number;
    database: string;
    user: string;
    password: string;
    encrypt: boolean;
    trustServerCertificate: boolean;
    poolMax: number;
    poolMin: number;
    connectTimeoutMs: number;
    poolAcquireTimeoutMs: number;
    queryTimeoutMs: number;
    transactionTimeoutMs: number;
    lockTimeoutMs: number;
  };
  http: { requestTimeoutMs: number };
  sync: {
    maxBodyBytes: number;
    maxInflight: number;
    queueMax: number;
    ratePerInstallation: number;
    retryAfterBaseSeconds: number;
    retryAfterJitterSeconds: number;
  };
  probes: { readyTimeoutMs: number; readyCacheMs: number };
  shutdown: { graceMs: number };
  runtimeStats: { intervalSeconds: number };
  cors: { allowedOrigins: string[] };
  trustedProxyCidrs: string[];
  logLevel: NivelLog;
}

/**
 * Transforma el resultado validado del esquema de variables de entorno en la configuracion
 * tipada que consume el resto de la aplicacion.
 */
const toAppConfig = (valores: z.infer<typeof envSchema>): AppConfig => ({
  ambiente: valores.APP_ENV,
  apiVersion: valores.API_VERSION,
  port: valores.PORT,
  jwt: {
    accessSecret: valores.JWT_ACCESS_SECRET,
    issuer: valores.JWT_ISSUER,
    audience: valores.JWT_AUDIENCE,
  },
  db: {
    server: valores.DB_SERVER,
    port: valores.DB_PORT,
    database: valores.DB_DATABASE,
    user: valores.DB_USER,
    password: valores.DB_PASSWORD,
    encrypt: valores.DB_ENCRYPT,
    trustServerCertificate: valores.DB_TRUST_SERVER_CERTIFICATE,
    poolMax: valores.DB_POOL_MAX,
    poolMin: valores.DB_POOL_MIN,
    connectTimeoutMs: valores.DB_POOL_CONNECT_TIMEOUT,
    poolAcquireTimeoutMs: valores.DB_POOL_ACQUIRE_TIMEOUT,
    queryTimeoutMs: valores.DB_QUERY_TIMEOUT_MS,
    transactionTimeoutMs: valores.DB_TRANSACTION_TIMEOUT_MS,
    lockTimeoutMs: valores.DB_LOCK_TIMEOUT_MS,
  },
  http: { requestTimeoutMs: valores.HTTP_REQUEST_TIMEOUT_MS },
  sync: {
    maxBodyBytes: valores.HPP_SYNC_MAX_BODY_BYTES,
    maxInflight: valores.HPP_SYNC_MAX_INFLIGHT,
    queueMax: valores.HPP_SYNC_QUEUE_MAX,
    ratePerInstallation: valores.RATE_LIMIT_SYNC_PER_INSTALLATION,
    retryAfterBaseSeconds: valores.RETRY_AFTER_BASE_SECONDS,
    retryAfterJitterSeconds: valores.RETRY_AFTER_JITTER_SECONDS,
  },
  probes: { readyTimeoutMs: valores.READY_TIMEOUT_MS, readyCacheMs: valores.READY_CACHE_MS },
  shutdown: { graceMs: valores.SHUTDOWN_GRACE_MS },
  runtimeStats: { intervalSeconds: valores.RUNTIME_STATS_INTERVAL_SECONDS },
  cors: { allowedOrigins: valores.CORS_ALLOWED_ORIGINS },
  trustedProxyCidrs: valores.TRUSTED_PROXY_CIDRS,
  logLevel: valores.LOG_LEVEL,
});

/**
 * Lee y valida la configuracion desde el entorno del proceso.
 *
 * @throws Error cuando alguna variable obligatoria falta o es invalida.
 */
export const loadConfig = (source: NodeJS.ProcessEnv = process.env): AppConfig => {
  const resultado = envSchema.safeParse(source);

  if (!resultado.success) {
    const detalle = resultado.error.issues
      .map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuracion de entorno invalida: ${detalle}`);
  }

  const config = toAppConfig(resultado.data);

  if (config.db.poolMin > config.db.poolMax) {
    throw new Error('Configuracion de entorno invalida: DB_POOL_MIN no puede superar DB_POOL_MAX');
  }

  return config;
};

/**
 * Resumen de la configuracion apto para el registro de arranque: solo valores operativos.
 * Nunca incluye secretos, credenciales, servidores ni direcciones de correo.
 */
export const configSegura = (config: AppConfig): Record<string, string | number | boolean> => ({
  ambiente: config.ambiente,
  apiVersion: config.apiVersion,
  port: config.port,
  dbPoolMin: config.db.poolMin,
  dbPoolMax: config.db.poolMax,
  dbEncrypt: config.db.encrypt,
  dbQueryTimeoutMs: config.db.queryTimeoutMs,
  dbTransactionTimeoutMs: config.db.transactionTimeoutMs,
  dbLockTimeoutMs: config.db.lockTimeoutMs,
  httpRequestTimeoutMs: config.http.requestTimeoutMs,
  syncMaxBodyBytes: config.sync.maxBodyBytes,
  syncMaxInflight: config.sync.maxInflight,
  syncQueueMax: config.sync.queueMax,
  syncRatePerInstallation: config.sync.ratePerInstallation,
  retryAfterBaseSeconds: config.sync.retryAfterBaseSeconds,
  retryAfterJitterSeconds: config.sync.retryAfterJitterSeconds,
  readyTimeoutMs: config.probes.readyTimeoutMs,
  readyCacheMs: config.probes.readyCacheMs,
  shutdownGraceMs: config.shutdown.graceMs,
  runtimeStatsIntervalSeconds: config.runtimeStats.intervalSeconds,
  logLevel: config.logLevel,
});
