/**
 * Lectura de las llaves publicas RSA con las que se verifican los tokens de acceso (RS256).
 *
 * Este servicio solo tiene llaves publicas: no puede firmar tokens. Copia de solo verificacion de
 * `Back_FVL_Login/src/domain/jwt-keys.ts`: si cambia una regla de validacion alla, debe cambiar
 * aqui. La huella (`kid`) es la de RFC 7638, la misma que Login pone en la cabecera del token.
 * Ningun mensaje de error incluye material de llave.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { createHash, createPublicKey } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

/** Tamano minimo aceptado para la llave RSA. */
export const BITS_MINIMOS = 2048;

/** Llave publica lista para verificar tokens. */
export interface LlavePublica {
  kid: string;
  /** Llave en formato PEM (SPKI). */
  pem: string;
}

const BLOQUE_PUBLICA = /-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/g;

/**
 * Normaliza un PEM que llego por una variable de entorno: acepta los saltos de linea escritos
 * como `\n` literal, que es lo habitual en un `.env` de una sola linea.
 */
export const normalizarPem = (texto: string): string => texto.replace(/\\n/g, '\n').trim();

const exigirRsaSuficiente = (llave: KeyObject, nombre: string): void => {
  if (llave.asymmetricKeyType !== 'rsa') {
    throw new Error(`${nombre} debe ser una llave RSA.`);
  }
  const bits = llave.asymmetricKeyDetails?.modulusLength ?? 0;
  if (bits < BITS_MINIMOS) {
    throw new Error(`${nombre} debe tener al menos ${String(BITS_MINIMOS)} bits.`);
  }
};

/**
 * Lee una llave publica en PEM.
 *
 * @throws Error si no es una llave RSA publica valida de al menos 2048 bits.
 */
export const cargarPublica = (pem: string, nombre = 'La llave publica'): LlavePublica => {
  let llave: KeyObject;
  try {
    llave = createPublicKey(normalizarPem(pem));
  } catch {
    throw new Error(`${nombre} no es un PEM valido.`);
  }
  exigirRsaSuficiente(llave, nombre);

  const jwk = llave.export({ format: 'jwk' });
  if (typeof jwk.n !== 'string' || typeof jwk.e !== 'string') {
    throw new Error(`${nombre} no se pudo leer.`);
  }
  const canonico = JSON.stringify({ e: jwk.e, kty: 'RSA', n: jwk.n });
  return {
    kid: createHash('sha256').update(canonico).digest('base64url'),
    pem: llave.export({ type: 'spki', format: 'pem' }).toString(),
  };
};

/** Separa un texto con varias llaves publicas en PEM (un conjunto para la rotacion). */
export const separarPublicas = (texto: string): string[] =>
  normalizarPem(texto).match(BLOQUE_PUBLICA) ?? [];
