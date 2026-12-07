/**
 * Verifica el contrato compartido `hpp-sync-contract.json` contra la cadena real de la ruta (sobre
 * dobles, sin servidor): cada caso produce la respuesta que el archivo promete, el archivo cubre
 * todos los codigos de la especificacion y los JSON canonicos son los que calcula el servidor.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { huellaCanonica, serializarCanonico } from '../../../src/domain/hpp/canonical.js';
import type { AtencionDto } from '../../../src/domain/hpp/types.js';
import { cargarContrato, coincide } from '../../helpers/hpp-contract.js';
import { crearEntornoDeContrato } from '../../helpers/hpp-contract-doubles.js';

const contrato = cargarContrato();

describe('contrato de sincronizacion (sin servidor)', () => {
  it('cubre todos los codigos de la especificacion', () => {
    const estados = new Set(contrato.casos.map((caso) => caso.respuesta.estado));
    for (const estado of [200, 201, 400, 401, 403, 409, 413, 415, 422, 429, 503]) {
      expect(estados.has(estado)).toBe(true);
    }
  });

  it('los identificadores de los casos son unicos', () => {
    const ids = contrato.casos.map((caso) => caso.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const caso of contrato.casos.filter((c) => c.soloConServidor !== true)) {
    it(`${caso.id}: ${caso.descripcion}`, async () => {
      const entorno = crearEntornoDeContrato();
      for (const previo of caso.antes) {
        const respuesta = await entorno.enviar(previo, { auth: 'completa' });
        expect(respuesta.estado).toBeLessThan(300);
      }
      if (caso.falla) {
        entorno.provocarFalla(caso.falla);
      }
      const observada = await entorno.enviar(caso.peticion, {
        auth: caso.auth,
        ...(caso.usuario ? { usuario: caso.usuario } : {}),
      });

      expect(observada.estado).toBe(caso.respuesta.estado);
      expect(coincide(caso.respuesta.cuerpo, observada.cuerpo)).toBe(true);
      for (const [nombre, valor] of Object.entries(caso.respuesta.cabeceras ?? {})) {
        expect(coincide(valor, observada.cabeceras[nombre])).toBe(true);
        expect(observada.cabeceras[nombre]).toBeDefined();
      }
    });
  }

  it('todo 503 pide esperar con un Retry-After entero', async () => {
    const caso = contrato.casos.find((c) => c.respuesta.estado === 503);
    expect(caso).toBeDefined();
    const entorno = crearEntornoDeContrato();
    entorno.provocarFalla('base_no_disponible');
    const observada = await entorno.enviar(caso!.peticion, { auth: 'completa' });
    expect(Number.isInteger(Number(observada.cabeceras['retry-after']))).toBe(true);
  });

  describe('JSON canonicos', () => {
    for (const ejemplo of contrato.canonicos) {
      it(`${ejemplo.caso}: el JSON canonico y la huella son los que calcula el servidor`, () => {
        const caso = contrato.casos.find((c) => c.id === ejemplo.caso);
        const atencion = (caso?.peticion.cuerpo as { atencion: AtencionDto }).atencion;
        expect(serializarCanonico(atencion)).toBe(ejemplo.canonico);
        expect(huellaCanonica(atencion)).toBe(ejemplo.huella);
        expect(ejemplo.huella).toMatch(/^[0-9a-f]{64}$/);
      });
    }

    it('el JSON canonico no tiene espacios fuera de los textos ni claves desordenadas', () => {
      for (const ejemplo of contrato.canonicos) {
        expect(JSON.parse(ejemplo.canonico)).toBeDefined();
        expect(ejemplo.canonico).not.toMatch(/[\n\r\t]/);
        expect(ejemplo.canonico.startsWith('{"atencion":{"abiertoEn"')).toBe(true);
      }
    });
  });
});
