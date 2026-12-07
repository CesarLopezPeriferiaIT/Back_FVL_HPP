/**
 * Translate application and validation errors into safe HTTP responses.
 *
 * Las respuestas nunca llevan trazas ni rutas internas. El registro del servidor tampoco las lleva
 * en produccion: solo el nombre y el codigo del error y la correlacion de la peticion.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.1.0
 */
import type { ErrorRequestHandler, Request } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { responderError } from '../http-response.js';
import { plantillaDeRuta } from './request-log.js';

export interface OpcionesManejadorErrores {
  /** En `prd` el registro no incluye la traza del error. */
  ambiente?: string;
  /** Segundos de `Retry-After` para las respuestas 503; sin esta funcion no se agrega la cabecera. */
  retryAfterSegundos?: () => number;
}

/** Errores del lector de cuerpos de Express (`body-parser`): traen `type` y `status`. */
const errorDeLectorDeCuerpo = (
  error: unknown,
): { status: number; tipo: string } | undefined => {
  if (typeof error !== 'object' || error === null) return undefined;
  const { type, status } = error as { type?: unknown; status?: unknown };
  if (typeof type !== 'string' || typeof status !== 'number') return undefined;
  if (!/^(entity\.|encoding\.|charset\.|request\.|stream\.|parameters\.)/.test(type)) return undefined;
  return { status, tipo: type };
};

const traducirErrorDeCuerpo = (
  tipo: string,
): { status: number; codigo: string; mensaje: string } => {
  switch (tipo) {
    case 'entity.too.large':
      return { status: 413, codigo: 'CUERPO_DEMASIADO_GRANDE', mensaje: 'El cuerpo supera el maximo permitido.' };
    case 'entity.parse.failed':
      return { status: 400, codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo no es un JSON valido.' };
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return { status: 415, codigo: 'TIPO_DE_CONTENIDO_INVALIDO', mensaje: 'La codificacion del cuerpo no esta soportada.' };
    default:
      return { status: 400, codigo: 'CUERPO_ILEGIBLE', mensaje: 'No fue posible leer el cuerpo de la peticion.' };
  }
};

/** Datos del error que pueden registrarse: nombre y codigo del driver o del sistema. */
const resumenDelError = (error: unknown, conTraza: boolean): Record<string, unknown> => {
  const resumen: Record<string, unknown> = {
    errorNombre: error instanceof Error ? error.name : typeof error,
  };
  const codigo = (error as { code?: unknown } | null)?.code;
  if (typeof codigo === 'string' || typeof codigo === 'number') {
    resumen['errorCodigo'] = codigo;
  }
  if (conTraza && error instanceof Error && error.stack) {
    resumen['traza'] = error.stack;
  }
  return resumen;
};

const contextoDeLaPeticion = (req: Request): Record<string, unknown> => ({
  idPeticion: req.idPeticion,
  metodo: req.method,
  ruta: plantillaDeRuta(req),
});

export const manejadorErrores =
  (logger: Logger, opciones: OpcionesManejadorErrores = {}): ErrorRequestHandler =>
  (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof AppError) {
      // Un 503 es transitorio: se le pide al cliente que espere un poco antes de reintentar.
      if (error.status === 503 && opciones.retryAfterSegundos && !res.getHeader('Retry-After')) {
        res.setHeader('Retry-After', String(opciones.retryAfterSegundos()));
      }
      responderError(res, error.status, error.codigo, error.message, error.detalles);
      return;
    }
    if (error instanceof ZodError) {
      responderError(
        res,
        400,
        'VALIDACION_FALLIDA',
        'La validacion fallo.',
        error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      );
      return;
    }
    const delCuerpo = errorDeLectorDeCuerpo(error);
    if (delCuerpo) {
      const { status, codigo, mensaje } = traducirErrorDeCuerpo(delCuerpo.tipo);
      responderError(res, status, codigo, mensaje);
      return;
    }
    logger.error('Error interno', {
      ...contextoDeLaPeticion(req),
      ...resumenDelError(error, opciones.ambiente !== 'prd'),
    });
    responderError(res, 500, 'ERROR_INTERNO', 'Ocurrio un error interno.');
  };
