/**
 * Pruebas de contrato del `PUT /hpp/atenciones/{atencionId}` contra la aplicacion Express completa
 * (cadena de seguridad real, banco HPP en memoria). Cada caso sale del archivo compartido
 * `tests/fixtures/hpp-sync-contract.json`, que la app movil reutiliza para probar su cliente.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { createApiKeyService } from '../../src/domain/api-key-service.js';
import { PERMISOS } from '../../src/domain/entities.js';
import { errorBaseNoDisponible } from '../../src/domain/hpp/errors.js';
import { createHppSyncService } from '../../src/domain/hpp/sync-service.js';
import { createTokenService } from '../../src/domain/token-service.js';
import { createLogger } from '../../src/shared/logger.js';
import { configDePrueba } from '../helpers/config.js';
import {
  cargarContrato,
  coincide,
  cuerpoDeBytes,
  type CasoDeContrato,
  type PeticionDeContrato,
} from '../helpers/hpp-contract.js';
import { crearBancoHpp, USUARIO_A, USUARIO_B } from '../helpers/hpp-in-memory.js';
import { crearBancoEnMemoria, insertarApiKey } from '../helpers/in-memory.js';
import { firmarTokenDePrueba } from '../helpers/token-de-prueba.js';

const base = '/backend/dev/v1/hpp/atenciones';
const CLAVE_API = 'clave-hpp-de-contrato';
const CLAVE_SIN_PERMISO = 'clave-sin-permiso-de-contrato';
const MAXIMO_REDUCIDO = 4096;

const contrato = cargarContrato();

interface Entorno {
  app: Express;
  banco: ReturnType<typeof crearBancoHpp>;
  token: (usuario: 'A' | 'B') => string;
}

/** Aplicacion completa con el servicio HPP sobre el banco en memoria. */
const montar = (cambios: { ratePerInstallation?: number; maxBodyBytes?: number } = {}): Entorno => {
  const bancoDeCuentas = crearBancoEnMemoria();
  insertarApiKey(bancoDeCuentas, CLAVE_API, [PERMISOS.hppSync]);
  insertarApiKey(bancoDeCuentas, CLAVE_SIN_PERMISO, []);
  const bancoHpp = crearBancoHpp();
  const configBase = configDePrueba();
  const config = {
    ...configBase,
    sync: {
      ...configBase.sync,
      ...(cambios.ratePerInstallation === undefined
        ? {}
        : { ratePerInstallation: cambios.ratePerInstallation }),
      ...(cambios.maxBodyBytes === undefined ? {} : { maxBodyBytes: cambios.maxBodyBytes }),
    },
  };
  const logger = createLogger('error');
  const tokens = createTokenService(config);
  const app = createApp({
    config,
    logger,
    tokenService: tokens,
    apiKeyService: createApiKeyService(bancoDeCuentas.apiKeys),
    hppSyncService: createHppSyncService({ unidad: bancoHpp.unidad }),
  });
  return {
    app,
    banco: bancoHpp,
    token: (usuario) =>
      firmarTokenDePrueba(config, {
        uuidUsuario: usuario === 'B' ? USUARIO_B : USUARIO_A,
        email: 'paciente-de-prueba@ejemplo.co',
        sessionId: 'sesion-de-prueba',
      }),
  };
};

interface Observada {
  estado: number;
  cabeceras: Record<string, string>;
  cuerpo: unknown;
}

const enviar = async (
  entorno: Entorno,
  peticion: PeticionDeContrato,
  auth: CasoDeContrato['auth'],
  usuario: 'A' | 'B' = 'A',
  tamanoMaximo?: number,
): Promise<Observada> => {
  const episodio = (peticion.cuerpo as { atencion?: { episodioId?: string } } | undefined)?.atencion
    ?.episodioId;
  const atencionId = peticion.atencionId ?? episodio ?? 'sin-identificador';
  let texto: string;
  if (peticion.cuerpoDeBytes === undefined) {
    texto = JSON.stringify(peticion.cuerpo ?? {});
  } else {
    // Con un limite reducido el cuerpo cabe en los buffers del socket y la prueba no depende de
    // como cierre la conexion el servidor al rechazarlo.
    texto = cuerpoDeBytes(tamanoMaximo === undefined ? peticion.cuerpoDeBytes : tamanoMaximo * 2);
  }
  let envio = request(entorno.app)
    .put(`${base}/${atencionId}`)
    .set('Content-Type', peticion.contentType ?? 'application/json');
  for (const [nombre, valor] of Object.entries(peticion.cabeceras ?? {})) {
    envio = envio.set(nombre, valor);
  }
  if (auth !== 'sin_api_key') {
    envio = envio.set('X-API-Key', auth === 'sin_permiso' ? CLAVE_SIN_PERMISO : CLAVE_API);
  }
  if (auth === 'completa' || auth === 'sin_permiso') {
    envio = envio.set('Authorization', `Bearer ${entorno.token(usuario)}`);
  }
  const respuesta = await envio.send(texto);
  return {
    estado: respuesta.status,
    cabeceras: Object.fromEntries(
      Object.entries(respuesta.headers).map(([nombre, valor]) => [nombre, String(valor)]),
    ),
    cuerpo: respuesta.body as unknown,
  };
};

