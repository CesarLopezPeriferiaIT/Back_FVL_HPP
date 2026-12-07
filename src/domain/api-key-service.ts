/**
 * Validacion de las credenciales de cliente (API Key).
 *
 * Este servicio no emite claves: las emite `Back_FVL_Login` al registrar la instalacion y solo
 * guarda su hash SHA-256. Aqui se calcula el hash de la clave recibida y se busca esa fila.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { ApiKey, Permiso } from './entities.js';
import type { ApiKeyRepository } from './ports.js';
import { prefijoDeClave, sha256 } from '../shared/crypto.js';
import { AppError } from '../shared/errors.js';

/** Contrato de validacion de credenciales de cliente. */
export interface ApiKeyService {
  autenticar(clave: string): Promise<ApiKey>;
  tienePermiso(apiKey: ApiKey, permiso: Permiso): boolean;
}

/**
 * Crea el servicio de validacion de credenciales de cliente.
 */
export const createApiKeyService = (repositorio: ApiKeyRepository): ApiKeyService => ({
  autenticar: async (clave: string): Promise<ApiKey> => {
    const apiKey = await repositorio.findByHash(sha256(clave));

    if (!apiKey) {
      throw new AppError('API_KEY_INVALIDA', 'La API Key no es valida.', 401);
    }

    if (apiKey.revocado) {
      throw new AppError('API_KEY_REVOCADA', 'La API Key fue revocada.', 401);
    }

    return apiKey;
  },

  tienePermiso: (apiKey: ApiKey, permiso: Permiso): boolean => apiKey.permisos.includes(permiso),
});

/**
 * Identifica una credencial en los logs sin exponerla: solo sus primeros ocho caracteres.
 */
export const identificarClave = (clave: string): string => prefijoDeClave(clave);
