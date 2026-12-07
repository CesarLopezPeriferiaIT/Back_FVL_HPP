/**
 * Segundos que se pide esperar antes de reintentar (`Retry-After`): una base fija mas un poco de
 * azar para que los clientes que fallaron a la vez no vuelvan todos al mismo instante.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */

export interface OpcionesDeRetryAfter {
  baseSegundos: number;
  /** Maximo de segundos que se suman a la base (inclusive). */
  azarMaximoSegundos: number;
  /** Fuente de azar en [0, 1): inyectable para las pruebas. */
  aleatorio?: () => number;
}

/** Devuelve la funcion que calcula el valor entero de `Retry-After`, entre la base y base + azar. */
export const crearRetryAfter = (opciones: OpcionesDeRetryAfter): (() => number) => {
  const aleatorio = opciones.aleatorio ?? Math.random;
  return () =>
    opciones.baseSegundos + Math.floor(aleatorio() * (opciones.azarMaximoSegundos + 1));
};
