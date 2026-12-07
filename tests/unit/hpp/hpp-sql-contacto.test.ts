/**
 * Repositorio SQL del contacto con el Hospital Padrino (UoW-HU-13) con una solicitud falsa: la
 * lectura une la fila de `mat_contacto` y toma el motivo, la fila se mapea al contrato y la
 * escritura va parametrizada y en orden (cabecera y detalle, con `realizado` siempre verdadero).
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import type { EventoDto } from '../../../src/domain/hpp/types.js';
import { createHppAttentionRepository } from '../../../src/infrastructure/database/hpp-attention.repository.js';
import {
  atencionDePrueba,
  eventoContactoDePrueba,
  USUARIO_A,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { crearSolicitudesFalsas } from '../../helpers/hpp-sql-doubles.js';

const SIN_OTROS_DETALLES = {
  complejidad: null,
  nacimiento_fecha: null,
  peso_kg: null,
  sangrado_ml: null,
  metodo: null,
  tiempo_sangrado: null,
  tono_anormal: null,
  tas: null,
  tad: null,
  fc: null,
  temperatura: null,
  sensorio: null,
  perfusion: null,
  llenado_capilar: null,
  hemoglobina_estado: null,
  hemoglobina_g_dl: null,
  colapso_coagulopatia: null,
  version_reglas: null,
  equipo_definido: null,
  lider: null,
};

const filaDeContacto = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: uuidDePrueba(1, '6').toUpperCase(),
  clase: 'CONTACTO',
  sucedido_en: '2026-12-03T15:50:00.000-05:00',
  parametro_version_id: null,
  contenido_version_id: null,
  corrige_evento_id: null,
  motivo_correccion: null,
  ...SIN_OTROS_DETALLES,
  contacto_motivo: 'CONFIRMACION_HPP',
  ...extra,
});

const leer = async (fila: Record<string, unknown>): Promise<EventoDto[]> => {
  const { solicitud } = crearSolicitudesFalsas(() => [fila]);
  return createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
};

describe('lectura de contactos', () => {
  it('une mat_contacto, toma su motivo y pide tambien la clase CONTACTO', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas(() => []);
    await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    const sql = consultas[0]?.sql ?? '';
    expect(sql).toContain('LEFT JOIN dbo.mat_contacto AS c ON c.evento_id = e.id');
    expect(sql).toContain('c.motivo AS contacto_motivo');
    expect(sql).toContain("'CONTACTO'");
  });

  it('mapea la fila de contacto al contrato', async () => {
    const [evento] = await leer(filaDeContacto());
    expect(evento).toEqual({
      id: uuidDePrueba(1, '6'),
      clase: 'CONTACTO',
      sucedidoEn: '2026-12-03T15:50:00.000-05:00',
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
      contacto: { motivo: 'CONFIRMACION_HPP' },
    });
  });

  it('quita el relleno del motivo', async () => {
    const [evento] = await leer(filaDeContacto({ contacto_motivo: 'ESTADIO   ' }));
    expect(evento).toMatchObject({ contacto: { motivo: 'ESTADIO' } });
  });

  it('una fila de contacto sin motivo es una fila corrupta y falla', async () => {
    await expect(leer(filaDeContacto({ contacto_motivo: null }))).rejects.toThrow('motivo');
  });

  it('las otras clases siguen leyendose como antes', async () => {
    const [inicio] = await leer({
      ...filaDeContacto(),
      clase: 'HPP_INICIO',
      complejidad: 'BAJA',
      contacto_motivo: null,
    });
    expect(inicio).toMatchObject({ clase: 'HPP_INICIO', inicio: { complejidad: 'BAJA' } });
  });
});

describe('escritura de un contacto', () => {
  it('inserta la cabecera y el detalle, en ese orden y con parametros', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencion.visitaId,
      eventoContactoDePrueba(1, 50, { motivo: 'ESTADIO' }),
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_contacto',
    ]);
    expect(consultas[0]?.parametros).toMatchObject({
      id: uuidDePrueba(1, '6'),
      visitaId: atencion.visitaId,
      app: 'HPP',
      clase: 'CONTACTO',
      usuarioId: USUARIO_A,
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
    });
    expect(consultas[1]?.parametros).toEqual({
      eventoId: uuidDePrueba(1, '6'),
      clase: 'CONTACTO',
      motivo: 'ESTADIO',
    });
  });

  it('el contacto siempre queda como realizado y sin canal ni resultado', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoContactoDePrueba(1, 50),
      USUARIO_A,
    );
    const sql = consultas[1]?.sql ?? '';
    expect(sql).toContain('(evento_id, clase, motivo, realizado)');
    expect(sql).toContain('@motivo, 1)');
    expect(sql).not.toContain('contacto_id');
    expect(sql).not.toContain('resultado');
  });

  it('el motivo viaja como parametro, no como SQL', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoContactoDePrueba(1, 50, { motivo: "x'; DROP TABLE y;--" as never }),
      USUARIO_A,
    );
    expect(consultas[1]?.sql).not.toContain('DROP');
    expect(consultas[1]?.parametros['motivo']).toBe("x'; DROP TABLE y;--");
  });
});
