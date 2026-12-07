/**
 * Pruebas del contexto de peticion: identificador de correlacion seguro en la cabecera
 * `X-Request-Id`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { contextoDePeticion } from '../../../src/http/middlewares/request-context.js';
import {
  crearPeticionFalsa,
  crearRespuestaFalsa,
  ejecutarMiddleware,
} from '../../helpers/http-doubles.js';

const ejecutar = async (
  cabecera: string | undefined,
): Promise<{ idPeticion: unknown; cabeceraRespuesta: string | undefined }> => {
  const req = crearPeticionFalsa(cabecera === undefined ? {} : { cabeceras: { 'X-Request-Id': cabecera } });
  const res = crearRespuestaFalsa();
  await ejecutarMiddleware(contextoDePeticion(() => 'generado-0001'), req, res.respuesta);
  return { idPeticion: req.idPeticion, cabeceraRespuesta: res.cabeceras()['x-request-id'] };
};

describe('contextoDePeticion', () => {
  it('conserva el identificador seguro que envia el cliente y lo devuelve en la respuesta', async () => {
    expect(await ejecutar('app-envio_0001.a')).toEqual({
      idPeticion: 'app-envio_0001.a',
      cabeceraRespuesta: 'app-envio_0001.a',
    });
  });

  it('genera uno cuando falta', async () => {
    expect(await ejecutar(undefined)).toEqual({
      idPeticion: 'generado-0001',
      cabeceraRespuesta: 'generado-0001',
    });
  });

  it.each(['corto', 'con espacios 12345', 'a'.repeat(65), 'linea\r\nInyectada: 1', '<script>alert(1)</script>'])(
    'reemplaza el identificador inseguro %j',
    async (valor: string) => {
      expect((await ejecutar(valor)).idPeticion).toBe('generado-0001');
    },
  );

  it('sin generador propio usa un UUID', async () => {
    const req = crearPeticionFalsa();
    await ejecutarMiddleware(contextoDePeticion(), req, crearRespuestaFalsa().respuesta);
    expect(req.idPeticion).toMatch(/^[0-9a-f-]{36}$/);
  });
});
