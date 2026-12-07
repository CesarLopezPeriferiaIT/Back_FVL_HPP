/**
 * Lector propio del cuerpo de la sincronizacion de la atencion HPP.
 *
 * El `express.json()` global solo admite 100 KB; el envio de una atencion admite hasta
 * `HPP_SYNC_MAX_BODY_BYTES` (1 MiB por defecto). La ruta de sincronizacion se excluye del lector
 * global y usa este, que se coloca **despues** de autenticar: una peticion sin credenciales nunca
 * hace que el servidor lea un megabyte. Rechaza sin leer cuando `Content-Length` ya supera el
 * limite y corta la lectura en cuanto lo supera sin declararlo.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { Request, RequestHandler } from 'express';
import { AppError } from '../../shared/errors.js';

/** Ruta de sincronizacion: `/backend/{ambiente}/v{version}/hpp/atenciones/{id}`. */
const RUTA_SINCRONIZACION = /^\/backend\/[^/]+\/v\d+\/hpp\/atenciones\/[^/]+\/?$/;

/** Indica si la peticion es un envio de sincronizacion HPP (el lector global debe ignorarla). */
export const esSincronizacionHpp = (req: Pick<Request, 'method' | 'path'>): boolean =>
  req.method === 'PUT' && RUTA_SINCRONIZACION.test(req.path);

const errorCuerpoGrande = (maximo: number): AppError =>
  new AppError(
    'CUERPO_DEMASIADO_GRANDE',
    `El cuerpo supera el maximo de ${maximo.toString()} bytes.`,
    413,
  );

const esJson = (tipo: string | undefined): boolean =>
  tipo !== undefined && /^application\/json(\s*;\s*charset=utf-?8)?$/i.test(tipo.trim());

/** Crea el lector del cuerpo con el limite indicado en bytes. */
export const leerCuerpoDeSincronizacion =
  (maximoBytes: number): RequestHandler =>
  (req, res, next) => {
    if (!esJson(req.get('Content-Type'))) {
      next(
        new AppError('TIPO_DE_CONTENIDO_INVALIDO', 'El contenido debe ser application/json.', 415),
      );
      return;
    }
    const declarado = Number(req.get('Content-Length'));
    if (Number.isFinite(declarado) && declarado > maximoBytes) {
      res.setHeader('Connection', 'close');
      req.resume();
      next(errorCuerpoGrande(maximoBytes));
      return;
    }

    const trozos: Buffer[] = [];
    let recibido = 0;
    let terminado = false;
    const terminar = (error?: Error): void => {
      if (terminado) {
        return;
      }
      terminado = true;
      req.removeListener('data', alRecibir);
      req.removeListener('end', alTerminar);
      req.removeListener('error', alFallar);
      req.removeListener('close', alCerrar);
      if (error) {
        // Lo que quede por llegar se descarta sin guardarlo y la conexion se cierra al responder.
        res.setHeader('Connection', 'close');
        req.resume();
        next(error);
        return;
      }
      try {
        req.body = JSON.parse(Buffer.concat(trozos).toString('utf8')) as unknown;
      } catch {
        next(new AppError('JSON_INVALIDO', 'El cuerpo no es un JSON valido.', 400));
        return;
      }
      next();
    };
    const alRecibir = (trozo: Buffer | string): void => {
      const buffer = typeof trozo === 'string' ? Buffer.from(trozo) : trozo;
      recibido += buffer.length;
      if (recibido > maximoBytes) {
        terminar(errorCuerpoGrande(maximoBytes));
        return;
      }
      trozos.push(buffer);
    };
    const alTerminar = (): void => {
      terminar();
    };
    const alFallar = (): void => {
      terminar(new AppError('CUERPO_ILEGIBLE', 'No fue posible leer el cuerpo.', 400));
    };
    const alCerrar = (): void => {
      terminar(new AppError('CUERPO_INCOMPLETO', 'La conexion se cerro antes de terminar el envio.', 400));
    };
    req.on('data', alRecibir);
    req.on('end', alTerminar);
    req.on('error', alFallar);
    req.on('close', alCerrar);
  };
