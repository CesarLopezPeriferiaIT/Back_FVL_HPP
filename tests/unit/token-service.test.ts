/**
 * Pruebas de verificacion de los tokens de acceso que emite login.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { createTokenService } from '../../src/domain/token-service.js';
import { configDePrueba } from '../helpers/config.js';
import { firmarTokenDePrueba } from '../helpers/token-de-prueba.js';

const config = configDePrueba();
const tokens = createTokenService(config);
const datos = { uuidUsuario: 'uuid-usuario', email: 'usuario@ejemplo.co', sessionId: 'uuid-sesion' };

describe('verificacion de tokens de acceso', () => {
  it('devuelve los claims de la sesion de un token emitido por login', () => {
    const token = firmarTokenDePrueba(config, datos);

    expect(tokens.verificarTokenAcceso(token)).toEqual({
      sub: 'uuid-usuario',
      email: 'usuario@ejemplo.co',
      sid: 'uuid-sesion',
    });
  });

  it('rechaza un token firmado con otro secreto', () => {
    const token = firmarTokenDePrueba(
      { ...config, jwt: { ...config.jwt, accessSecret: 'otro-secreto-distinto-de-prueba-32-caracteres' } },
      datos,
    );

    expect(() => tokens.verificarTokenAcceso(token)).toThrow();
  });

  it('rechaza un token de otro emisor o de otra audiencia', () => {
    const otroEmisor = firmarTokenDePrueba(
      { ...config, jwt: { ...config.jwt, issuer: 'otro-emisor' } },
      datos,
    );
    const otraAudiencia = firmarTokenDePrueba(
      { ...config, jwt: { ...config.jwt, audience: 'otra-audiencia' } },
      datos,
    );

    expect(() => tokens.verificarTokenAcceso(otroEmisor)).toThrow();
    expect(() => tokens.verificarTokenAcceso(otraAudiencia)).toThrow();
  });

  it('rechaza un token vencido', () => {
    const vencido = jwt.sign(
      { sub: datos.uuidUsuario, email: datos.email, sid: datos.sessionId, purpose: 'access' },
      config.jwt.accessSecret,
      { issuer: config.jwt.issuer, audience: config.jwt.audience, algorithm: 'HS256', expiresIn: -60 },
    );

    expect(() => tokens.verificarTokenAcceso(vencido)).toThrow();
  });

  it('rechaza un token que no es de acceso', () => {
    const otroProposito = jwt.sign(
      { sub: datos.uuidUsuario, email: datos.email, sid: datos.sessionId, purpose: 'refresh' },
      config.jwt.accessSecret,
      { issuer: config.jwt.issuer, audience: config.jwt.audience, algorithm: 'HS256', expiresIn: '5m' },
    );

    expect(() => tokens.verificarTokenAcceso(otroProposito)).toThrow();
  });

  it('rechaza un token sin los claims de la sesion', () => {
    const incompleto = jwt.sign({ sub: 'uuid-usuario', purpose: 'access' }, config.jwt.accessSecret, {
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      algorithm: 'HS256',
      expiresIn: '5m',
    });

    expect(() => tokens.verificarTokenAcceso(incompleto)).toThrow();
  });

  it('rechaza un token sin firma (alg none)', () => {
    const cabecera = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const cuerpo = Buffer.from(
      JSON.stringify({ sub: 'x', email: 'a@b.co', sid: 's', purpose: 'access', iss: config.jwt.issuer, aud: config.jwt.audience }),
    ).toString('base64url');

    expect(() => tokens.verificarTokenAcceso(`${cabecera}.${cuerpo}.`)).toThrow();
  });
});
