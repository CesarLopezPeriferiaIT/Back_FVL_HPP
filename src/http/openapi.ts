/**
 * Construye el documento OpenAPI 3.1 que describe la API publica del microservicio HPP.
 *
 * Los esquemas de los cuerpos de peticion se derivan de los mismos validadores de zod que validan
 * el trafico en tiempo de ejecucion, de modo que la documentacion publicada no puede alejarse de lo
 * que el servicio acepta.
 *
 * @author Jorge Vidal Orozco
 * @version 1.3.0
 */
import { z } from 'zod';
import type {
  HeaderObject,
  OpenAPIObject,
  ParameterObject,
  RequestBodyObject,
  ResponseObject,
  SchemaObject,
  SecurityRequirementObject,
} from 'openapi3-ts/oas31';
import type { AppConfig } from '../config/env.js';
import { sincronizacionHppSchema } from './validators/hpp.validators.js';
import {
  EJEMPLO_CUERPO_CON_ACTIVACION,
  EJEMPLO_CUERPO_CON_ACTUACION,
  EJEMPLO_CUERPO_CON_CAUSAS_Y_SEGUNDA_LINEA,
  EJEMPLO_CUERPO_CON_CONTACTO,
  EJEMPLO_CUERPO_CON_MEDICION,
  EJEMPLO_CUERPO_SINCRONIZACION,
  EJEMPLO_RESPUESTA_APLICADA,
  EJEMPLO_RESPUESTA_CONFLICTO,
  EJEMPLO_RESPUESTA_CREADA,
  EJEMPLO_RESPUESTA_EVENTO_MODIFICADO,
  EJEMPLO_RESPUESTA_NO_DISPONIBLE,
} from './openapi-hpp-ejemplos.js';

/** Prefijo de las rutas de la API, igual al que usa el enrutador en tiempo de ejecucion. */
const prefijo = (config: AppConfig): string => `/backend/${config.ambiente}/v${config.apiVersion}`;

/**
 * Convierte un esquema de zod a JSON Schema de entrada. Se usa la entrada y no la salida porque
 * lo que se documenta es lo que el cliente envia, no lo que devuelve el servicio.
 */
const esquemaJson = (esquema: z.ZodType): Record<string, unknown> => {
  const generado = z.toJSONSchema(esquema, { io: 'input' }) as Record<string, unknown>;
  const copia = { ...generado };
  delete copia['$schema'];
  return copia;
};

const ESQUEMA_ERROR: SchemaObject = {
  type: 'object',
  properties: {
    codigo: { type: 'string', description: 'Identificador estable del error.' },
    detalles: {
      type: 'array',
      items: { type: 'string' },
      description: 'Detalle de cada incidencia detectada.',
    },
  },
  required: ['codigo', 'detalles'],
};

/**
 * Envuelve un esquema de contenido dentro del formato estandar de respuesta de la institucion.
 */
const envolver = (data: SchemaObject): SchemaObject => ({
  type: 'object',
  properties: {
    message: { type: 'string', description: 'Texto legible del resultado.' },
    error: {
      oneOf: [{ $ref: '#/components/schemas/Error' }, { type: 'null' }],
      description: 'Detalle del error, o null cuando la operacion fue exitosa.',
    },
    code: { type: 'integer', description: 'Cero en exito, o el codigo HTTP equivalente en error.' },
    data,
  },
  required: ['message', 'error', 'code', 'data'],
});

const DATOS_LIBRES: SchemaObject = {
  type: ['object', 'null'],
  additionalProperties: true,
};

const DATOS_NULOS: SchemaObject = { type: 'null' };

const cuerpoDePeticion = (
  esquema: z.ZodType,
  ejemplos?: Record<string, { summary: string; value: unknown }>,
): RequestBodyObject => ({
  required: true,
  content: {
    'application/json': {
      schema: esquemaJson(esquema),
      ...(ejemplos === undefined ? {} : { examples: ejemplos }),
    },
  },
});

const ENCABEZADO_RETRY_AFTER: HeaderObject = {
  description: 'Segundos que el cliente debe esperar antes de reintentar.',
  schema: { type: 'integer', minimum: 1 },
};

