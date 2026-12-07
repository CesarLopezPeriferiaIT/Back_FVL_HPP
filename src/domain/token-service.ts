/**
 * Verificacion de los tokens de acceso que emite `Back_FVL_Login`.
 *
 * Este servicio no emite tokens: solo comprueba la firma, el emisor, la audiencia, la vigencia y
 * el proposito de un token de acceso, con el mismo secreto que usa login (`JWT_ACCESS_SECRET`,
 * que en qas y prd sale del gestor de secretos). Si login cambia el algoritmo, el emisor, la
 * audiencia o el contenido del token, este archivo debe cambiar a la vez.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import jwt from 'jsonwebtoken';
import type { JwtPayload, VerifyOptions } from 'jsonwebtoken';
import type { AppConfig } from '../config/env.js';
import { AppError } from '../shared/errors.js';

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

const ALGORITMO = 'HS256';

const mensajeTokenInvalido = 'El token proporcionado no es valido o ya expiro.';

/**
 * Verifica la firma y la vigencia de un token, y comprueba que su proposito sea el esperado.
 */
const verificarToken = (
  token: string,
  secret: string,
  opciones: VerifyOptions,
  proposito: PropositoToken,
  estado: number,
): JwtPayload => {
  let payload: string | JwtPayload;

  try {
    payload = jwt.verify(token, secret, opciones);
  } catch {
    throw new AppError('TOKEN_INVALIDO', mensajeTokenInvalido, estado);
  }

  if (typeof payload === 'string' || payload['purpose'] !== proposito) {
    throw new AppError('TOKEN_INVALIDO', mensajeTokenInvalido, estado);
  }

  return payload;
};

const exigirTexto = (valor: unknown): string => {
  if (typeof valor !== 'string' || valor.length === 0) {
    throw new AppError('TOKEN_INVALIDO', mensajeTokenInvalido, 401);
  }
  return valor;
};

/**
 * Crea el servicio de verificacion con el secreto, el emisor y la audiencia de la configuracion.
 */
export const createTokenService = (config: AppConfig): TokenService => {
  const opcionesLectura: VerifyOptions = {
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
    algorithms: [ALGORITMO],
  };

  return {
    verificarTokenAcceso: (token: string): ClaimsAcceso => {
      const payload = verificarToken(
        token,
        config.jwt.accessSecret,
        opcionesLectura,
        'access',
        401,
      );
      return {
        sub: exigirTexto(payload['sub']),
        email: exigirTexto(payload['email']),
        sid: exigirTexto(payload['sid']),
      };
    },
  };
};
