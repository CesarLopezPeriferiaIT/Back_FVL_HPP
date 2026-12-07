/**
 * Utilidades criptograficas usadas para comparar credenciales de cliente sin guardarlas.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { createHash } from 'node:crypto';

/** Longitud en caracteres que se expone en los logs para identificar una API Key. */
export const LONGITUD_PREFIJO_LOG = 8;

/**
 * Calcula el hash SHA-256 de un valor en hexadecimal.
 *
 * Se usa para buscar la API Key recibida: la base solo guarda su hash, calculado por login al
 * emitirla. El valor es aleatorio y largo, por lo que no requiere un algoritmo de derivacion lento.
 */
export const sha256 = (valor: string): string =>
  createHash('sha256').update(valor, 'utf8').digest('hex');

/**
 * Extrae el prefijo de una API Key para poder identificarla en los logs sin exponerla.
 */
export const prefijoDeClave = (clave: string): string => clave.slice(0, LONGITUD_PREFIJO_LOG);
