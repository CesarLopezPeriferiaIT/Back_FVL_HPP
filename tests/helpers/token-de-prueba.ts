/**
 * Firma tokens de acceso de prueba con el mismo formato que emite `Back_FVL_Login`.
 *
 * Este servicio solo verifica tokens, por eso las pruebas necesitan fabricar los que login
 * emitiria: mismo algoritmo (HS256), emisor, audiencia y contenido (`sub`, `email`, `sid` y
 * `purpose: 'access'`). Nunca se importa desde `src/`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../../src/config/env.js';

/** Contenido de un token de acceso de prueba. */
export interface DatosDeTokenDePrueba {
  uuidUsuario: string;
  email: string;
  sessionId: string;
}

/** Firma un token de acceso valido para la configuracion indicada. */
export const firmarTokenDePrueba = (
  config: AppConfig,
  datos: DatosDeTokenDePrueba,
  opciones: { expiraEn?: string } = {},
): string =>
  jwt.sign(
    { sub: datos.uuidUsuario, email: datos.email, sid: datos.sessionId, purpose: 'access' },
    config.jwt.accessSecret,
    {
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      algorithm: 'HS256',
      expiresIn: (opciones.expiraEn ?? '15m') as NonNullable<jwt.SignOptions['expiresIn']>,
    },
  );
