/**
 * Configuracion de prueba con valores validos y deterministas.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { AppConfig } from '../../src/config/env.js';

const SECRETO_DE_PRUEBA = 'secreto-de-prueba-con-al-menos-32-caracteres';

/**
 * Construye una configuracion valida para las pruebas automatizadas.
 */
export const configDePrueba = (): AppConfig => ({
  ambiente: 'dev',
  apiVersion: 1,
  port: 3000,
  jwt: {
    accessSecret: SECRETO_DE_PRUEBA,
    issuer: 'fvl-login',
    audience: 'fvl-clients',
  },
  db: {
    server: 'localhost',
    port: 1433,
    database: 'BD_CONTROL_PRENATAL',
    user: 'fvl_hpp_app',
    password: 'contrasena-de-prueba',
    encrypt: true,
    trustServerCertificate: true,
    poolMax: 5,
    poolMin: 1,
    connectTimeoutMs: 5000,
    poolAcquireTimeoutMs: 60000,
    queryTimeoutMs: 5000,
    transactionTimeoutMs: 10000,
    lockTimeoutMs: 5000,
  },
  http: { requestTimeoutMs: 15000 },
  sync: {
    maxBodyBytes: 1_048_576,
    maxInflight: 25,
    queueMax: 50,
    ratePerInstallation: 60,
    retryAfterBaseSeconds: 30,
    retryAfterJitterSeconds: 10,
  },
  probes: { readyTimeoutMs: 2000, readyCacheMs: 0 },
  shutdown: { graceMs: 15000 },
  runtimeStats: { intervalSeconds: 0 },
  cors: { allowedOrigins: ['https://app.pruebas.fvl.org.co'] },
  trustedProxyCidrs: ['127.0.0.1/32'],
  logLevel: 'error',
});
