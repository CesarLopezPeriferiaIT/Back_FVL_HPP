/**
 * Pruebas de la documentacion OpenAPI del PUT de sincronizacion: rutas, respuestas, cabeceras y
 * ejemplos que cumplen el validador real y coinciden con el contrato compartido con la app.
 *
 * @author Jorge Vidal Orozco
 * @version 1.2.0
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { documentoOpenApi } from '../../src/http/openapi.js';
import {
  EJEMPLO_CUERPO_CON_MEDICION,
  EJEMPLO_CUERPO_SINCRONIZACION,
  EJEMPLO_RESPUESTA_APLICADA,
  EJEMPLO_RESPUESTA_CONFLICTO,
  EJEMPLO_RESPUESTA_CREADA,
  EJEMPLO_RESPUESTA_EVENTO_MODIFICADO,
  EJEMPLO_RESPUESTA_NO_DISPONIBLE,
} from '../../src/http/openapi-hpp-ejemplos.js';
import { validarSincronizacionHpp } from '../../src/http/validators/hpp.validators.js';
import { configDePrueba } from '../helpers/config.js';
import { cargarContrato, type CasoDeContrato } from '../helpers/hpp-contract.js';

interface Operacion {
  description: string;
  tags: string[];
  security: Record<string, string[]>[];
  parameters: { name: string; in: string; required: boolean }[];
  requestBody: {
    content: {
      'application/json': {
        schema: Record<string, unknown>;
        examples: Record<string, { summary: string; value: unknown }>;
      };
    };
  };
  responses: Record<
    string,
    {
      description: string;
      headers?: Record<string, unknown>;
      content: Record<string, { example?: unknown }>;
    }
  >;
}

const documento = documentoOpenApi(configDePrueba());
const rutaPut = '/backend/dev/v1/hpp/atenciones/{atencionId}';
const operacion = (documento.paths?.[rutaPut] as { put: Operacion } | undefined)?.put;
const contrato = cargarContrato();
const caso = (id: string): CasoDeContrato | undefined => contrato.casos.find((c) => c.id === id);

describe('OpenAPI del PUT de sincronizacion', () => {
  it('publica la ruta con su etiqueta, parametros y seguridad', () => {
    expect(operacion).toBeDefined();
    expect(operacion?.tags).toEqual(['HPP']);
    expect(operacion?.security).toEqual([{ ApiKey: [], Bearer: [] }]);
    expect(operacion?.parameters.map((p) => `${p.in}:${p.name}:${String(p.required)}`)).toEqual([
      'path:atencionId:true',
      'header:Idempotency-Key:true',
    ]);
  });

  it('documenta todos los codigos de la especificacion', () => {
    expect(Object.keys(operacion?.responses ?? {}).sort()).toEqual(
      ['200', '201', '400', '401', '403', '409', '413', '415', '422', '429', '503'].sort(),
    );
  });

  it('el 503 declara Retry-After y la descripcion cita los codigos de error', () => {
    expect(operacion?.responses['503']?.headers).toEqual({
      'Retry-After': { $ref: '#/components/headers/RetryAfter' },
    });
    expect(
      (documento.components as { headers: Record<string, unknown> }).headers['RetryAfter'],
    ).toMatchObject({
      schema: { type: 'integer' },
    });
    expect(operacion?.responses['503']?.description).toContain('SERVIDOR_OCUPADO');
    expect(operacion?.responses['503']?.description).toContain('BASE_NO_DISPONIBLE');
    expect(operacion?.responses['409']?.description).toContain('HPP_VERSION_CONFLICTO');
    expect(operacion?.responses['422']?.description).toContain('HPP_EVENTO_MODIFICADO');
  });

  it('el limite de tamano y de frecuencia salen de la configuracion', () => {
    const descripcion = (documento.paths?.[rutaPut] as { put: { description: string } }).put
      .description;
    expect(descripcion).toContain('1048576 bytes');
    expect(descripcion).toContain('60 envios por minuto');
    expect(operacion?.responses['413']?.description).toContain('1048576');
  });

  it('el cuerpo se deriva del validador real y no admite campos desconocidos', () => {
    const esquema = operacion?.requestBody.content['application/json'].schema;
    expect(esquema?.['additionalProperties']).toBe(false);
    expect(Object.keys(esquema?.['properties'] as object).sort()).toEqual([
      'atencion',
      'versionBase',
    ]);
  });

  it('el esquema del cuerpo no tiene ningun campo de identidad de la paciente', () => {
    const texto = JSON.stringify(operacion?.requestBody.content['application/json'].schema);
    const claves = [...texto.matchAll(/"([A-Za-z]+)":/g)].map((m) => m[1]!.toLowerCase());
    for (const prohibido of [
      'nombre',
      'documento',
      'paciente',
      'identificacion',
      'cedula',
      'telefono',
      'email',
      'direccion',
    ]) {
      expect(claves).not.toContain(prohibido);
    }
  });

  it('el cuerpo de ejemplo cumple el validador real y es el del contrato', () => {
    expect(() => validarSincronizacionHpp(EJEMPLO_CUERPO_SINCRONIZACION)).not.toThrow();
    const ejemplos = operacion?.requestBody.content['application/json'].examples ?? {};
    expect(ejemplos['creacion']?.value).toEqual(EJEMPLO_CUERPO_SINCRONIZACION);
    expect(EJEMPLO_CUERPO_SINCRONIZACION).toEqual(caso('crear_201')?.peticion.cuerpo);
  });

  it('el ejemplo con medicion cumple el validador real y es el del contrato', () => {
    expect(() => validarSincronizacionHpp(EJEMPLO_CUERPO_CON_MEDICION)).not.toThrow();
    const ejemplos = operacion?.requestBody.content['application/json'].examples ?? {};
    expect(ejemplos['medicion']?.value).toEqual(EJEMPLO_CUERPO_CON_MEDICION);
    expect(EJEMPLO_CUERPO_CON_MEDICION).toEqual(caso('medicion_200')?.peticion.cuerpo);
  });

  it('el esquema del cuerpo distingue el evento de inicio del de medicion por su clase', () => {
    const texto = JSON.stringify(operacion?.requestBody.content['application/json'].schema);
    expect(texto).toContain('HPP_INICIO');
    expect(texto).toContain('HPP_MEDICION');
    expect(texto).toContain('sangradoMl');
    expect(texto).toContain('versionReglas');
  });

  it('la descripcion explica la medicion y sus limites', () => {
    expect(operacion?.description).toContain('HPP_MEDICION');
    expect(operacion?.description).toContain('200 mediciones');
  });

  it('los ejemplos de respuesta son los del contrato compartido con la app', () => {
    expect(EJEMPLO_RESPUESTA_CREADA).toEqual(caso('crear_201')?.respuesta.cuerpo);
    expect(EJEMPLO_RESPUESTA_APLICADA).toEqual(caso('actualizar_200')?.respuesta.cuerpo);
    expect(EJEMPLO_RESPUESTA_CONFLICTO).toEqual(caso('conflicto_409')?.respuesta.cuerpo);
    expect(EJEMPLO_RESPUESTA_EVENTO_MODIFICADO).toEqual(
      caso('evento_modificado_422')?.respuesta.cuerpo,
    );
    expect(EJEMPLO_RESPUESTA_NO_DISPONIBLE).toEqual(
      caso('base_no_disponible_503')?.respuesta.cuerpo,
    );
  });

  it('los ejemplos de respuesta estan en la operacion con el codigo que les corresponde', () => {
    const ejemploDe = (estado: string): unknown =>
      operacion?.responses[estado]?.content['application/json']?.example;
    expect(ejemploDe('201')).toEqual(EJEMPLO_RESPUESTA_CREADA);
    expect(ejemploDe('200')).toEqual(EJEMPLO_RESPUESTA_APLICADA);
    expect(ejemploDe('409')).toEqual(EJEMPLO_RESPUESTA_CONFLICTO);
    expect(ejemploDe('503')).toEqual(EJEMPLO_RESPUESTA_NO_DISPONIBLE);
  });

  it('declara los esquemas de respuesta de sincronizacion y de conflicto', () => {
    const esquemas = (documento.components as { schemas: Record<string, unknown> }).schemas;
    expect(esquemas['RespuestaSincronizacion']).toBeDefined();
    expect(esquemas['RespuestaConflictoSincronizacion']).toBeDefined();
  });

  it('documenta que HU-09 (Probabilidad de muerte) no cambia el contrato de sincronizacion', () => {
    expect(operacion?.description).toContain(
      'El aviso «Probabilidad de muerte» (HU-09, HUHPP_007) es solo informativo en la app',
    );
    const cuerpo = JSON.stringify(operacion?.requestBody.content['application/json'].schema);
    expect(cuerpo).not.toMatch(/muerte|fibrinogeno|deficit/i);
  });

  it('el documento publicado en docs/openapi.json coincide con el generado', () => {
    const publicado = JSON.parse(
      readFileSync(new URL('../../docs/openapi.json', import.meta.url), 'utf-8'),
    ) as { paths: Record<string, { put?: { description: string } }> };
    expect(publicado.paths[rutaPut]?.put?.description).toBe(operacion?.description);
  });

  it('publica la sonda de disponibilidad sin autenticacion', () => {
    const sonda = (
      documento.paths?.['/health/ready'] as { get: { security: unknown[]; responses: object } }
    ).get;
    expect(sonda.security).toEqual([]);
    expect(Object.keys(sonda.responses).sort()).toEqual(['200', '503']);
  });
});
