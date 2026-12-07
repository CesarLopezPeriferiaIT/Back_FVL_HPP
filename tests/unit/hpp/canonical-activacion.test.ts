/**
 * Cuerpo canonico del evento de activacion (UoW-HU-11, contrato v4): la fecha se normaliza, solo
 * viajan las claves del contrato, el orden de la lista no cambia la huella, cualquier cambio del
 * detalle la cambia y los eventos de las versiones 2 y 3 conservan exactamente la misma huella.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  huellaCanonica,
  normalizarEvento,
  serializarCanonico,
} from '../../../src/domain/hpp/canonical.js';
import type { AtencionDto, EventoActivacionDto } from '../../../src/domain/hpp/types.js';
import { atencion as atencionArbitraria } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conActivacion,
  conMedicion,
  eventoActivacionDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

describe('normalizar un evento de activacion', () => {
  it('lleva la fecha a su forma canonica y copia solo las claves del contrato', () => {
    const evento = {
      ...eventoActivacionDePrueba(1, 55),
      sucedidoEn: '2026-12-03T20:55:00Z',
      activacion: { equipoDefinido: true, lider: 'Dra. Perez', sobrante: 1 },
    } as unknown as EventoActivacionDto;
    const normal = normalizarEvento(evento);
    expect(normal).toMatchObject({
      clase: 'HPP_ACTIVACION',
      sucedidoEn: '2026-12-03T20:55:00.000+00:00',
      activacion: { equipoDefinido: true, lider: 'Dra. Perez' },
    });
    expect(Object.keys((normal as EventoActivacionDto).activacion)).toEqual([
      'equipoDefinido',
      'lider',
    ]);
  });

  it('es idempotente', () => {
    const una = normalizarEvento(eventoActivacionDePrueba(1, 55));
    expect(normalizarEvento(una)).toEqual(una);
  });

  it('serializa el detalle con las claves en orden alfabetico', () => {
    const texto = serializarCanonico(conActivacion(atencionDePrueba()));
    expect(texto).toContain('"activacion":{"equipoDefinido":false,"lider":"Dra. Perez (ginecologia)"}');
  });
});

describe('huella de la activacion', () => {
  it('cambia con el lider, con «Hecho» y con la correccion', () => {
    const base = conActivacion(atencionDePrueba(), 1, 55);
    const otroLider = conActivacion(atencionDePrueba(), 1, 55, { lider: 'Dr. Gomez' });
    const hecho = conActivacion(atencionDePrueba(), 1, 55, { equipoDefinido: true });
    const sinLider = conActivacion(atencionDePrueba(), 1, 55, { lider: null });
    const huellas = [base, otroLider, hecho, sinLider].map(huellaCanonica);
    expect(new Set(huellas).size).toBe(4);
  });

  it('no depende del orden de los eventos', () => {
    const base = conActivacion(conMedicion(atencionDePrueba()), 1, 56);
    const alReves = { ...base, eventos: [...base.eventos].reverse() };
    expect(huellaCanonica(alReves)).toBe(huellaCanonica(base));
  });

  it('una atencion sin activacion conserva su huella de las versiones 2 y 3', () => {
    // La forma del inicio y de la medicion no cambia: el JSON canonico no gana claves nuevas.
    const texto = serializarCanonico(conMedicion(atencionDePrueba()));
    expect(texto).not.toContain('activacion');
    expect(texto).toContain('"inicio":{"complejidad"');
    expect(texto).toContain('"medicion":{"colapsoCoagulopatia"');
  });

  it('propiedad: normalizar dos veces da la misma huella que una', () => {
    fc.assert(
      fc.property(atencionArbitraria(), (entrada) => {
        const una = serializarCanonico(entrada);
        const recibida = (JSON.parse(una) as { atencion: AtencionDto }).atencion;
        expect(serializarCanonico(recibida)).toBe(una);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
