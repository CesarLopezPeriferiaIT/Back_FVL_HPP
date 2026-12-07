/**
 * Pruebas del logger: nivel minimo, formato JSON de una linea y lista de campos permitidos.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  CAMPOS_SOLO_DESARROLLO,
  createLogger,
  depurarTexto,
  filtrarContexto,
  CAMPOS_PERMITIDOS,
} from '../../src/shared/logger.js';

type Escritura = (texto: string) => boolean;

const salidaOriginal: Escritura = process.stdout.write.bind(process.stdout);
const errorOriginal: Escritura = process.stderr.write.bind(process.stderr);

/** Captura lo que se escribe en la salida estandar y en la de errores. */
const capturar = (): { salida: string[]; errores: string[] } => {
  const capturado = { salida: [] as string[], errores: [] as string[] };
  process.stdout.write = (texto: string): boolean => {
    capturado.salida.push(texto);
    return true;
  };
  process.stderr.write = (texto: string): boolean => {
    capturado.errores.push(texto);
    return true;
  };
  return capturado;
};

afterEach(() => {
  process.stdout.write = salidaOriginal;
  process.stderr.write = errorOriginal;
});

const linea = (texto: string | undefined): Record<string, unknown> =>
  JSON.parse(texto ?? '{}') as Record<string, unknown>;

describe('logger', () => {
  it('escribe una linea JSON por evento con marca de tiempo, nivel y mensaje', () => {
    const capturado = capturar();
    createLogger('debug').info('http.peticion', { idPeticion: 'abc-12345', estado: 200 });

    expect(capturado.salida).toHaveLength(1);
    const registro = linea(capturado.salida[0]);
    expect(registro).toMatchObject({
      nivel: 'info',
      mensaje: 'http.peticion',
      idPeticion: 'abc-12345',
      estado: 200,
    });
    expect(typeof registro['timestamp']).toBe('string');
    expect(capturado.salida[0]?.endsWith('\n')).toBe(true);
  });

  it('warn y error van a la salida de errores; debug e info a la estandar', () => {
    const capturado = capturar();
    const logger = createLogger('debug');
    logger.debug('a');
    logger.info('b');
    logger.warn('c');
    logger.error('d');
    expect(capturado.salida.map((x) => linea(x)['mensaje'])).toEqual(['a', 'b']);
    expect(capturado.errores.map((x) => linea(x)['mensaje'])).toEqual(['c', 'd']);
  });

  it('descarta los eventos por debajo del nivel minimo', () => {
    const capturado = capturar();
    const logger = createLogger('warn');
    logger.debug('a');
    logger.info('b');
    logger.warn('c');
    expect(capturado.salida).toHaveLength(0);
    expect(capturado.errores).toHaveLength(1);
  });

  it('no registra campos que no estan en la lista y cuenta los descartados', () => {
    const capturado = capturar();
    createLogger('info').info('evento', {
      idPeticion: 'abc-12345',
      cuerpo: '{"paciente":"Ana"}',
      authorization: 'Bearer secreto',
      destinatario: 'ana@fvl.org.co',
      detalle: { anidado: true },
    });
    const registro = linea(capturado.salida[0]);

    expect(registro['idPeticion']).toBe('abc-12345');
    expect(registro['cuerpo']).toBeUndefined();
    expect(registro['authorization']).toBeUndefined();
    expect(registro['destinatario']).toBeUndefined();
    expect(registro['detalle']).toBeUndefined();
    expect(registro['camposDescartados']).toBe(4);
    expect(capturado.salida[0]).not.toContain('secreto');
    expect(capturado.salida[0]).not.toContain('Ana');
  });

  it('los campos de solo desarrollo se registran unicamente si se habilitan', () => {
    const capturado = capturar();
    const contexto = {
      destinatario: 'ana@fvl.org.co',
      asunto: 'Codigo',
      cuerpo: 'Su codigo es 123456',
    };
    createLogger('info').info('correo', contexto);
    createLogger('info', { camposAdicionales: CAMPOS_SOLO_DESARROLLO }).info('correo', contexto);

    expect(linea(capturado.salida[0])['cuerpo']).toBeUndefined();
    const dev = linea(capturado.salida[1]);
    expect(dev['cuerpo']).toBe('Su codigo es 123456');
    expect(dev['asunto']).toBe('Codigo');
    // Aun en desarrollo el correo del destinatario se enmascara.
    expect(dev['destinatario']).toBe('[correo]');
  });

  it('un campo del contexto no puede sobrescribir la marca de tiempo, el nivel ni el mensaje', () => {
    const capturado = capturar();
    createLogger('info').info('real', { timestamp: 'falso', nivel: 'falso', mensaje: 'falso' });
    const registro = linea(capturado.salida[0]);
    expect(registro['mensaje']).toBe('real');
    expect(registro['nivel']).toBe('info');
    expect(registro['timestamp']).not.toBe('falso');
  });
});

describe('depuracion de textos', () => {
  it('enmascara correos, tokens JWT y cabeceras Bearer', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.firmaDelToken';
    const limpio = depurarTexto(`fallo con ana.lopez@fvl.org.co y ${jwt} y Bearer abc.def`);
    expect(limpio).toBe('fallo con [correo] y [token] y Bearer [token]');
  });

  it('recorta los textos largos', () => {
    expect(depurarTexto('x'.repeat(600))).toBe(`${'x'.repeat(500)}...`);
    expect(depurarTexto('x'.repeat(30), 10)).toBe(`${'x'.repeat(10)}...`);
  });

  it('la traza admite mas longitud que un campo comun', () => {
    const salida = filtrarContexto(
      { traza: 'a'.repeat(1500), error: 'a'.repeat(1500) },
      new Set(CAMPOS_PERMITIDOS),
    );
    expect((salida['traza'] as string).length).toBe(1500);
    expect((salida['error'] as string).length).toBe(503);
  });
});
