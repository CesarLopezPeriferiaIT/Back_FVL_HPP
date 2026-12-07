/**
 * Contratos que la capa de aplicacion exige a la infraestructura para autenticar al cliente.
 *
 * Los puertos del modulo HPP viven en `domain/hpp/ports.ts`. Aqui solo esta el acceso de lectura
 * a las credenciales de cliente, que emite y administra `Back_FVL_Login`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { ApiKey } from './entities.js';

/** Acceso de lectura a las credenciales de cliente. */
export interface ApiKeyRepository {
  findByHash(keyHash: string): Promise<ApiKey | null>;
}