const SIN_PASAR_POR_EL_SERVICIO = new Set([400, 401, 403, 413, 415, 429]);

describe('contrato del PUT de sincronizacion (aplicacion completa)', () => {
  for (const caso of contrato.casos) {
    it(`${caso.id}: ${caso.descripcion}`, async () => {
      const reducido = caso.respuesta.estado === 413;
      const entorno = montar({
        ...(caso.respuesta.estado === 429 ? { ratePerInstallation: 2 } : {}),
        ...(reducido ? { maxBodyBytes: MAXIMO_REDUCIDO } : {}),
      });
      for (const previo of caso.antes) {
        expect((await enviar(entorno, previo, 'completa')).estado).toBeLessThan(300);
      }
      if (caso.falla === 'base_no_disponible') {
        entorno.banco.fallarEn('crear', errorBaseNoDisponible());
      }
      const confirmadasAntes = entorno.banco.contadores().confirmadas;

      let observada: Observada | undefined;
      for (let i = 0; i < (caso.repeticiones ?? 1); i += 1) {
        observada = await enviar(
          entorno,
          caso.peticion,
          caso.auth,
          caso.usuario ?? 'A',
          reducido ? MAXIMO_REDUCIDO : undefined,
        );
      }

      expect(observada?.estado).toBe(caso.respuesta.estado);
      // Con el limite reducido el mensaje cita el nuevo maximo, no el de produccion.
      const esperado: unknown = reducido
        ? JSON.parse(
            JSON.stringify(caso.respuesta.cuerpo).replace('1048576', String(MAXIMO_REDUCIDO)),
          )
        : caso.respuesta.cuerpo;
      expect(coincide(esperado, observada?.cuerpo)).toBe(true);
      for (const [nombre, valor] of Object.entries(caso.respuesta.cabeceras ?? {})) {
        expect(observada?.cabeceras[nombre]).toBeDefined();
        expect(coincide(valor, observada?.cabeceras[nombre])).toBe(true);
      }

      // Lo que se rechaza antes de la transaccion no toca la base.
      if (SIN_PASAR_POR_EL_SERVICIO.has(caso.respuesta.estado) && caso.respuesta.estado !== 429) {
        expect(entorno.banco.contadores().confirmadas).toBe(confirmadasAntes);
      }
    });
  }

  it('el 503 de la base trae un Retry-After entero dentro del rango configurado', async () => {
    const entorno = montar();
    entorno.banco.fallarEn('crear', errorBaseNoDisponible());
    const caso = contrato.casos.find((c) => c.id === 'base_no_disponible_503');
    const observada = await enviar(entorno, caso!.peticion, 'completa');
    const segundos = Number(observada.cabeceras['retry-after']);
    expect(Number.isInteger(segundos)).toBe(true);
    expect(segundos).toBeGreaterThanOrEqual(30);
    expect(segundos).toBeLessThanOrEqual(40);
  });

  it('ninguna respuesta de error deja ver trazas, rutas internas ni mensajes del motor', async () => {
    for (const caso of contrato.casos.filter((c) => c.respuesta.estado >= 400)) {
      const texto = JSON.stringify(caso.respuesta.cuerpo);
      expect(texto).not.toMatch(/node_modules|\.ts:\d|\bat\s+\S+\s+\(|C:\\|\/home\/|SELECT |sql/i);
    }
    const entorno = montar();
    const respuesta = await request(entorno.app)
      .put(`${base}/no-es-uuid`)
      .set('X-API-Key', CLAVE_API)
      .set('Authorization', `Bearer ${entorno.token('A')}`)
      .set('Idempotency-Key', 'f0000001-0000-4000-8000-000000000001')
      .set('Content-Type', 'application/json')
      .send('{"esto no es json');
    expect(respuesta.status).toBe(400);
    expect(JSON.stringify(respuesta.body)).not.toMatch(
      /node_modules|\.ts:\d|SyntaxError|Unexpected/,
    );
  });

  it('cada respuesta lleva X-Request-Id y se respeta el que envia el cliente si es seguro', async () => {
    const entorno = montar();
    const caso = contrato.casos.find((c) => c.id === 'crear_201');
    const sinEncabezado = await enviar(entorno, caso!.peticion, 'completa');
    expect(sinEncabezado.cabeceras['x-request-id']).toMatch(/^[A-Za-z0-9._-]{8,64}$/);

    const propio = await request(entorno.app)
      .get('/health')
      .set('X-Request-Id', 'correlacion-del-cliente-01');
    expect(propio.headers['x-request-id']).toBe('correlacion-del-cliente-01');
  });

  it('una peticion sin autenticar no consume el cupo de la instalacion ni llega al servicio', async () => {
    const entorno = montar({ ratePerInstallation: 2 });
    const caso = contrato.casos.find((c) => c.id === 'crear_201');
    for (let i = 0; i < 5; i += 1) {
      expect((await enviar(entorno, caso!.peticion, 'sin_api_key')).estado).toBe(401);
    }
    expect((await enviar(entorno, caso!.peticion, 'completa')).estado).toBe(201);
    expect(entorno.banco.contadores().confirmadas).toBe(1);
  });
});
