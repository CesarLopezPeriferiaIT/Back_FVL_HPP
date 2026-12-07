/**
 * Verifica el documento OpenAPI publicado y la documentacion interactiva del servicio HPP.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createApiKeyService } from '../../src/domain/api-key-service.js';
import { createHppSyncService } from '../../src/domain/hpp/sync-service.js';
import { createTokenService } from '../../src/domain/token-service.js';
import { createLogger } from '../../src/shared/logger.js';
import { configDePrueba } from '../helpers/config.js';
import { crearBancoHpp } from '../helpers/hpp-in-memory.js';
import { crearBancoEnMemoria } from '../helpers/in-memory.js';

const construirApp = (): Express => {
  const banco = crearBancoEnMemoria();
  const config = configDePrueba();

  return createApp({
    config,
    logger: createLogger('error'),
    tokenService: createTokenService(config),
    apiKeyService: createApiKeyService(banco.apiKeys),
    hppSyncService: createHppSyncService({ unidad: crearBancoHpp().unidad }),
  });
};

const documentoDePrueba = async (): Promise<Record<string, unknown>> => {
  const respuesta = await request(construirApp()).get('/api-docs.json').expect(200);
  return z.record(z.string(), z.unknown()).parse(respuesta.body as unknown);
};

describe('documentacion de la API', () => {
  it('publica un documento OpenAPI valido', async () => {
    const documento = await documentoDePrueba();

    expect(documento['openapi']).toBe('3.1.0');
    expect(documento['info']).toMatchObject({ title: 'Microservicio HPP' });
    expect(documento['paths']).toBeDefined();
  });

  it('describe solo las rutas de este servicio, bajo el prefijo del ambiente', async () => {
    const documento = await documentoDePrueba();
    const rutas = Object.keys(documento['paths'] as Record<string, unknown>).sort();

    expect(rutas).toEqual([
      '/',
      '/backend/dev/v1/hpp/atenciones/{atencionId}',
      '/health',
      '/health/ready',
    ]);
  });

  it('no documenta las rutas de login ni de catalogos', async () => {
    const documento = await documentoDePrueba();
    const texto = JSON.stringify(documento);

    for (const ruta of ['/auth/', '/installations/', '/catalog/']) {
      expect(texto).not.toContain(ruta);
    }
  });

  it('declara los dos mecanismos de autenticacion', async () => {
    const documento = await documentoDePrueba();
    const components = documento['components'] as Record<string, Record<string, unknown>>;

    expect(components['securitySchemes']?.['ApiKey']).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'X-API-Key',
    });
    expect(components['securitySchemes']?.['Bearer']).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });
  });

  it('documenta el formato estandar de respuesta', async () => {
    const documento = await documentoDePrueba();
    const components = documento['components'] as Record<string, Record<string, unknown>>;
    const respuesta = components['schemas']?.['Respuesta'] as Record<string, unknown>;
    const propiedades = respuesta['properties'] as Record<string, unknown>;

    expect(Object.keys(propiedades).sort()).toEqual(['code', 'data', 'error', 'message']);
  });

  it('exige la API Key y el token de usuario en el envio de la atencion', async () => {
    const documento = await documentoDePrueba();
    const paths = documento['paths'] as Record<string, Record<string, Record<string, unknown>>>;

    expect(paths['/backend/dev/v1/hpp/atenciones/{atencionId}']?.['put']?.['security']).toEqual([
      { ApiKey: [], Bearer: [] },
    ]);
  });

  it('publica un ejemplo no vacio del cuerpo del envio, derivado del validador real', async () => {
    const documento = await documentoDePrueba();
    const paths = documento['paths'] as Record<string, Record<string, Record<string, unknown>>>;
    const peticion = paths['/backend/dev/v1/hpp/atenciones/{atencionId}']?.['put']?.[
      'requestBody'
    ] as {
      content: Record<
        string,
        {
          examples?: Record<string, { value: Record<string, unknown> }>;
          schema: { properties: Record<string, unknown> };
        }
      >;
    };
    const contenido = peticion.content['application/json'];
    const ejemplos = Object.values(contenido?.examples ?? {});

    expect(ejemplos.length).toBeGreaterThan(0);
    for (const ejemplo of ejemplos) {
      expect(Object.keys(ejemplo.value).length).toBeGreaterThan(0);
    }
    expect(Object.keys(contenido?.schema.properties ?? {}).sort()).toEqual([
      'atencion',
      'versionBase',
    ]);
  });

  it('no expone ningun campo de identidad de la paciente en la documentacion', async () => {
    const documento = await documentoDePrueba();
    const texto = JSON.stringify(documento).toLowerCase();

    for (const campo of ['nombre_paciente', 'documento_identidad', 'cedula', 'telefono']) {
      expect(texto).not.toContain(campo);
    }
  });

  it('marca las sondas como rutas publicas', async () => {
    const documento = await documentoDePrueba();
    const paths = documento['paths'] as Record<string, Record<string, Record<string, unknown>>>;

    expect(paths['/health']?.['get']?.['security']).toEqual([]);
    expect(paths['/health/ready']?.['get']?.['security']).toEqual([]);
  });

  it('sirve la interfaz interactiva con su propia politica de seguridad', async () => {
    const respuesta = await request(construirApp()).get('/api-docs/').expect(200);

    expect(respuesta.headers['content-type']).toMatch(/text\/html/);
    expect(respuesta.text).toContain('swagger-ui');
    expect(respuesta.headers['content-security-policy']).toContain("script-src 'self'");
  });

  it('mantiene la politica estricta de la API en las rutas de negocio', async () => {
    const respuesta = await request(construirApp()).get('/health').expect(200);

    expect(respuesta.headers['content-security-policy']).toContain("default-src 'none'");
  });
});
