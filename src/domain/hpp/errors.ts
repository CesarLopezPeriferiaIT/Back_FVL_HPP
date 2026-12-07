/**
 * Errores de negocio de la sincronizacion de la atencion HPP, con codigo estable y estado HTTP.
 * Los mensajes no contienen datos clinicos ni identificadores.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { AppError } from '../../shared/errors.js';

/** La atencion (o el recibo de la clave) pertenece a otro usuario. */
export const errorAtencionAjena = (): AppError =>
  new AppError('HPP_ATENCION_AJENA', 'No tiene acceso a esta atencion.', 403);

/** La misma clave de idempotencia llego con un cuerpo distinto. */
export const errorClaveReutilizada = (): AppError =>
  new AppError(
    'HPP_CLAVE_REUTILIZADA',
    'La clave de idempotencia ya se uso con un contenido distinto.',
    422,
  );

const CONTENIDO_MODIFICADO = {
  evento: ['HPP_EVENTO_MODIFICADO', 'Un evento ya registrado no puede cambiar su contenido.'],
  estado: ['HPP_ESTADO_MODIFICADO', 'Un estado ya registrado no puede cambiar su contenido.'],
  auditoria: [
    'HPP_AUDITORIA_MODIFICADA',
    'Un registro de auditoria ya guardado no puede cambiar su contenido.',
  ],
} as const;

/** Un evento, un estado o un registro de auditoria que ya existe llego con contenido distinto: son inmutables. */
export const errorContenidoModificado = (objeto: 'evento' | 'estado' | 'auditoria'): AppError => {
  const [codigo, mensaje] = CONTENIDO_MODIFICADO[objeto];
  return new AppError(codigo, mensaje, 422);
};

/** La atencion enviada no coincide con la que el servidor ya tiene (por ejemplo, otra visita). */
export const errorAtencionInconsistente = (): AppError =>
  new AppError('HPP_ATENCION_INCONSISTENTE', 'La atencion enviada no coincide con la registrada.', 422);

/** El identificador de la ruta no es el del episodio del cuerpo. */
export const errorIdentificadorDeRuta = (): AppError =>
  new AppError('HPP_IDENTIFICADOR_INCONSISTENTE', 'El identificador de la ruta no coincide con el del cuerpo.', 400);

/** Una referencia del envio (version de parametros, de contenido) no existe en el servidor. */
export const errorReferenciaInvalida = (): AppError =>
  new AppError(
    'HPP_REFERENCIA_INVALIDA',
    'El envio hace referencia a un dato que no existe en el servidor.',
    422,
  );

/** La atencion cambio mientras se guardaba y el reintento tampoco pudo: la app debe sincronizar de nuevo. */
export const errorConflictoDeEscritura = (): AppError =>
  new AppError(
    'HPP_CONFLICTO_ESCRITURA',
    'La atencion cambio mientras se guardaba. Intente sincronizar de nuevo.',
    409,
  );

/** La base de datos no respondio a tiempo o no esta disponible; la app debe reintentar. */
export const errorBaseNoDisponible = (): AppError =>
  new AppError('BASE_NO_DISPONIBLE', 'El servicio no puede atender la solicitud en este momento.', 503);

/**
 * Una escritura choco con otra concurrente (clave duplicada al insertar). El servicio repite la
 * transaccion una vez: la segunda lectura ya ve lo que escribio la primera.
 */
export class CarreraDeEscritura extends Error {
  constructor() {
    super('Escritura concurrente sobre la misma atencion o la misma clave.');
    this.name = 'CarreraDeEscritura';
  }
}
