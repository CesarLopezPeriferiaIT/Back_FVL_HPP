/**
 * Limitar el envio de sincronizacion por IP de origen y por instalacion.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../../config/env.js';
import { responderError } from '../http-response.js';

/** Cuantas veces el limite por instalacion se admite desde una misma IP (varios equipos tras un NAT). */
const FACTOR_POR_ORIGEN = 10;

/**
 * Limitadores del envio de sincronizacion: por IP de origen (antes de autenticar, para frenar el
 * abuso barato) y por instalacion (despues de autenticar: la clave es la API Key de la
 * instalacion). Ambos cuentan en ventanas de un minuto.
 */
export const crearLimitadoresDeSincronizacion = (
  config: AppConfig,
): { porOrigen: RequestHandler; porInstalacion: RequestHandler } => {
  const base = {
    windowMs: 60_000,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req: Request, res: Response): void =>
      responderError(res, 429, 'RATE_LIMIT_EXCEDIDO', 'Demasiadas solicitudes.'),
  };
  const ip = (req: Request): string => ipKeyGenerator(req.ip ?? '');
  return {
    porOrigen: rateLimit({
      ...base,
      limit: config.sync.ratePerInstallation * FACTOR_POR_ORIGEN,
      keyGenerator: ip,
    }),
    porInstalacion: rateLimit({
      ...base,
      limit: config.sync.ratePerInstallation,
      keyGenerator: (req) => req.apiKey?.uuid ?? ip(req),
    }),
  };
};
