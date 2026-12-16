/**
 * Pares de llaves RSA de prueba, generados al vuelo.
 *
 * Las llaves nunca se guardan como archivos de prueba: un PEM versionado, aunque sea de prueba,
 * activa los escaneres de secretos y acostumbra a versionar llaves.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { cargarPublica } from '../../src/domain/jwt-keys.js';

/** Par de llaves RSA de prueba, en PEM. */
export interface ParDePrueba {
  privadaPem: string;
  publicaPem: string;
}

const generados = new Map<number, ParDePrueba>();

/**
 * Entrega el par de prueba numero `indice` (se genera una sola vez por proceso de prueba).
 * Pares con indices distintos son llaves distintas.
 */
export const parDePrueba = (indice = 0, bits = 2048): ParDePrueba => {
  const clave = indice * 100_000 + bits;
  const existente = generados.get(clave);
  if (existente) return existente;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: bits });
  const par = {
    privadaPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicaPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
  generados.set(clave, par);
  return par;
};

/** `kid` (huella RFC 7638) de la llave publica que corresponde a una privada en PEM. */
export const kidDeLlavePrivada = (privadaPem: string): string =>
  cargarPublica(
    createPublicKey(createPrivateKey(privadaPem))
      .export({ type: 'spki', format: 'pem' })
      .toString(),
  ).kid;