/** Respuesta de error de la sincronizacion: describe los codigos posibles y, si se pasa, un ejemplo. */
const respuestaDeSincronizacion = (
  descripcion: string,
  opciones: { esquema?: string; ejemplo?: unknown; conRetryAfter?: boolean } = {},
): ResponseObject => ({
  description: descripcion,
  ...(opciones.conRetryAfter
    ? { headers: { 'Retry-After': { $ref: '#/components/headers/RetryAfter' } } }
    : {}),
  content: {
    'application/json': {
      schema: { $ref: `#/components/schemas/${opciones.esquema ?? 'RespuestaError'}` },
      ...(opciones.ejemplo === undefined ? {} : { example: opciones.ejemplo }),
    },
  },
});

const seguridadApiKeyYUsuario: SecurityRequirementObject[] = [{ ApiKey: [], Bearer: [] }];

/**
 * Construye el documento OpenAPI de la API para el ambiente configurado.
 */
export const documentoOpenApi = (config: AppConfig): OpenAPIObject => {
  const raiz = prefijo(config);

  return {
    openapi: '3.1.0',
    info: {
      title: 'Microservicio HPP',
      version: `v${config.apiVersion}`,
      description: [
        'API de sincronizacion de la atencion de hemorragia posparto (HPP) de la Fundacion Valle',
        'del Lili.',
        '',
        'Todas las rutas de negocio cuelgan del prefijo versionado del ambiente en el que se',
        'publica el servicio. Las respuestas usan el formato estandar `message`, `error`, `code` y',
        '`data`, con `code` en cero cuando la operacion fue exitosa.',
        '',
        'Este servicio no emite credenciales: la API Key (cabecera `X-API-Key`, alcance `hpp:sync`)',
        'y el token de acceso (cabecera `Authorization`) los emite el microservicio de login.',
      ].join('\n'),
    },
    servers: [{ url: '/', description: `Ambiente ${config.ambiente}` }],
    tags: [
      { name: 'Servicio', description: 'Informacion y estado del servicio.' },
      {
        name: 'HPP',
        description: 'Sincronizacion de la atencion de hemorragia posparto desde la app movil.',
      },
    ],
    components: {
      headers: { RetryAfter: ENCABEZADO_RETRY_AFTER },
      securitySchemes: {
        ApiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description:
            'Credencial del cliente. La emite el microservicio de login al registrar la instalacion; ' +
            'aqui solo se valida contra su hash SHA-256.',
        },
        Bearer: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Token de acceso del usuario, con vigencia de 15 minutos.',
        },
      },
      schemas: {
        Error: ESQUEMA_ERROR,
        Respuesta: envolver(DATOS_LIBRES),
        RespuestaError: envolver(DATOS_NULOS),
        RespuestaSincronizacion: envolver({
          type: 'object',
          properties: {
            version: {
              type: 'string',
              description:
                'Version de la atencion en el servidor: 8 bytes en base64. Se envia como ' +
                '`versionBase` en el siguiente envio.',
              example: 'AAAAAAAAAAE=',
            },
            estado: { type: 'string', enum: ['APLICADA'] },
          },
          required: ['version', 'estado'],
        }),
        RespuestaConflictoSincronizacion: envolver({
          type: 'object',
          properties: {
            versionServidor: {
              type: ['string', 'null'],
              description: 'Version actual de la atencion en el servidor.',
            },
            resumen: {
              type: 'object',
              properties: {
                eventos: { type: 'integer', description: 'Eventos que el servidor ya tiene.' },
                estados: { type: 'integer', description: 'Estados que el servidor ya tiene.' },
                cerrada: {
                  type: 'boolean',
                  description: 'La atencion ya esta cerrada en el servidor.',
                },
              },
              required: ['eventos', 'estados', 'cerrada'],
            },
          },
          required: ['versionServidor', 'resumen'],
        }),
      },
    },
    paths: {
      '/': {
        get: {
          tags: ['Servicio'],
          summary: 'Informacion del servicio',
          description:
            'Responde siempre con el nombre del servicio, su version y el ambiente. La raiz nunca ' +
            'devuelve 404 para que el escaner de seguridad pueda evaluarla.',
          security: [],
          responses: {
            '200': {
              description: 'Servicio disponible.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/Respuesta' } },
              },
            },
          },
        },
      },
      '/health': {
        get: {
          tags: ['Servicio'],
          summary: 'Estado de salud',
          description: 'Ruta usada por el healthcheck del contenedor.',
          security: [],
          responses: {
            '200': {
              description: 'Servicio saludable.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/Respuesta' } },
              },
            },
          },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Servicio'],
          summary: 'Disponibilidad para atender',
          description:
            'Consulta la base de datos (con un tope de tiempo y un resultado que se reutiliza unos ' +
            'segundos). Responde solo `{ estado }`: nunca revela el motivo de un fallo. Mientras el ' +
            'servicio se apaga responde 503 para que el balanceador deje de enviarle trafico.',
          security: [],
          responses: {
            '200': {
              description: 'El servicio puede atender.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/Respuesta' } },
              },
            },
            '503': respuestaDeSincronizacion('El servicio no esta disponible (NO_DISPONIBLE).', {
              conRetryAfter: true,
            }),
          },
        },
      },
      [`${raiz}/hpp/atenciones/{atencionId}`]: {
        put: {
          tags: ['HPP'],
          summary: 'Sincroniza una atencion',
          description: [
            'Crea o actualiza una atencion completa (estados, eventos y auditoria de datos criticos) desde la app. El servidor ',
            'solo agrega: nunca borra ni modifica lo ya registrado. Cada envio es idempotente por la ',
            'cabecera `Idempotency-Key`: repetir el mismo envio responde 200 con la misma version.',
            '',
            '`versionBase` es la version que la app conocia (`null` si la atencion es nueva). Si ',
            'ya no es la actual, responde 409 con la version del servidor y un resumen para que la ',
            'app sincronice de nuevo.',
            '',
            `Limites: el cuerpo admite hasta ${config.sync.maxBodyBytes.toString()} bytes; cada ` +
              `instalacion puede hacer ${config.sync.ratePerInstallation.toString()} envios por minuto ` +
              `(429 al superarlo); el servicio atiende ${config.sync.maxInflight.toString()} envios ` +
              `a la vez y deja ${config.sync.queueMax.toString()} esperando (503 con Retry-After si se ` +
              'llena). Un 503 es transitorio: el cliente debe esperar lo que indica Retry-After.',
            '',
            'La API Key necesita el permiso `hpp:sync`. La atencion solo la puede enviar el ',
            'usuario que la creo. El cuerpo no lleva datos de identidad de la paciente: solo su fecha ',
            'de nacimiento y su peso, que viajan en el detalle del evento de inicio (`inicio`) y se ',
            'corrigen con un evento de correccion; cada cambio de esos datos queda en `auditoria` ',
            '(valor anterior, valor nuevo y hora del dispositivo; el actor sale del token y la hora de ',
            'recepcion la pone el servidor). La auditoria solo se agrega: un registro ya guardado ',
            'que llega distinto responde 422 `HPP_AUDITORIA_MODIFICADA`.',
            '',
            'Una medicion confirmada (UoW-HU-03) viaja como evento `HPP_MEDICION` con el detalle ',
            '`medicion`: lo que la persona digito (sangrado, tiempo, presion, frecuencia, ',
            'temperatura, estado clinico y hemoglobina) y la version de las reglas con que se ',
            'confirmo. El indice de shock, el resultado y el estadio no viajan: se recalculan con ',
            'esas reglas. Todas las claves de `medicion` son obligatorias (las opcionales van en ',
            '`null`); la sistolica debe ser mayor que la diastolica y hay techos absolutos ',
            '(0 a 3.000 mL; 300 mmHg y 300 lpm; temperatura 32,0 a 43,0 °C; hemoglobina 1,0 a 30,0 ',
            'g/dL). Una medicion no se corrige ni se borra: una ya guardada que llega distinta ',
            'responde 422 `HPP_EVENTO_MODIFICADO`. Una atencion admite hasta 200 mediciones. La ',
            'app envia siempre el cuerpo completo, con todas sus mediciones.',
            '',
            'La activacion del equipo (UoW-HU-11, contrato v4) viaja como evento `HPP_ACTIVACION` con ',
            'el detalle `activacion`: `equipoDefinido` (el «Hecho» de P-07; la hora es la del evento) ',
            'y `lider`, una linea opcional de hasta 40 caracteres con el nombre o el rol (letras, ',
            "digitos, espacios y `. , ' ( ) / -`; en `null` si no se escribio). El primer evento no ",
            'corrige a otro; cada cambio posterior es un evento nuevo que corrige al anterior. No ',
            'lleva version de parametros ni de contenido. Cada cambio del lider queda en `auditoria` ',
            'con el campo `LIDER`. Una atencion admite hasta 100 eventos de activacion.',
            '',
            'El contacto con el Hospital Padrino (UoW-HU-13, contrato v5) viaja como evento ',
            '`CONTACTO` con el detalle `contacto`: `motivo`, que dice a que aviso responde el «Hecho» ',
            '(`CONFIRMACION_HPP` en P-05, `ESTADIO` en P-07); la hora es la del evento. No viaja ',
            'ningun dato de la paciente ni el numero marcado: la app solo deja constancia de la hora. ',
            'Un contacto nunca corrige a otro evento ni lleva version de parametros o de contenido, y ',
            'no se modifica: uno ya guardado que llega distinto responde 422 `HPP_EVENTO_MODIFICADO`. ',
            'Una atencion admite varios, hasta 50. La app y el servidor deben desplegarse juntos: ',
            'un servidor anterior a la version 5 rechaza la clase `CONTACTO` con 400.',
            '',
            'Los pasos A-B-C del protocolo de estadio y sus medicamentos (UoW-HU-14, contrato v6) ',
            'viajan como eventos `ACTUACION` con el detalle `actuacion`: `dominio` (`HPP_AB_CDE`; ',
            '`HPP_SEGUNDA_LINEA` desde la version 7), `codigo` del catalogo, `realizada`, `via` (solo el misoprostol: ',
            '`SUBLINGUAL` o `INTRARRECTAL`) y `dosisOrdinal` (solo los medicamentos: el numero de la ',
            'administracion). La hora es la del evento y la dosis es la del protocolo: no viaja. Un ',
            'registro es `realizada: true` y no corrige a otro; un error nunca se borra: se anula con ',
            'un evento nuevo `realizada: false` que senala al registro equivocado del mismo envio ',
            '(`corrigeEventoId`), con el mismo codigo, via y numero, y con el motivo fijo ',
            '`ERROR_DE_REGISTRO`; cada registro se anula a lo mas una vez. No lleva version de ',
            'parametros ni de contenido y uno ya guardado que llega distinto responde 422 ',
            '`HPP_EVENTO_MODIFICADO`. Una atencion admite hasta 200 eventos de actuacion. Un ',
            'servidor anterior a la version 6 rechaza la clase `ACTUACION` con 400.',
            '',
            'El diagnostico diferencial 4T, evitar la hipotermia y las medidas ante «NO hay control del ',
            'sangrado» (UoW-HU-15 y UoW-HU-16, contrato v7) viajan en el mismo evento `ACTUACION`: el ',
            'paso D es `DIAGNOSTICO_4T` y el paso E `EVITAR_HIPOTERMIA` (dominio `HPP_AB_CDE`); el TANN, ',
            'la compresion externa de la aorta y el balon hemostatico (`TANN`, ',
            '`COMPRESION_EXTERNA_DE_LA_AORTA`, `BALON_HEMOSTATICO`) usan el dominio `HPP_SEGUNDA_LINEA`; ',
            'un codigo solo vale en su dominio. El detalle `actuacion` lleva ahora la clave `causas`, ',
            'obligatoria: es `null` en todo evento salvo en la seleccion de causas del diagnostico 4T, ',
            'donde es la lista de causas marcadas (`TONO`, `TRAUMA`, `TEJIDO`, `TROMBINA`, sin repetir, ',
            'y vacia si se desmarcaron todas). Cada cambio de la seleccion es un evento nuevo y vale la ',
            'ultima por hora; una seleccion no se anula (si se anula el «Hecho» del paso D). El servidor ',
            'guarda las causas en `mat_seleccion` (una fila por causa, con su respuesta) y las devuelve ',
            'en el orden del catalogo. La app y el servidor deben desplegarse juntos: un servidor ',
            'anterior a la version 7 rechaza `causas` y el dominio `HPP_SEGUNDA_LINEA` con 400.',
          ].join('\n'),
          security: seguridadApiKeyYUsuario,
          parameters: [
            {
              name: 'atencionId',
              in: 'path',
              required: true,
              description: 'Identificador del episodio. Debe ser igual a `atencion.episodioId`.',
              schema: { type: 'string', format: 'uuid' },
            } satisfies ParameterObject,
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: true,
              description:
                'UUID v4 en minuscula que genera la app para cada envio y reutiliza al reintentarlo.',
              schema: { type: 'string', format: 'uuid' },
            } satisfies ParameterObject,
          ],
          requestBody: cuerpoDePeticion(sincronizacionHppSchema, {
            creacion: {
              summary: 'Primer envio: crea la atencion con su evento de inicio.',
              value: EJEMPLO_CUERPO_SINCRONIZACION,
            },
            medicion: {
              summary: 'Agrega una medicion confirmada (evento HPP_MEDICION) y avanza a P05.',
              value: EJEMPLO_CUERPO_CON_MEDICION,
            },
            activacion: {
              summary: 'Define al lider y marca «Hecho» (eventos HPP_ACTIVACION) en P07.',
              value: EJEMPLO_CUERPO_CON_ACTIVACION,
            },
            contacto: {
              summary: 'Registra dos contactos con el Hospital Padrino (eventos CONTACTO) en P07.',
              value: EJEMPLO_CUERPO_CON_CONTACTO,
            },
            actuacion: {
              summary:
                'Registra pasos A-B-C y dosis, y anula un registro equivocado (eventos ACTUACION) en P08.',
              value: EJEMPLO_CUERPO_CON_ACTUACION,
            },
            causasYSegundaLinea: {
              summary:
                'Registra las causas 4T, los pasos D y E y las medidas de segunda linea (eventos ACTUACION) en P09.',
              value: EJEMPLO_CUERPO_CON_CAUSAS_Y_SEGUNDA_LINEA,
            },
          }),
          responses: {
            '201': respuestaDeSincronizacion('La atencion se creo.', {
              esquema: 'RespuestaSincronizacion',
              ejemplo: EJEMPLO_RESPUESTA_CREADA,
            }),
            '200': respuestaDeSincronizacion(
              'La atencion se actualizo, o se repitio un envio ya aplicado.',
              { esquema: 'RespuestaSincronizacion', ejemplo: EJEMPLO_RESPUESTA_APLICADA },
            ),
            '400': respuestaDeSincronizacion(
              'Cuerpo o cabeceras invalidos: VALIDACION_FALLIDA, HPP_IDENTIFICADOR_INCONSISTENTE, ' +
                'JSON_INVALIDO, CUERPO_ILEGIBLE o CUERPO_INCOMPLETO.',
            ),
            '401': respuestaDeSincronizacion(
              'Falta o no es valida la API Key (API_KEY_REQUERIDA, API_KEY_INVALIDA, ' +
                'API_KEY_REVOCADA) o el token de acceso (TOKEN_REQUERIDO).',
            ),
            '403': respuestaDeSincronizacion(
              'La API Key no tiene el permiso hpp:sync (API_KEY_SIN_PERMISO) o la atencion ' +
                'pertenece a otro usuario (HPP_ATENCION_AJENA).',
            ),
            '409': respuestaDeSincronizacion(
              'La atencion cambio en el servidor (HPP_VERSION_CONFLICTO) o cambio mientras se ' +
                'guardaba (HPP_CONFLICTO_ESCRITURA). La app debe sincronizar de nuevo.',
              {
                esquema: 'RespuestaConflictoSincronizacion',
                ejemplo: EJEMPLO_RESPUESTA_CONFLICTO,
              },
            ),
            '413': respuestaDeSincronizacion(
              `El cuerpo supera ${config.sync.maxBodyBytes.toString()} bytes (CUERPO_DEMASIADO_GRANDE).`,
            ),
            '415': respuestaDeSincronizacion(
              'El tipo de contenido no es application/json (TIPO_DE_CONTENIDO_INVALIDO).',
            ),
            '422': respuestaDeSincronizacion(
              'El envio contradice lo ya registrado: HPP_CLAVE_REUTILIZADA, HPP_EVENTO_MODIFICADO, ' +
                'HPP_ESTADO_MODIFICADO, HPP_AUDITORIA_MODIFICADA, HPP_ATENCION_INCONSISTENTE o ' +
                'HPP_REFERENCIA_INVALIDA.',
              { ejemplo: EJEMPLO_RESPUESTA_EVENTO_MODIFICADO },
            ),
            '429': respuestaDeSincronizacion(
              'La instalacion o el origen superaron su limite de envios (RATE_LIMIT_EXCEDIDO).',
            ),
            '503': respuestaDeSincronizacion(
              'El servicio esta ocupado (SERVIDOR_OCUPADO) o la base de datos no responde ' +
                '(BASE_NO_DISPONIBLE). Se debe esperar lo que indica Retry-After.',
              { ejemplo: EJEMPLO_RESPUESTA_NO_DISPONIBLE, conRetryAfter: true },
            ),
          },
        },
      },
    },
  };
};
