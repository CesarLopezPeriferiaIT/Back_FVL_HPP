/**
 * Dobles minimos de peticion y respuesta de Express para probar middlewares y controladores sin
 * levantar un servidor: la respuesta registra estado, cabeceras y cuerpo JSON, y emite `finish` o
 * `close` cuando la prueba lo indica; la peticion es un flujo legible con cabeceras.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface RespuestaFalsa {
  respuesta: Response;
  estado: () => number | undefined;
  cabeceras: () => Record<string, string>;
  cuerpo: () => unknown;
  locals: () => Record<string, unknown>;
  /** El servidor termino de escribir la respuesta. */
  terminar: () => void;
  /** La conexion se corto. */
  cortar: () => void;
}

/** Respuesta falsa que implementa lo que usan los middlewares del servicio. */
export const crearRespuestaFalsa = (): RespuestaFalsa => {
  const emisor = new EventEmitter();
  let estado: number | undefined;
  let cuerpo: unknown;
  let enviada = false;
  const locals: Record<string, unknown> = {};
  const cabeceras: Record<string, string> = {};
  const respuesta = {
    status(codigo: number) {
      estado = codigo;
      return respuesta;
    },
    json(valor: unknown) {
      cuerpo = valor;
      enviada = true;
      emisor.emit('finish');
      return respuesta;
    },
    setHeader(nombre: string, valor: string) {
      cabeceras[nombre.toLowerCase()] = valor;
      return respuesta;
    },
    getHeader: (nombre: string) => cabeceras[nombre.toLowerCase()],
    once: (evento: string, oyente: () => void) => emisor.once(evento, oyente),
    on: (evento: string, oyente: () => void) => emisor.on(evento, oyente),
    get headersSent() {
      return enviada;
    },
    locals,
    get statusCode() {
      return estado ?? 200;
    },
  } as unknown as Response;
  return {
    respuesta,
    estado: () => estado,
    cabeceras: () => cabeceras,
    cuerpo: () => cuerpo,
    locals: () => locals,
    terminar: () => emisor.emit('finish'),
    cortar: () => emisor.emit('close'),
  };
};

export interface OpcionesPeticion {
  metodo?: string;
  ruta?: string;
  cabeceras?: Record<string, string>;
  /** Trozos del cuerpo; se entregan uno a uno. */
  cuerpo?: (Buffer | string)[];
  params?: Record<string, string>;
  /** Propiedades que dejan los middlewares anteriores (`sesion`, `apiKey`, `idPeticion`). */
  extra?: Record<string, unknown>;
}

/** Peticion falsa: un flujo legible con las propiedades de Express que usa el servicio. */
export const crearPeticionFalsa = (opciones: OpcionesPeticion = {}): Request => {
  const cabeceras = Object.fromEntries(
    Object.entries(opciones.cabeceras ?? {}).map(([nombre, valor]) => [nombre.toLowerCase(), valor]),
  );
  const flujo = Readable.from(opciones.cuerpo ?? [], { objectMode: false });
  return Object.assign(flujo, {
    method: opciones.metodo ?? 'PUT',
    path: opciones.ruta ?? '/',
    headers: cabeceras,
    params: opciones.params ?? {},
    get: (nombre: string): string | undefined => cabeceras[nombre.toLowerCase()],
    ...opciones.extra,
  }) as unknown as Request;
};

/** Resultado de ejecutar un middleware: lo que paso a `next` (error o nada). */
export interface EjecucionDeMiddleware {
  siguiente: boolean;
  error: unknown;
}

/**
 * Ejecuta un middleware y espera a que llame a `next`; si es asincrono, tambien termina cuando su
 * promesa se resuelve (un controlador) o se rechaza (el error que Express llevaria al manejador).
 */
export const ejecutarMiddleware = async (
  middleware: RequestHandler,
  req: Request,
  res: Response,
  esperar: 'siguiente' | 'inmediato' = 'siguiente',
): Promise<EjecucionDeMiddleware> =>
  new Promise((resolver) => {
    const siguiente: NextFunction = (error?: unknown) => {
      resolver({ siguiente: true, error });
    };
    let retorno: unknown;
    try {
      retorno = middleware(req, res, siguiente);
    } catch (error) {
      // Express lleva lo que un manejador sincrono lanza al manejador de errores.
      resolver({ siguiente: true, error });
      return;
    }
    if (retorno instanceof Promise) {
      // Un manejador asincrono que termina sin llamar a `next` (un controlador) ya respondio.
      retorno.then(
        () => {
          resolver({ siguiente: false, error: undefined });
        },
        (error: unknown) => {
          resolver({ siguiente: true, error });
        },
      );
    }
    // Un manejador sincrono que ya respondio y no llamo a `next` (una sonda) tampoco volvera a
    // avisar: se da por terminado.
    if (esperar === 'inmediato' || (!(retorno instanceof Promise) && res.headersSent)) {
      resolver({ siguiente: false, error: undefined });
    }
  });
