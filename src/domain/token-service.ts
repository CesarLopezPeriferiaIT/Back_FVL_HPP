/**
 * Verificacion de los tokens de acceso que emite `Back_FVL_Login`.
 *
 * Este servicio no emite tokens: solo comprueba la firma, el emisor, la audiencia, la vigencia y
 * el proposito de un token de acceso. Los tokens van firmados en RS256 con la llave privada de
 * login y aqui solo existe la llave publica (`JWT_PUBLIC_KEY`), de modo que este servicio no puede
 * fabricar un token valido. La verificacion HS256 con el secreto compartido (`JWT_ACCESS_SECRET`)
 * queda solo como transicion obsoleta fuera de prd. Si login cambia el algoritmo, el emisor, la
 * audiencia o el contenido del token, este archivo debe cambiar a la vez.
 *
 * @author Jorge Vidal Orozco
 * @version 2.0.0
 */
import jwt from 'jsonwebtoken';
import type { JwtPayload, VerifyOptions } from 'jsonwebtoken';
import type { AppConfig } from '../config/env.js';
import { AppError } from '../shared/errors.js';
import { cargarPublica } from './jwt-keys.js';
import type { LlavePublica } from './jwt-keys.js';

/** Proposito funcional de un token, verificado en cada lectura para evitar usos cruzados. */
export type PropositoToken = 'access';

/** Contenido de un token de acceso. */
export interface ClaimsAcceso {
  sub: string;
  email: string;
  sid: string;
}

/** Contrato de verificacion de tokens de acceso. */
export interface TokenService {
  verificarTokenAcceso(token: string): ClaimsAcceso;
}

const ALGORITMO_ASIMETRICO = 'RS256';
/** @deprecated Solo para la transicion desde el secreto compartido. */
const ALGORITMO_LEGADO = 'HS256';

const mensajeTokenInvalido = 'El token proporcionado no es valido o ya expiro.';

const tokenInvalido = (estado: number): AppError =>
  new AppError('TOKEN_INVALIDO', mensajeTokenInvalido, estado);

/**
 * Verifica la firma y la vigencia de un token, y comprueba que su proposito sea el esperado.
 */
const verificarToken = (
  token: string,
  llave: string,
  opciones: VerifyOptions,
  proposito: PropositoToken,
  estado: number,
): JwtPayload => {
  let payload: string | JwtPayload;

  try {
    payload = jwt.verify(token, llave, opciones);
  } catch {
    throw tokenInvalido(estado);
  }

  if (typeof payload === 'string' || payload['purpose'] !== proposito) {
    throw tokenInvalido(estado);
  }

  return payload;
};

const exigirTexto = (valor: unknown): string => {
  if (typeof valor !== 'string' || valor.length === 0) {
    throw tokenInvalido(401);
  }
  return valor;
};

/**
 * Crea el servicio de verificacion con las llaves publicas, el emisor y la audiencia de la
 * configuracion.
 *
 * @throws Error si alguna llave publica de la configuracion no es valida.
 */
export const createTokenService = (config: AppConfig): TokenService => {
  // Llaves con las que se acepta un token RS256, por `kid`: la vigente y las anteriores.
  const publicas = new Map<string, LlavePublica>();
  for (const pem of config.jwt.publicKeys) {
    const publica = cargarPublica(pem, 'JWT_PUBLIC_KEY');
    publicas.set(publica.kid, publica);
  }

  const secretoLegado = config.jwt.accessSecret;
  const base = { issuer: config.jwt.issuer, audience: config.jwt.audience };

  return {
    verificarTokenAcceso: (token: string): ClaimsAcceso => {
      // El algoritmo lo decide la configuracion, no el token: la cabecera solo elige entre las
      // llaves que el servicio ya tiene. Un algoritmo distinto (incluido `none`) se rechaza.
      const cabecera = jwt.decode(token, { complete: true })?.header;
      let payload: JwtPayload;

      if (cabecera?.alg === ALGORITMO_ASIMETRICO) {
        const llave = cabecera.kid === undefined ? undefined : publicas.get(cabecera.kid);
        if (!llave) throw tokenInvalido(401);
        payload = verificarToken(
          token,
          llave.pem,
          { ...base, algorithms: [ALGORITMO_ASIMETRICO] },
          'access',
          401,
        );
      } else if (cabecera?.alg === ALGORITMO_LEGADO && secretoLegado !== undefined) {
        payload = verificarToken(
          token,
          secretoLegado,
          { ...base, algorithms: [ALGORITMO_LEGADO] },
          'access',
          401,
        );
      } else {
        throw tokenInvalido(401);
      }

      return {
        sub: exigirTexto(payload['sub']),
        email: exigirTexto(payload['email']),
        sid: exigirTexto(payload['sid']),
      };
    },
  };
};
