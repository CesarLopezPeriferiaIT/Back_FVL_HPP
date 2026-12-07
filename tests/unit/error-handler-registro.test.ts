/**
 * Pruebas del manejador de errores con dobles: errores del lector de cuerpos, respuestas sin
 * trazas ni rutas internas y registro sin traza en produccion.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { manejadorErrores } from '../../src/http/middlewares/error-handler.js';
import { AppError } from '../../src/shared/errors.js';
import { crearPeticionFalsa, crearRespuestaFalsa } from '../helpers/http-doubles.js';
import { loggerSilencioso } from '../helpers/limitador.js';

interface Llamada {
  mensaje: string;
  contexto: Record<string, unknown>;
}

const manejar = (
  error: unknown,
  ambiente?: string,
): { estado: number | undefined; cuerpo: unknown; errores: Llamada[]; siguiente: unknown[] } => {
  const logger = loggerSilencioso();
  const errores: Llamada[] = [];
  logger.error = (mensaje: string, contexto: Record<string, unknown>) => {
    errores.push({ mensaje, contexto });
  };
  const res = crearRespuestaFalsa();
  const siguiente: unknown[] = [];
  const req = crearPeticionFalsa({
    extra: {
      idPeticion: 'peticion-0001',
      baseUrl: '/backend/prd/v1/hpp',
      route: { path: '/atenciones/:atencionId' },
    },
  });
  manejadorErrores(logger, ambiente === undefined ? {} : { ambiente })(
    error,
    req,
    res.respuesta,
    (e) => {
      siguiente.push(e);
    },
  );
  return { estado: res.estado(), cuerpo: res.cuerpo(), errores, siguiente };
};

const errorDeCuerpo = (type: string, status: number): Error =>
  Object.assign(new Error('detalle interno del lector'), { type, status });

describe('manejador de errores: lector de cuerpos', () => {
  it.each([
    ['entity.too.large', 413, 413, 'CUERPO_DEMASIADO_GRANDE'],
    ['entity.parse.failed', 400, 400, 'JSON_INVALIDO'],
    ['encoding.unsupported', 415, 415, 'TIPO_DE_CONTENIDO_INVALIDO'],
    ['charset.unsupported', 415, 415, 'TIPO_DE_CONTENIDO_INVALIDO'],
    ['request.size.invalid', 400, 400, 'CUERPO_ILEGIBLE'],
    ['stream.encoding.set', 500, 400, 'CUERPO_ILEGIBLE'],
  ])('%s se responde con %i y el codigo %s', (tipo, estadoDeEntrada, estado, codigo) => {
    const resultado = manejar(errorDeCuerpo(tipo, estadoDeEntrada));
    expect(resultado.estado).toBe(estado);
    expect(resultado.cuerpo).toMatchObject({ error: { codigo }, code: estado, data: null });
    expect(JSON.stringify(resultado.cuerpo)).not.toContain('detalle interno');
    expect(resultado.errores).toHaveLength(0);
  });

  it('un error con `type` ajeno al lector de cuerpos sigue siendo un error interno', () => {
    const resultado = manejar(Object.assign(new Error('x'), { type: 'otra.cosa', status: 400 }));
    expect(resultado.estado).toBe(500);
  });
});

describe('manejador de errores: respuestas y registro', () => {
  it('un error inesperado responde 500 generico sin mensaje, traza ni ruta', () => {
    const fallo = new Error('Cannot read C:\\app\\src\\secreto.ts');
    const { estado, cuerpo } = manejar(fallo, 'prd');
    expect(estado).toBe(500);
    expect(cuerpo).toEqual({
      message: 'Ocurrio un error interno.',
      error: { codigo: 'ERROR_INTERNO', detalles: [] },
      code: 500,
      data: null,
    });
    expect(JSON.stringify(cuerpo)).not.toContain('secreto');
  });

  it('en produccion el registro lleva nombre, codigo, correlacion y plantilla, pero no la traza', () => {
    const fallo = Object.assign(new TypeError('mensaje con dato@fvl.org.co'), { code: 'EREQUEST' });
    const { errores } = manejar(fallo, 'prd');
    expect(errores).toHaveLength(1);
    expect(errores[0]?.contexto).toEqual({
      idPeticion: 'peticion-0001',
      metodo: 'PUT',
      ruta: '/backend/prd/v1/hpp/atenciones/:atencionId',
      errorNombre: 'TypeError',
      errorCodigo: 'EREQUEST',
    });
  });

  it('fuera de produccion el registro incluye la traza para depurar', () => {
    const { errores } = manejar(new Error('fallo'), 'dev');
    expect(typeof errores[0]?.contexto['traza']).toBe('string');
    const sinAmbiente = manejar(new Error('fallo'));
    expect(typeof sinAmbiente.errores[0]?.contexto['traza']).toBe('string');
  });

  it('un rechazo que no es un Error se registra solo por su tipo', () => {
    const { errores, estado } = manejar('texto suelto', 'prd');
    expect(estado).toBe(500);
    expect(errores[0]?.contexto['errorNombre']).toBe('string');
    expect(JSON.stringify(errores)).not.toContain('texto suelto');
  });

  it('los errores de aplicacion se presentan sin registrar un error interno', () => {
    const resultado = manejar(new AppError('HPP_ATENCION_AJENA', 'No permitido.', 403));
    expect(resultado.estado).toBe(403);
    expect(resultado.errores).toHaveLength(0);
  });

  it('un 503 de aplicacion lleva Retry-After cuando se configura, y los demas errores no', () => {
    const logger = loggerSilencioso();
    const llamar = (error: AppError): Record<string, string> => {
      const res = crearRespuestaFalsa();
      manejadorErrores(logger, { retryAfterSegundos: () => 42 })(
        error,
        crearPeticionFalsa(),
        res.respuesta,
        () => undefined,
      );
      return res.cabeceras();
    };
    expect(llamar(new AppError('BASE_NO_DISPONIBLE', 'x', 503))['retry-after']).toBe('42');
    expect(llamar(new AppError('HPP_ATENCION_AJENA', 'x', 403))['retry-after']).toBeUndefined();
    expect(
      llamar(new AppError('HPP_CONFLICTO_ESCRITURA', 'x', 409))['retry-after'],
    ).toBeUndefined();
  });

  it('sin la opcion no agrega Retry-After y si ya habia una cabecera la respeta', () => {
    const logger = loggerSilencioso();
    const sinOpcion = crearRespuestaFalsa();
    manejadorErrores(logger)(
      new AppError('X', 'x', 503),
      crearPeticionFalsa(),
      sinOpcion.respuesta,
      () => undefined,
    );
    expect(sinOpcion.cabeceras()['retry-after']).toBeUndefined();

    const conCabecera = crearRespuestaFalsa();
    conCabecera.respuesta.setHeader('Retry-After', '7');
    manejadorErrores(logger, { retryAfterSegundos: () => 42 })(
      new AppError('X', 'x', 503),
      crearPeticionFalsa(),
      conCabecera.respuesta,
      () => undefined,
    );
    expect(conCabecera.cabeceras()['retry-after']).toBe('7');
  });

  it('si la respuesta ya se envio delega en Express', () => {
    const logger = loggerSilencioso();
    const res = crearRespuestaFalsa();
    res.respuesta.json({});
    const siguiente: unknown[] = [];
    const fallo = new Error('tarde');
    manejadorErrores(logger)(fallo, crearPeticionFalsa(), res.respuesta, (e) => {
      siguiente.push(e);
    });
    expect(siguiente).toEqual([fallo]);
  });
});
