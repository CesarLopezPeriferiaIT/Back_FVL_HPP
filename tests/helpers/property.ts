/**
 * Parametros comunes de las pruebas de propiedades: 100 ejecuciones en local y 1.000 en CI.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */

/** Numero de casos que genera fast-check por propiedad. */
export const NUM_RUNS = process.env['CI'] ? 1000 : 100;
