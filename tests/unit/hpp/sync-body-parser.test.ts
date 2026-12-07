/**
 * Pruebas del lector propio del cuerpo de sincronizacion: limite de tamano, tipo de contenido y
 * JSON invalido.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import {
  esSincronizacionHpp,
  leerCuerpoDeSincronizacion,
} from '../../../src/http/middlewares/sync-body-parser.js';
import {
  crearPeticionFalsa,
  crearRespuestaFalsa,
  ejecutarMiddleware,
  type OpcionesPeticion,
} from '../../helpers/http-doubles.js';

const JSON_TIPO = { 'Content-Type': 'application/json' };

const leer = async (
  maximo: number,
  opciones: OpcionesPeticion,
): Promise<{ body: unknown; error: unknown; conexion: string | undefined }> => {
  const req = crearPeticionFalsa(opciones);
  const res = crearRespuestaFalsa();
  const { error } = await ejecutarMiddleware(leerCuerpoDeSincronizacion(maximo), req, res.respuesta);
  return { body: (req as { body?: unknown }).body, error, conexion: res.cabeceras()['connection'] };
};

describe('esSincronizacionHpp', () => {
  const id = 'a0000001-0000-4000-8000-000000000001';

  it('reconoce el PUT de sincronizacion en cualquier ambiente y version', () => {
    expect(esSincronizacionHpp({ method: 'PUT', path: `/backend/dev/v1/hpp/atenciones/${id}` })).toBe(true);
    expect(esSincronizacionHpp({ method: 'PUT', path: `/backend/prod/v12/hpp/atenciones/${id}/` })).toBe(true);
  });

  it.each([
    ['GET', '/backend/dev/v1/hpp/atenciones/x'],
    ['POST', '/backend/dev/v1/hpp/atenciones/x'],
    ['PUT', '/backend/dev/v1/auth/login'],
    ['PUT', '/backend/dev/v1/hpp/atenciones'],
    ['PUT', '/backend/dev/v1/hpp/atenciones/x/otra'],
    ['PUT', '/hpp/atenciones/x'],
  ])('no reconoce %s %s', (method: string, path: string) => {
    expect(esSincronizacionHpp({ method, path })).toBe(false);
  });
});

describe('leerCuerpoDeSincronizacion', () => {
  it('lee un JSON valido en varios trozos y lo deja en req.body', async () => {
    const texto = JSON.stringify({ versionBase: null, atencion: { n: 1 } });
    const { body, error } = await leer(1024, {
      cabeceras: JSON_TIPO,
      cuerpo: [texto.slice(0, 7), texto.slice(7)],
    });
    expect(error).toBeUndefined();
    expect(body).toEqual({ versionBase: null, atencion: { n: 1 } });
  });

  it('une los trozos antes de decodificar: un caracter de varios bytes partido entre trozos se conserva', async () => {
    const bytes = Buffer.from('{"motivo":"niño"}', 'utf8');
    const corte = bytes.indexOf(0xc3) + 1;
    const { body } = await leer(1024, {
      cabeceras: JSON_TIPO,
      cuerpo: [bytes.subarray(0, corte), bytes.subarray(corte)],
    });
    expect(body).toEqual({ motivo: 'niño' });
  });

  it('acepta el tipo con charset utf-8 y rechaza otros', async () => {
    expect((await leer(1024, { cabeceras: { 'Content-Type': 'application/json; charset=utf-8' }, cuerpo: ['{}'] })).error).toBeUndefined();
    for (const tipo of ['text/plain', 'application/json; charset=latin1', 'application/xml']) {
      const { error } = await leer(1024, { cabeceras: { 'Content-Type': tipo }, cuerpo: ['{}'] });
      expect(error).toMatchObject({ codigo: 'TIPO_DE_CONTENIDO_INVALIDO', status: 415 });
    }
    expect((await leer(1024, { cuerpo: ['{}'] })).error).toMatchObject({ status: 415 });
  });

  it('acepta un cuerpo de exactamente el maximo y rechaza uno de un byte mas', async () => {
    const relleno = (n: number): string => JSON.stringify({ x: 'a'.repeat(n - 8) });
    const justo = relleno(200);
    expect(Buffer.byteLength(justo)).toBe(200);
    expect((await leer(200, { cabeceras: JSON_TIPO, cuerpo: [justo] })).error).toBeUndefined();

    const excedido = relleno(201);
    const { error, body, conexion } = await leer(200, { cabeceras: JSON_TIPO, cuerpo: [excedido] });
    expect(error).toMatchObject({ codigo: 'CUERPO_DEMASIADO_GRANDE', status: 413 });
    expect(body).toBeUndefined();
    expect(conexion).toBe('close');
  });

  it('rechaza sin acumular el cuerpo cuando Content-Length ya supera el limite', async () => {
    const { error, body, conexion } = await leer(1000, {
      cabeceras: { ...JSON_TIPO, 'Content-Length': '5000' },
      cuerpo: ['{}'],
    });
    expect(error).toMatchObject({ codigo: 'CUERPO_DEMASIADO_GRANDE', status: 413 });
    expect(body).toBeUndefined();
    expect(conexion).toBe('close');
  });

  it('corta la lectura al superar el limite aunque no declare el tamano', async () => {
    const trozos = Array.from({ length: 50 }, () => Buffer.alloc(100, 97));
    const { error, body } = await leer(1000, { cabeceras: JSON_TIPO, cuerpo: trozos });
    expect(error).toMatchObject({ status: 413 });
    expect(body).toBeUndefined();
  });

  it.each([[''], ['{'], ['no es json'], ['{"a":1}}']])('un JSON invalido (%j) responde 400', async (texto: string) => {
    const { error } = await leer(1024, { cabeceras: JSON_TIPO, cuerpo: texto === '' ? [] : [texto] });
    expect(error).toMatchObject({ codigo: 'JSON_INVALIDO', status: 400 });
  });

  it('una conexion que se cierra antes de terminar responde 400 y no deja el cuerpo a medias', async () => {
    const req = crearPeticionFalsa({ cabeceras: JSON_TIPO, cuerpo: [] });
    req.removeAllListeners();
    const res = crearRespuestaFalsa();
    const ejecucion = ejecutarMiddleware(leerCuerpoDeSincronizacion(1024), req, res.respuesta);
    // Se cierra el flujo sin que haya terminado el envio.
    req.emit('close');
    const { error } = await ejecucion;
    expect(error).toMatchObject({ codigo: 'CUERPO_INCOMPLETO', status: 400 });
  });

  it('un error de lectura responde 400', async () => {
    const req = crearPeticionFalsa({ cabeceras: JSON_TIPO, cuerpo: [] });
    req.removeAllListeners();
    const res = crearRespuestaFalsa();
    const ejecucion = ejecutarMiddleware(leerCuerpoDeSincronizacion(1024), req, res.respuesta);
    req.emit('error', new Error('socket'));
    expect((await ejecucion).error).toMatchObject({ codigo: 'CUERPO_ILEGIBLE', status: 400 });
  });
});
