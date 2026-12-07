/**
 * Rutas de las sondas de salud. Una sola implementacion que se monta en la raiz y bajo el prefijo
 * versionado, para que los dos sitios respondan exactamente igual.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { Router } from 'express';
import type { HealthService } from '../../domain/health-service.js';
import { crearHealthController } from '../controllers/health.controller.js';

export const healthRoutes = (salud: HealthService): Router => {
  const router = Router();
  const controlador = crearHealthController(salud);
  router.get('/health', controlador.proceso);
  router.get('/health/ready', controlador.disponibilidad);
  return router;
};
