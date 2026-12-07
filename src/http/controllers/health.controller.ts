/**
 * Manejadores de las sondas de salud.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { RequestHandler } from 'express';
import type { HealthService } from '../../domain/health-service.js';
import { responderError, responderOk } from '../http-response.js';

/** Segundos que se sugiere esperar antes de volver a preguntar si la sonda falla. */
export const REINTENTO_DE_SONDA_SEGUNDOS = 5;

export const crearHealthController = (
  salud: HealthService,
): { proceso: RequestHandler; disponibilidad: RequestHandler } => ({
  proceso: (_req, res) => {
    responderOk(res, 'Servicio saludable.', salud.proceso());
  },

  disponibilidad: async (_req, res) => {
    const { estado } = await salud.disponibilidad();
    if (estado === 'ok') {
      responderOk(res, 'Servicio disponible.', { estado });
      return;
    }
    res.setHeader('Retry-After', String(REINTENTO_DE_SONDA_SEGUNDOS));
    responderError(res, 503, 'NO_DISPONIBLE', 'El servicio no esta disponible.');
  },
});
