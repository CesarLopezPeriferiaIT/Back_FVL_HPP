/**
 * Rutas del modulo hpp: `PUT /hpp/atenciones/{atencionId}`.
 *
 * Cadena de seguridad (el orden importa):
 *   limite por origen -> API Key con permiso `hpp:sync` -> token Bearer -> limite por instalacion
 *   -> limite de concurrencia -> lectura del cuerpo (1 MiB) -> validacion -> transaccion
 *   -> politica de propiedad.
 * Todo lo que falla antes de la transaccion lo hace sin consultar la base de datos.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { Router } from 'express';
import type { AppDeps } from '../../app.js';
import { PERMISOS } from '../../domain/entities.js';
import type { HppSyncService } from '../../domain/hpp/sync-service.js';
import { crearHppController } from '../controllers/hpp.controller.js';
import { exigirApiKey } from '../middlewares/api-key.js';
import { exigirBearer } from '../middlewares/bearer.js';
import { crearLimitadorDeConcurrencia } from '../middlewares/concurrency-limiter.js';
import { crearLimitadoresDeSincronizacion } from '../middlewares/rate-limit.js';
import { leerCuerpoDeSincronizacion } from '../middlewares/sync-body-parser.js';

/** Crea el router del modulo hpp con el servicio de sincronizacion ya construido. */
export const hppRoutes = (deps: AppDeps, servicio: HppSyncService): Router => {
  const router = Router();
  const controlador = crearHppController({ servicio });
  const limites = crearLimitadoresDeSincronizacion(deps.config);
  const concurrencia =
    deps.limitadorDeSincronizacion ??
    crearLimitadorDeConcurrencia({
      maxEnCurso: deps.config.sync.maxInflight,
      maxCola: deps.config.sync.queueMax,
      retryAfterBaseSeconds: deps.config.sync.retryAfterBaseSeconds,
      retryAfterJitterSeconds: deps.config.sync.retryAfterJitterSeconds,
      logger: deps.logger,
    });

  router.put(
    '/atenciones/:atencionId',
    limites.porOrigen,
    exigirApiKey(deps.apiKeyService, PERMISOS.hppSync, deps.logger),
    exigirBearer(deps.tokenService),
    limites.porInstalacion,
    concurrencia.middleware,
    leerCuerpoDeSincronizacion(deps.config.sync.maxBodyBytes),
    controlador.sincronizar,
  );
  return router;
};
