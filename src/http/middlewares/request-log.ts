/**
 * Registro por peticion: una linea JSON al terminar cada respuesta, con campos permitidos.
 *
 * Contiene la correlacion, el metodo, la ruta con plantilla (sin identificadores), el estado, la
 * duracion, la instalacion, la version de la app y un codigo de evento del catalogo. Nunca el
 * cuerpo, las cabeceras de autenticacion, el correo ni contenido clinico.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { Request, RequestHandler } from 'express';
import type { Logger } from '../../shared/logger.js';
import { esSincronizacionHpp } from './sync-body-parser.js';

/** Catalogo de codigos de evento del registro por peticion. */
export const CODIGOS_DE_EVENTO = [
  'SYNC_PUT_APPLIED',
  'SYNC_PUT_CONFLICT',
  'SYNC_PUT_REPLAY',
  'SYNC_PUT_REJECTED',
  'AUTH_FAILED',
  'FORBIDDEN',
  'RATE_LIMITED',
  'DB_TIMEOUT',
  'OVERLOADED',
] as const;

export type CodigoDeEvento = (typeof CODIGOS_DE_EVENTO)[number];

const esCodigoDeEvento = (valor: unknown): valor is CodigoDeEvento =>
  CODIGOS_DE_EVENTO.some((codigo) => codigo === valor);

export interface DatosDeRespuesta {
  /** Evento que dejo el controlador (`res.locals.evento`). */
  eventoMarcado?: unknown;
  estado: number;
  /** Codigo de error de la respuesta (`res.locals.codigoError`). */
  codigoError?: unknown;
  esSincronizacion: boolean;
}

/** Clasifica una respuesta en un codigo del catalogo, o nada si no corresponde a ninguno. */
export const eventoDeRespuesta = (datos: DatosDeRespuesta): CodigoDeEvento | undefined => {
  if (esCodigoDeEvento(datos.eventoMarcado)) {
    return datos.eventoMarcado;
  }
  if (datos.estado === 401) return 'AUTH_FAILED';
  if (datos.estado === 403) return 'FORBIDDEN';
  if (datos.estado === 429) return 'RATE_LIMITED';
  if (datos.codigoError === 'SERVIDOR_OCUPADO') return 'OVERLOADED';
  if (datos.codigoError === 'BASE_NO_DISPONIBLE') return 'DB_TIMEOUT';
  if (datos.esSincronizacion && datos.estado >= 400 && datos.estado < 500) {
    return 'SYNC_PUT_REJECTED';
  }
  return undefined;
};

const VERSION_DE_APP = /^[0-9A-Za-z._+-]{1,32}$/;
const SONDAS = /\/health(\/ready)?$/;

/** Ruta con plantilla (`/atenciones/:atencionId`): nunca la URL con los valores reales. */
export const plantillaDeRuta = (req: Pick<Request, 'baseUrl' | 'route'>): string => {
  const ruta: unknown = (req.route as { path?: unknown } | undefined)?.path;
  return typeof ruta === 'string' ? `${req.baseUrl}${ruta}` : '(sin ruta)';
};

export const registrarPeticiones =
  (logger: Logger, ahora: () => number = Date.now): RequestHandler =>
  (req, res, next) => {
    const inicio = ahora();
    res.once('finish', () => {
      // Las sondas se consultan cada pocos segundos: registrarlas solo agrega ruido.
      if (SONDAS.test(req.path)) {
        return;
      }
      const estado = res.statusCode;
      const evento = eventoDeRespuesta({
        eventoMarcado: res.locals['evento'],
        estado,
        codigoError: res.locals['codigoError'],
        esSincronizacion: esSincronizacionHpp(req),
      });
      const version = req.get('X-App-Version');
      const contexto: Record<string, unknown> = {
        idPeticion: req.idPeticion,
        metodo: req.method,
        ruta: plantillaDeRuta(req),
        estado,
        duracionMs: ahora() - inicio,
      };
      if (req.apiKey) contexto['instalacionId'] = req.apiKey.uuid;
      if (version !== undefined && VERSION_DE_APP.test(version)) contexto['versionApp'] = version;
      if (evento) contexto['evento'] = evento;

      if (estado >= 500 && estado !== 503) {
        logger.error('http.peticion', contexto);
      } else if (estado >= 400) {
        logger.warn('http.peticion', contexto);
      } else {
        logger.info('http.peticion', contexto);
      }
    });
    next();
  };
