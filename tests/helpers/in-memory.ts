/**
 * Dobles en memoria de los puertos de autenticacion del cliente para las pruebas automatizadas.
 *
 * Este servicio solo lee las credenciales de cliente (las emite `Back_FVL_Login`), por eso el
 * banco solo tiene el repositorio de API Key. Los dobles del modulo HPP estan en `hpp-in-memory.ts`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { randomUUID } from 'node:crypto';
import type { ApiKey } from '../../src/domain/entities.js';
import type { ApiKeyRepository } from '../../src/domain/ports.js';
import { sha256 } from '../../src/shared/crypto.js';

/** Estado observable del banco en memoria. */
export interface EstadoBanco {
  apiKeys: ApiKey[];
}

/** Conjunto de dobles que representa la persistencia de credenciales durante una prueba. */
export interface BancoEnMemoria {
  apiKeys: ApiKeyRepository;
  estado: EstadoBanco;
}

/**
 * Crea un banco en memoria con el repositorio de credenciales vacio.
 */
export const crearBancoEnMemoria = (): BancoEnMemoria => {
  const estado: EstadoBanco = { apiKeys: [] };

  const apiKeys: ApiKeyRepository = {
    findByHash: async (keyHash) => estado.apiKeys.find((k) => k.keyHash === keyHash) ?? null,
  };

  return { apiKeys, estado };
};

/**
 * Inserta una credencial de cliente directamente en el banco en memoria.
 */
export const insertarApiKey = (
  banco: BancoEnMemoria,
  clave: string,
  permisos: ApiKey['permisos'],
  revocado = false,
): ApiKey => {
  const apiKey: ApiKey = {
    uuid: randomUUID(),
    keyHash: sha256(clave),
    nombre: 'Cliente de prueba',
    tipoCliente: 'mobile',
    permisos,
    revocado,
    fechaCreacion: new Date(),
    fechaModificacion: new Date(),
    ultimoUso: null,
  };
  banco.estado.apiKeys.push(apiKey);
  return apiKey;
};
