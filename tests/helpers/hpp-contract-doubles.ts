/**
 * Ejecuta un caso del contrato de sincronizacion con la cadena real de la ruta (API Key, Bearer,
 * limite de concurrencia, lectura del cuerpo, controlador y manejador de errores) sobre dobles de
 * peticion y respuesta y un banco en memoria. No pasa por Express ni por el limite de frecuencia.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { createApiKeyService } from '../../src/domain/api-key-service.js';
import { PERMISOS } from '../../src/domain/entities.js';
import { errorBaseNoDisponible } from '../../src/domain/hpp/errors.js';
import { createHppSyncService } from '../../src/domain/hpp/sync-service.js';
import type { TokenService } from '../../src/domain/token-service.js';
import { crearHppController } from '../../src/http/controllers/hpp.controller.js';
import { exigirApiKey } from '../../src/http/middlewares/api-key.js';
import { exigirBearer } from '../../src/http/middlewares/bearer.js';
import { crearLimitadorDeConcurrencia } from '../../src/http/middlewares/concurrency-limiter.js';
import { manejadorErrores } from '../../src/http/middlewares/error-handler.js';
import { leerCuerpoDeSincronizacion } from '../../src/http/middlewares/sync-body-parser.js';
import { crearBancoHpp, USUARIO_A, USUARIO_B } from './hpp-in-memory.js';
import { cuerpoDeBytes, type CasoDeContrato, type PeticionDeContrato } from './hpp-contract.js';
import { crearBancoEnMemoria, insertarApiKey } from './in-memory.js';
import { crearPeticionFalsa, crearRespuestaFalsa, ejecutarMiddleware } from './http-doubles.js';
import { loggerSilencioso } from './limitador.js';

export const MAXIMO_DE_CUERPO = 1_048_576;
const CLAVE_API = 'clave-hpp-de-contrato';
const CLAVE_SIN_PERMISO = 'clave-sin-permiso-de-contrato';

export interface RespuestaObservada {
  estado: number | undefined;
  cabeceras: Record<string, string>;
  cuerpo: unknown;
}

/** Servicio de tokens falso: el token es `token-<usuario>` y no hay firma que verificar. */
const tokensFalsos: TokenService = {
  verificarTokenAcceso: (token) => ({
    sub: token.replace(/^token-/, ''),
    email: 'paciente-de-prueba@ejemplo.co',
    sid: 'sesion-de-prueba',
  }),
};

export interface EntornoDeContrato {
  enviar: (
    peticion: PeticionDeContrato,
    opciones: Pick<CasoDeContrato, 'auth' | 'usuario'>,
  ) => Promise<RespuestaObservada>;
  provocarFalla: (falla: 'base_no_disponible') => void;
}

export const crearEntornoDeContrato = (): EntornoDeContrato => {
  const banco = crearBancoHpp();
  const bancoDeClaves = crearBancoEnMemoria();
  insertarApiKey(bancoDeClaves, CLAVE_API, [PERMISOS.hppSync]);
  insertarApiKey(bancoDeClaves, CLAVE_SIN_PERMISO, []);
  const logger = loggerSilencioso();
  const apiKeys = createApiKeyService(bancoDeClaves.apiKeys);
  const controlador = crearHppController({ servicio: createHppSyncService({ unidad: banco.unidad }) });

  const enviar: EntornoDeContrato['enviar'] = async (peticion, { auth, usuario }) => {
    const episodio = (peticion.cuerpo as { atencion?: { episodioId?: string } } | undefined)?.atencion
      ?.episodioId;
    const texto =
      peticion.cuerpoDeBytes !== undefined
        ? cuerpoDeBytes(peticion.cuerpoDeBytes)
        : JSON.stringify(peticion.cuerpo ?? {});
    const cabeceras: Record<string, string> = {
      'content-type': peticion.contentType ?? 'application/json',
      'content-length': String(Buffer.byteLength(texto)),
      ...Object.fromEntries(
        Object.entries(peticion.cabeceras ?? {}).map(([nombre, valor]) => [nombre.toLowerCase(), valor]),
      ),
    };
    if (auth !== 'sin_api_key') {
      cabeceras['x-api-key'] = auth === 'sin_permiso' ? CLAVE_SIN_PERMISO : CLAVE_API;
    }
    if (auth === 'completa' || auth === 'sin_permiso') {
      cabeceras['authorization'] = `Bearer token-${usuario === 'B' ? USUARIO_B : USUARIO_A}`;
    }
    const atencionId = peticion.atencionId ?? episodio ?? 'sin-identificador';
    const req = crearPeticionFalsa({
      metodo: 'PUT',
      ruta: `/backend/dev/v1/hpp/atenciones/${atencionId}`,
      cabeceras,
      cuerpo: [Buffer.from(texto)],
      params: { atencionId },
      extra: { idPeticion: 'peticion-de-contrato' },
    });
    const respuesta = crearRespuestaFalsa();
    const limitador = crearLimitadorDeConcurrencia({
      maxEnCurso: 25,
      maxCola: 50,
      retryAfterBaseSeconds: 30,
      retryAfterJitterSeconds: 0,
      logger,
    });
    const cadena = [
      exigirApiKey(apiKeys, PERMISOS.hppSync, logger),
      exigirBearer(tokensFalsos),
      limitador.middleware,
      leerCuerpoDeSincronizacion(MAXIMO_DE_CUERPO),
      controlador.sincronizar,
    ];
    const manejador = manejadorErrores(logger, {
      ambiente: 'prd',
      retryAfterSegundos: () => 30,
    });
    for (const paso of cadena) {
      const { siguiente, error } = await ejecutarMiddleware(paso, req, respuesta.respuesta);
      if (error !== undefined) {
        manejador(error, req, respuesta.respuesta, () => undefined);
        break;
      }
      if (!siguiente) {
        break;
      }
    }
    return { estado: respuesta.estado(), cabeceras: respuesta.cabeceras(), cuerpo: respuesta.cuerpo() };
  };

  return {
    enviar,
    provocarFalla: (falla) => {
      if (falla === 'base_no_disponible') {
        banco.fallarEn('crear', errorBaseNoDisponible());
      }
    },
  };
};
