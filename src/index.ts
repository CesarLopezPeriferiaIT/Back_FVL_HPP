/**
 * Punto de entrada del microservicio HPP.
 *
 * Compone las dependencias reales (base de datos, verificacion de tokens y de API Key) y arranca
 * el servidor HTTP. Toda la logica de negocio vive en los servicios de dominio, que aqui solo se
 * conectan. Este servicio no emite credenciales: las emite `Back_FVL_Login`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createApiKeyService } from './domain/api-key-service.js';
import { createHealthService } from './domain/health-service.js';
import { createHppSyncService } from './domain/hpp/sync-service.js';
import { createTokenService } from './domain/token-service.js';
import { createApiKeyRepository } from './infrastructure/database/api-key.repository.js';
import {
  createHppUnitOfWork,
  transaccionesMssql,
} from './infrastructure/database/hpp-unit-of-work.js';
import { closePool, createPool } from './infrastructure/database/pool.js';
import { crearLimitadorDeConcurrencia } from './http/middlewares/concurrency-limiter.js';
import { crearApagadoOrdenado } from './shared/graceful-shutdown.js';
import { createLogger } from './shared/logger.js';
import { iniciarReporteDeEjecucion } from './shared/runtime-stats.js';

const main = async (): Promise<void> => {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const pool = await createPool(config);

  // Unidad de trabajo SQL, servicio de sincronizacion y limite de concurrencia.
  let reintentosPorInterbloqueo = 0;
  const hppSyncService = createHppSyncService({
    unidad: createHppUnitOfWork({
      transacciones: transaccionesMssql(pool),
      logger,
      transactionTimeoutMs: config.db.transactionTimeoutMs,
      lockTimeoutMs: config.db.lockTimeoutMs,
      alReintentarPorInterbloqueo: () => {
        reintentosPorInterbloqueo += 1;
      },
    }),
  });
  const limitadorDeSincronizacion = crearLimitadorDeConcurrencia({
    maxEnCurso: config.sync.maxInflight,
    maxCola: config.sync.queueMax,
    retryAfterBaseSeconds: config.sync.retryAfterBaseSeconds,
    retryAfterJitterSeconds: config.sync.retryAfterJitterSeconds,
    logger,
  });
  const healthService = createHealthService({
    ambiente: config.ambiente,
    version: config.apiVersion,
    comprobarBase: async () => {
      await pool.request().query('SELECT 1 AS disponible');
    },
    timeoutMs: config.probes.readyTimeoutMs,
    cacheMs: config.probes.readyCacheMs,
    logger,
  });

  const app = createApp({
    config,
    logger,
    apiKeyService: createApiKeyService(createApiKeyRepository(pool)),
    tokenService: createTokenService(config),
    hppSyncService,
    limitadorDeSincronizacion,
    healthService,
  });

  const servidor = app.listen(config.port, () => {
    logger.info('Microservicio HPP iniciado', {
      puerto: config.port,
      ambiente: config.ambiente,
      prefijo: `/backend/${config.ambiente}/v${config.apiVersion}`,
    });
  });
  // Una peticion que no termina en este tiempo se corta; los encabezados no pueden tardar mas.
  servidor.requestTimeout = config.http.requestTimeoutMs;
  servidor.headersTimeout = Math.min(config.http.requestTimeoutMs, 60_000);

  const detenerReporte = iniciarReporteDeEjecucion({
    logger,
    intervaloSegundos: config.runtimeStats.intervalSeconds,
    fuentes: {
      grupo: () => ({
        tamano: pool.size,
        disponibles: pool.available,
        enUso: pool.borrowed,
        enEspera: pool.pending,
      }),
      peticiones: limitadorDeSincronizacion.estado,
      reintentosPorInterbloqueo: () => reintentosPorInterbloqueo,
    },
  });

  const apagar = crearApagadoOrdenado({
    servidor,
    marcarApagado: healthService.marcarApagado,
    cerrarRecursos: async () => {
      detenerReporte();
      await closePool(pool);
    },
    logger,
    esperaMaximaMs: config.shutdown.graceMs,
    salir: (codigo) => {
      process.exit(codigo);
    },
  });

  process.on('SIGTERM', () => {
    void apagar('SIGTERM');
  });
  process.on('SIGINT', () => {
    void apagar('SIGINT');
  });
};

main().catch((error: unknown) => {
  process.stderr.write(
    `No fue posible iniciar el microservicio HPP: ${
      error instanceof Error ? error.message : String(error)
    }\n`,
  );
  process.exit(1);
});
