/**
 * Monta la informacion del servicio y las rutas versionadas de la API HPP.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { Router } from 'express';
import type { AppDeps } from '../../app.js';
import type { HealthService } from '../../domain/health-service.js';
import { responderOk } from '../http-response.js';
import { healthRoutes } from './health.routes.js';
import { hppRoutes } from './hpp.routes.js';

export const createRoutes = (deps: AppDeps & { healthService: HealthService }): Router => {
  const router = Router();
  const { ambiente, apiVersion } = deps.config;
  router.get('/', (_req, res) =>
    responderOk(res, 'Servicio disponible.', { servicio: 'hpp', version: apiVersion, ambiente }),
  );
  // Misma implementacion que la de la raiz: el healthcheck responde igual en los dos sitios.
  router.use(healthRoutes(deps.healthService));
  router.use('/hpp', hppRoutes(deps, deps.hppSyncService));
  return router;
};
