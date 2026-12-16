/**
 * Pruebas de verificacion de los tokens de acceso que emite login (RS256, con la transicion HS256).
 *
 * @author Jorge Vidal Orozco
 * @version 2.0.0
 */
import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../src/config/env.js';
import { createTokenService } from '../../src/domain/token-service.js';
import { configDePrueba } from '../helpers/config.js';
import { kidDeLlavePrivada, parDePrueba } from '../helpers/llaves.js';
import { firmarTokenDePrueba } from '../helpers/token-de-prueba.js';

const SECRETO_LEGADO = 'secreto-de-prueba-con-al-menos-32-caracteres';
const config = configDePrueba();
const tokens = createTokenService(config);
const datos = {
  uuidUsuario: 'uuid-usuario',
  email: 'usuario@ejemplo.co',
  sessionId: 'uuid-sesion',
};
const claimsEsperados = { sub: 'uuid-usuario', email: 'usuario@ejemplo.co', sid: 'uuid-sesion' };
const kidVigente = kidDeLlavePrivada(parDePrueba(0).privadaPem);

const conJwt = (jwtConfig: Partial<AppConfig['jwt']>): AppConfig => ({
  ...config,
  jwt: { ...config.jwt, ...jwtConfig },
});

const base64url = (valor: unknown): string =>
  Buffer.from(JSON.stringify(valor)).toString('base64url');

const claims = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  sub: datos.uuidUsuario,
  email: datos.email,
  sid: datos.sessionId,
  purpose: 'access',
  iss: config.jwt.issuer,
  aud: config.jwt.audience,
  exp: Math.floor(Date.now() / 1000) + 600,
  ...extra,
});

const firmarRs256 = (cuerpo: Record<string, unknown>, indicePar = 0, kid = kidVigente): string =>
  jwt.sign(cuerpo, parDePrueba(indicePar).privadaPem, { algorithm: 'RS256', keyid: kid });

describe('verificacion de tokens de acceso RS256', () => {
  it('devuelve los claims de la sesion de un token emitido por login', () => {
    expect(tokens.verificarTokenAcceso(firmarTokenDePrueba(config, datos))).toEqual(
      claimsEsperados,
    );
  });

  it('rechaza un token firmado con otra llave privada aunque copie el kid', () => {
    expect(() => tokens.verificarTokenAcceso(firmarRs256(claims(), 1))).toThrow();
  });

  it('rechaza un token RS256 con un kid desconocido o sin kid', () => {
    const sinKid = jwt.sign(claims(), parDePrueba(0).privadaPem, { algorithm: 'RS256' });

    expect(() =>
      tokens.verificarTokenAcceso(firmarRs256(claims(), 1, 'kid-desconocido')),
    ).toThrow();
    expect(() => tokens.verificarTokenAcceso(sinKid)).toThrow();
  });

  it('rechaza la confusion de algoritmo: HS256 firmado con la llave publica como secreto', () => {
    const cabecera = base64url({ alg: 'HS256', typ: 'JWT', kid: kidVigente });
    const cuerpo = base64url(claims());
    const firma = createHmac('sha256', parDePrueba(0).publicaPem)
      .update(`${cabecera}.${cuerpo}`)
      .digest('base64url');

    expect(() => tokens.verificarTokenAcceso(`${cabecera}.${cuerpo}.${firma}`)).toThrow();
  });

  it('rechaza un token sin firma (alg none)', () => {
    const cabecera = base64url({ alg: 'none', typ: 'JWT', kid: kidVigente });

    expect(() => tokens.verificarTokenAcceso(`${cabecera}.${base64url(claims())}.`)).toThrow();
  });

  it('rechaza un HS256 firmado con un secreto cuando el servicio no tiene secreto', () => {
    const legado = jwt.sign(claims(), SECRETO_LEGADO, { algorithm: 'HS256' });

    expect(() => tokens.verificarTokenAcceso(legado)).toThrow();
  });

  it('rechaza un token de otro emisor o de otra audiencia', () => {
    expect(() =>
      tokens.verificarTokenAcceso(firmarRs256(claims({ iss: 'otro-emisor' }))),
    ).toThrow();
    expect(() =>
      tokens.verificarTokenAcceso(firmarRs256(claims({ aud: 'otra-audiencia' }))),
    ).toThrow();
  });

  it('rechaza un token vencido', () => {
    const vencido = firmarTokenDePrueba(config, datos, { expiraEn: '-60s' });

    expect(() => tokens.verificarTokenAcceso(vencido)).toThrow();
  });

  it('rechaza un token que no es de acceso', () => {
    expect(() =>
      tokens.verificarTokenAcceso(firmarRs256(claims({ purpose: 'refresh' }))),
    ).toThrow();
  });

  it('rechaza un token sin los claims de la sesion', () => {
    expect(() =>
      tokens.verificarTokenAcceso(firmarRs256(claims({ email: undefined, sid: undefined }))),
    ).toThrow();
  });

  it.each(['', 'no-es-un-token', 'a.b.c', 'a.b'])('rechaza el texto %j', (texto) => {
    expect(() => tokens.verificarTokenAcceso(texto)).toThrow();
  });
});

