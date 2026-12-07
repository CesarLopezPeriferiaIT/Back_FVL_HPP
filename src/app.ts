/**
 * Ensambla la aplicacion Express del microservicio HPP con los servicios y la configuracion
 * inyectados.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import express from 'express';
import type { Express } from 'express';
import type { AppConfig } from './config/env.js';
import type { ApiKeyService } from './domain/api-key-service.js';
import { createHealthService, type HealthService } from './domain/health-service.js';
import type { HppSyncService } from './domain/hpp/sync-service.js';
import type { TokenService } from './domain/token-service.js';
import type { LimitadorDeConcurrencia } from './http/middlewares/concurrency-limiter.js';
import type { Logger } from './shared/logger.js';
import { crearRetryAfter } from './shared/retry-after.js';
import './types/express.js';
import { securityHeaders } from './http/middlewares/security-headers.js';
import { corsPermitido } from './http/middlewares/cors.js';
import { contextoDePeticion } from './http/middlewares/request-context.js';
import { registrarPeticiones } from './http/middlewares/request-log.js';
import { esSincronizacionHpp } from './http/middlewares/sync-body-parser.js';
import { manejadorErrores } from './http/middlewares/error-handler.js';
import { notFound } from './http/middlewares/not-found.js';
import { crearRutaDocumentacion } from './http/middlewares/openapi-docs.js';
import { healthRoutes } from './http/routes/health.routes.js';
import { createRoutes } from './http/routes/index.js';
import { responderOk } from './http/http-response.js';

/** Dependencias necesarias para construir la aplicacion HTTP. */
export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  apiKeyService: ApiKeyService;
  tokenService: TokenService;
  /** Servicio de sincronizacion de la atencion (PUT /hpp/atenciones/{id}). */
  hppSyncService: HppSyncService;
  /** Limitador de concurrencia compartido, para leer su estado desde el reporte de ejecucion. */
  limitadorDeSincronizacion?: LimitadorDeConcurrencia;
  /** Sondas de salud; sin ellas se usa una que no consulta la base. */
  healthService?: HealthService;
}

export const createApp = (deps: AppDeps): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.config.trustedProxyCidrs);
  app.use(contextoDePeticion());
  app.use(registrarPeticiones(deps.logger));
  app.use(...securityHeaders());
  if (deps.config.cors.allowedOrigins.length > 0)
    app.use(corsPermitido(deps.config.cors.allowedOrigins));
  // El envio de sincronizacion lee su propio cuerpo (1 MiB) despues de autenticar; el resto
  // conserva el limite por omision de 100 KB.
  const jsonGlobal = express.json();
  app.use((req, res, next) => {
    if (esSincronizacionHpp(req)) {
      next();
      return;
    }
    jsonGlobal(req, res, next);
  });
  app.use(crearRutaDocumentacion(deps.config));
  app.get('/', (_req, res) =>
    responderOk(res, 'Servicio disponible.', {
      servicio: 'hpp',
      version: deps.config.apiVersion,
      ambiente: deps.config.ambiente,
    }),
  );
  const salud =
    deps.healthService ??
    createHealthService({ ambiente: deps.config.ambiente, version: deps.config.apiVersion });
  app.use(healthRoutes(salud));
  app.use(
    `/backend/${deps.config.ambiente}/v${deps.config.apiVersion}`,
    createRoutes({ ...deps, healthService: salud }),
  );
  app.use(notFound);
  app.use(
    manejadorErrores(deps.logger, {
      ambiente: deps.config.ambiente,
      retryAfterSegundos: crearRetryAfter({
        baseSegundos: deps.config.sync.retryAfterBaseSeconds,
        azarMaximoSegundos: deps.config.sync.retryAfterJitterSeconds,
      }),
    }),
  );
  return app;
};
