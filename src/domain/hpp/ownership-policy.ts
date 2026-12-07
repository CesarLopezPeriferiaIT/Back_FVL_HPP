/**
 * Politica de propiedad: una atencion solo la ve y la modifica el usuario que la creo.
 *
 * Compara los identificadores sin distinguir mayusculas porque SQL Server devuelve los
 * `uniqueidentifier` en mayuscula y los tokens los llevan en minuscula.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { errorAtencionAjena } from './errors.js';

/** Indica si el usuario del token es el propietario registrado. */
export const esPropietario = (propietarioId: string, usuarioId: string): boolean =>
  propietarioId.toLowerCase() === usuarioId.toLowerCase();

/**
 * Exige que el usuario del token sea el propietario.
 *
 * @throws AppError 403 cuando la atencion es de otro usuario.
 */
export const exigirPropietario = (propietarioId: string, usuarioId: string): void => {
  if (!esPropietario(propietarioId, usuarioId)) {
    throw errorAtencionAjena();
  }
};
