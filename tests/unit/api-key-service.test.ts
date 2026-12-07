/**
 * Pruebas de validacion de credenciales de cliente.
 *
 * Este servicio no emite claves (las emite `Back_FVL_Login`): solo las busca por su hash y revisa
 * que no esten revocadas ni les falte el alcance.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { createApiKeyService } from '../../src/domain/api-key-service.js';
import { PERMISOS } from '../../src/domain/entities.js';
import { crearBancoEnMemoria, insertarApiKey } from '../helpers/in-memory.js';

describe('validacion de credenciales de cliente', () => {
  it('autentica una credencial valida', async () => {
    const banco = crearBancoEnMemoria();
    const servicio = createApiKeyService(banco.apiKeys);
    insertarApiKey(banco, 'fvl_clave_valida', [PERMISOS.hppSync]);

    const apiKey = await servicio.autenticar('fvl_clave_valida');

    expect(apiKey.nombre).toBe('Cliente de prueba');
  });

  it('rechaza una credencial desconocida', async () => {
    const banco = crearBancoEnMemoria();
    const servicio = createApiKeyService(banco.apiKeys);

    await expect(servicio.autenticar('fvl_clave_desconocida')).rejects.toMatchObject({
      codigo: 'API_KEY_INVALIDA',
      status: 401,
    });
  });

  it('rechaza una credencial revocada', async () => {
    const banco = crearBancoEnMemoria();
    const servicio = createApiKeyService(banco.apiKeys);
    insertarApiKey(banco, 'fvl_clave_revocada', [PERMISOS.hppSync], true);

    await expect(servicio.autenticar('fvl_clave_revocada')).rejects.toMatchObject({
      codigo: 'API_KEY_REVOCADA',
      status: 401,
    });
  });

  it('verifica el alcance de sincronizacion de la credencial', async () => {
    const banco = crearBancoEnMemoria();
    const servicio = createApiKeyService(banco.apiKeys);
    insertarApiKey(banco, 'fvl_clave_con_alcance', [PERMISOS.hppSync]);
    insertarApiKey(banco, 'fvl_clave_sin_alcance', []);

    const conAlcance = await servicio.autenticar('fvl_clave_con_alcance');
    const sinAlcance = await servicio.autenticar('fvl_clave_sin_alcance');

    expect(servicio.tienePermiso(conAlcance, PERMISOS.hppSync)).toBe(true);
    expect(servicio.tienePermiso(sinAlcance, PERMISOS.hppSync)).toBe(false);
  });
});
