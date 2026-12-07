/**
 * Opciones por omision del limitador de concurrencia para las pruebas.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { vi } from 'vitest';
import type { OpcionesLimitadorDeConcurrencia } from '../../src/http/middlewares/concurrency-limiter.js';
import type { Logger } from '../../src/shared/logger.js';

/** Logger que descarta todo y permite verificar llamadas. */
export const loggerSilencioso = (): Logger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
});

/** Opciones con 2 plazas, 1 de cola, Retry-After de 30 s y azar fijo. */
export const opciones = (
  extra: Partial<OpcionesLimitadorDeConcurrencia> = {},
): OpcionesLimitadorDeConcurrencia => ({
  maxEnCurso: 2,
  maxCola: 1,
  retryAfterBaseSeconds: 30,
  retryAfterJitterSeconds: 10,
  aleatorio: () => 0.5,
  logger: loggerSilencioso(),
  ...extra,
});
