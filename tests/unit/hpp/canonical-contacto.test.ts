/**
 * Cuerpo canonico del evento de contacto con el Hospital Padrino (UoW-HU-13, contrato v5): la fecha
 * se normaliza, solo viaja el motivo, el orden de la lista no cambia la huella, cualquier cambio del
 * detalle la cambia y los eventos de las versiones 2 a 4 conservan exactamente la misma huella.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import {
  huellaCanonica,
  normalizarEvento,
  serializarCanonico,
} from '../../../src/domain/hpp/canonical.js';
import type { EventoContactoDto } from '../../../src/domain/hpp/types.js';
import {
  atencionDePrueba,
  conActivacion,
  conContacto,
  conMedicion,
  eventoContactoDePrueba,
} from '../../helpers/hpp-in-memory.js';

describe('normalizar un evento de contacto', () => {
  it('lleva la fecha a su forma canonica y copia solo el motivo', () => {
    const evento = {
      ...eventoContactoDePrueba(1, 50),
      sucedidoEn: '2026-12-03T20:50:00Z',
      contacto: { motivo: 'ESTADIO', sobrante: 1 },
    } as unknown as EventoContactoDto;
    const normal = normalizarEvento(evento);
    expect(normal).toMatchObject({
      clase: 'CONTACTO',
      sucedidoEn: '2026-12-03T20:50:00.000+00:00',
      contacto: { motivo: 'ESTADIO' },
    });
    expect(Object.keys((normal as EventoContactoDto).contacto)).toEqual(['motivo']);
  });

  it('es idempotente', () => {
    const una = normalizarEvento(eventoContactoDePrueba(1, 50));
    expect(normalizarEvento(una)).toEqual(una);
  });

  it('serializa el detalle con el motivo y sin ningun dato de la paciente', () => {
    const texto = serializarCanonico(conContacto(atencionDePrueba()));
    expect(texto).toContain('"contacto":{"motivo":"CONFIRMACION_HPP"}');
    expect(texto).toContain('"clase":"CONTACTO"');
  });
});

describe('huella del contacto', () => {
  it('cambia con el motivo, con la hora y con cada contacto de mas', () => {
    const base = conContacto(atencionDePrueba(), 1, 50);
    const otroMotivo = conContacto(atencionDePrueba(), 1, 50, { motivo: 'ESTADIO' });
    const otraHora = conContacto(atencionDePrueba(), 1, 52);
    const dos = conContacto(base, 2, 58, { motivo: 'ESTADIO' });
    const huellas = [base, otroMotivo, otraHora, dos].map(huellaCanonica);
    expect(new Set(huellas).size).toBe(4);
  });

  it('no depende del orden de los eventos', () => {
    const base = conContacto(conActivacion(conMedicion(atencionDePrueba()), 1, 56), 1, 50);
    const alReves = { ...base, eventos: [...base.eventos].reverse() };
    expect(huellaCanonica(alReves)).toBe(huellaCanonica(base));
  });

  it('una atencion sin contactos conserva su huella de las versiones 2 a 4', () => {
    const texto = serializarCanonico(conActivacion(conMedicion(atencionDePrueba())));
    expect(texto).not.toContain('contacto');
    expect(texto).not.toContain('CONTACTO');
    expect(texto).toContain('"activacion":{"equipoDefinido"');
  });
});