describe('rotacion de llaves', () => {
  it('acepta los tokens de la llave vigente y de la anterior durante la rotacion', () => {
    const rotando = createTokenService(
      conJwt({ publicKeys: [parDePrueba(1).publicaPem, parDePrueba(0).publicaPem] }),
    );
    const delNuevo = firmarTokenDePrueba(config, datos, {
      llavePrivadaPem: parDePrueba(1).privadaPem,
    });
    const delViejo = firmarTokenDePrueba(config, datos);

    expect(rotando.verificarTokenAcceso(delNuevo)).toEqual(claimsEsperados);
    expect(rotando.verificarTokenAcceso(delViejo)).toEqual(claimsEsperados);
  });

  it('rechaza los tokens de una llave que ya no esta en la lista', () => {
    const soloNueva = createTokenService(conJwt({ publicKeys: [parDePrueba(1).publicaPem] }));

    expect(() => soloNueva.verificarTokenAcceso(firmarTokenDePrueba(config, datos))).toThrow();
  });
});

describe('transicion desde HS256 (obsoleto)', () => {
  const soloSecreto = (): AppConfig => conJwt({ publicKeys: [], accessSecret: SECRETO_LEGADO });
  const tokenLegado = (): string => jwt.sign(claims(), SECRETO_LEGADO, { algorithm: 'HS256' });

  it('con solo el secreto acepta un HS256 y rechaza un RS256', () => {
    const legado = createTokenService(soloSecreto());

    expect(legado.verificarTokenAcceso(tokenLegado())).toEqual(claimsEsperados);
    expect(() => legado.verificarTokenAcceso(firmarTokenDePrueba(config, datos))).toThrow();
  });

  it('con llave y secreto acepta los dos algoritmos', () => {
    const ambos = createTokenService(conJwt({ accessSecret: SECRETO_LEGADO }));

    expect(ambos.verificarTokenAcceso(tokenLegado())).toEqual(claimsEsperados);
    expect(ambos.verificarTokenAcceso(firmarTokenDePrueba(config, datos))).toEqual(claimsEsperados);
  });

  it('un HS256 firmado con otro secreto se rechaza', () => {
    const ajeno = jwt.sign(claims(), 'otro-secreto-distinto-de-prueba-32-caracteres', {
      algorithm: 'HS256',
    });

    expect(() =>
      createTokenService(conJwt({ accessSecret: SECRETO_LEGADO })).verificarTokenAcceso(ajeno),
    ).toThrow();
  });
});

describe('llaves invalidas', () => {
  it('rechaza una llave publica que no es PEM', () => {
    expect(() => createTokenService(conJwt({ publicKeys: ['no-es-un-pem'] }))).toThrow(
      'JWT_PUBLIC_KEY',
    );
  });

  it('rechaza una llave RSA de menos de 2048 bits', () => {
    expect(() =>
      createTokenService(conJwt({ publicKeys: [parDePrueba(7, 1024).publicaPem] })),
    ).toThrow('2048');
  });
});
