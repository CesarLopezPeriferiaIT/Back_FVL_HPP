/**
 * Cuerpo canonico del evento de actuacion (UoW-HU-14, contrato v6; las causas 4T, v7): la fecha se
 * normaliza, solo viajan las seis claves del detalle (las causas, en el orden del catalogo), el orden de la lista no cambia la huella, cualquier cambio del
 * detalle la cambia y los eventos de las versiones 2 a 5 conservan exactamente la misma huella.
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
import type { EventoActuacionDto } from '../../../src/domain/hpp/types.js';
import {
  atencionDePrueba,
  conActivacion,
  conActuacion,
  conContacto,
  conMedicion,
  eventoActuacionDePrueba,
} from '../../helpers/hpp-in-memory.js';

describe('normalizar un evento de actuacion', () => {
  it('lleva la fecha a su forma canonica y copia solo las seis claves del detalle', () => {
    const evento = {
      ...eventoActuacionDePrueba(1, 52),
      sucedidoEn: '2026-12-03T20:52:00Z',
      actuacion: {
        dominio: 'HPP_AB_CDE',
        codigo: 'MISOPROSTOL',
        realizada: true,
        via: 'SUBLINGUAL',
        dosisOrdinal: 1,
        causas: null,
        sobrante: 1,
      },
    } as unknown as EventoActuacionDto;
    const normal = normalizarEvento(evento);
    expect(normal).toMatchObject({
      clase: 'ACTUACION',
      sucedidoEn: '2026-12-03T20:52:00.000+00:00',
      actuacion: {
        dominio: 'HPP_AB_CDE',
        codigo: 'MISOPROSTOL',
        realizada: true,
        via: 'SUBLINGUAL',
        dosisOrdinal: 1,
        causas: null,
      },
    });
    expect(Object.keys((normal as EventoActuacionDto).actuacion)).toEqual([
      'dominio',
      'codigo',
      'realizada',
      'via',
      'dosisOrdinal',
      'causas',
    ]);
  });

  it('es idempotente', () => {
    const una = normalizarEvento(eventoActuacionDePrueba(1, 52));
    expect(normalizarEvento(una)).toEqual(una);
  });

  it('serializa el detalle sin ninguna dosis ni dato de la paciente', () => {
    const texto = serializarCanonico(conActuacion(atencionDePrueba()));
    expect(texto).toContain('"clase":"ACTUACION"');
    expect(texto).toContain(
      '"actuacion":{"causas":null,"codigo":"VIA_AEREA_PERMEABLE","dominio":"HPP_AB_CDE","dosisOrdinal":null,"realizada":true,"via":null}',
    );
    expect(texto).not.toMatch(/dosis"|unidad/);
  });

  it('la anulacion de un registro lleva realizada falso y senala al registro', () => {
    const registro = eventoActuacionDePrueba(1, 52, { codigo: 'OXITOCINA', dosisOrdinal: 1 });
    const anulacion = eventoActuacionDePrueba(
      2,
      54,
      { codigo: 'OXITOCINA', dosisOrdinal: 1 },
      registro,
    );
    const normal = normalizarEvento(anulacion) as EventoActuacionDto;
    expect(normal.actuacion.realizada).toBe(false);
    expect(normal.corrigeEventoId).toBe(registro.id);
    expect(normal.motivoCorreccion).toBe('ERROR_DE_REGISTRO');
  });
});

describe('huella de la actuacion', () => {
  it('cambia con el codigo, la via, el numero, la hora y cada actuacion de mas', () => {
    const base = conActuacion(atencionDePrueba(), 1, 52, {
      codigo: 'MISOPROSTOL',
      via: 'SUBLINGUAL',
      dosisOrdinal: 1,
    });
    const otraVia = conActuacion(atencionDePrueba(), 1, 52, {
      codigo: 'MISOPROSTOL',
      via: 'INTRARRECTAL',
      dosisOrdinal: 1,
    });
    const otroNumero = conActuacion(atencionDePrueba(), 1, 52, {
      codigo: 'MISOPROSTOL',
      via: 'SUBLINGUAL',
      dosisOrdinal: 2,
    });
    const otraHora = conActuacion(atencionDePrueba(), 1, 53, {
      codigo: 'MISOPROSTOL',
      via: 'SUBLINGUAL',
      dosisOrdinal: 1,
    });
    const otroCodigo = conActuacion(atencionDePrueba(), 1, 52);
    const dos = conActuacion(base, 2, 55);
    const huellas = [base, otraVia, otroNumero, otraHora, otroCodigo, dos].map(huellaCanonica);
    expect(new Set(huellas).size).toBe(6);
  });

  it('no depende del orden de los eventos', () => {
    const base = conActuacion(
      conContacto(conActivacion(conMedicion(atencionDePrueba()), 1, 56), 1, 50),
      1,
      52,
    );
    const alReves = { ...base, eventos: [...base.eventos].reverse() };
    expect(huellaCanonica(alReves)).toBe(huellaCanonica(base));
  });

  it('una atencion sin actuaciones conserva su huella de las versiones 2 a 5', () => {
    const texto = serializarCanonico(conContacto(conActivacion(conMedicion(atencionDePrueba()))));
    expect(texto).not.toContain('actuacion');
    expect(texto).not.toContain('ACTUACION');
    expect(texto).toContain('"contacto":{"motivo"');
  });
});

describe('causas 4T y segunda linea en la huella (contrato v7)', () => {
  const seleccion = (causas: EventoActuacionDto['actuacion']['causas']) =>
    conActuacion(atencionDePrueba(), 1, 52, { codigo: 'DIAGNOSTICO_4T', causas });

  it('las causas van en el orden del catalogo y sin importar el orden en que llegaron', () => {
    const a = seleccion(['TROMBINA', 'TONO']);
    const b = seleccion(['TONO', 'TROMBINA']);
    expect(huellaCanonica(a)).toBe(huellaCanonica(b));
    expect(serializarCanonico(a)).toContain('"causas":["TONO","TROMBINA"]');
  });

  it('una seleccion vacia, el «Hecho» del paso D y otra seleccion tienen huellas distintas', () => {
    const huellas = [
      seleccion([]),
      seleccion(null),
      seleccion(['TONO']),
      seleccion(['TRAUMA']),
    ].map(huellaCanonica);
    expect(new Set(huellas).size).toBe(4);
    expect(serializarCanonico(seleccion([]))).toContain('"causas":[]');
  });

  it('el dominio de segunda linea cambia la huella y viaja tal cual', () => {
    const tann = conActuacion(atencionDePrueba(), 1, 52, {
      dominio: 'HPP_SEGUNDA_LINEA',
      codigo: 'TANN',
    });
    expect(serializarCanonico(tann)).toContain(
      '"actuacion":{"causas":null,"codigo":"TANN","dominio":"HPP_SEGUNDA_LINEA"',
    );
    expect(huellaCanonica(tann)).not.toBe(huellaCanonica(conActuacion(atencionDePrueba(), 1, 52)));
  });

  it('normalizar no cambia el orden de las causas de quien ya las trae en el del catalogo', () => {
    const evento = eventoActuacionDePrueba(1, 52, {
      codigo: 'DIAGNOSTICO_4T',
      causas: ['TRAUMA', 'TROMBINA'],
    });
    expect((normalizarEvento(evento) as EventoActuacionDto).actuacion.causas).toEqual([
      'TRAUMA',
      'TROMBINA',
    ]);
  });
});
