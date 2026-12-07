/**
 * Repositorio SQL de la activacion del equipo (UoW-HU-11) con una solicitud falsa: la lectura une
 * la activacion y la fila `LIDER` del equipo, la fila se mapea al contrato (bit como booleano,
 * texto sin relleno, lider vacio como null) y la escritura va parametrizada y en orden (cabecera,
 * activacion y, solo si hay texto, el lider).
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import type { EventoDto } from '../../../src/domain/hpp/types.js';
import { createHppAttentionRepository } from '../../../src/infrastructure/database/hpp-attention.repository.js';
import {
  atencionDePrueba,
  eventoActivacionDePrueba,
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
};

const filaDeActivacion = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: uuidDePrueba(1, '7').toUpperCase(),
  clase: 'HPP_ACTIVACION',
  sucedido_en: '2026-12-03T15:55:00.000-05:00',
  parametro_version_id: null,
  contenido_version_id: null,
  corrige_evento_id: null,
  motivo_correccion: null,
  ...SIN_OTROS_DETALLES,
  equipo_definido: false,
  lider: 'Dra. Perez (ginecologia)',
  ...extra,
});

const leer = async (fila: Record<string, unknown>): Promise<EventoDto[]> => {
  const { solicitud } = crearSolicitudesFalsas(() => [fila]);
  return createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
};

describe('lectura de activaciones', () => {
  it('une la activacion y solo la fila LIDER del equipo', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas(() => []);
    await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    const sql = consultas[0]?.sql ?? '';
    expect(sql).toContain('LEFT JOIN dbo.mat_hpp_activacion AS a ON a.evento_id = e.id');
    expect(sql).toContain(
      "LEFT JOIN dbo.mat_hpp_equipo AS q ON q.activacion_id = e.id AND q.posicion = 'LIDER'",
    );
    expect(sql).toContain('a.equipo_definido, q.identificacion_local AS lider');
  });

  it('mapea la fila de activacion al contrato', async () => {
    const [evento] = await leer(filaDeActivacion());
    expect(evento).toEqual({
      id: uuidDePrueba(1, '7'),
      clase: 'HPP_ACTIVACION',
      sucedidoEn: '2026-12-03T15:55:00.000-05:00',
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
      activacion: { equipoDefinido: false, lider: 'Dra. Perez (ginecologia)' },
    });
  });

  it('quita el relleno del texto y conserva «Hecho» como booleano', async () => {
    const [evento] = await leer(filaDeActivacion({ lider: 'Dr. Gomez   ', equipo_definido: true }));
    expect(evento).toMatchObject({ activacion: { equipoDefinido: true, lider: 'Dr. Gomez' } });
  });

  it('un lider sin fila de equipo se lee como null (no como texto vacio)', async () => {
    const [evento] = await leer(filaDeActivacion({ lider: null }));
    expect(evento).toMatchObject({ activacion: { lider: null } });
  });

  it('la correccion apunta al evento anterior con su motivo', async () => {
    const [evento] = await leer(
      filaDeActivacion({
        corrige_evento_id: uuidDePrueba(0, '7').toUpperCase(),
        motivo_correccion: 'EQUIPO_DEFINIDO',
      }),
    );
    expect(evento).toMatchObject({
      corrigeEventoId: uuidDePrueba(0, '7'),
      motivoCorreccion: 'EQUIPO_DEFINIDO',
    });
  });

  it('una fila de activacion sin «Hecho» es una fila corrupta y falla', async () => {
    await expect(leer(filaDeActivacion({ equipo_definido: null }))).rejects.toThrow(
      'equipo_definido',
    );
  });
});

describe('escritura de una activacion', () => {
  it('inserta la cabecera, la activacion y el lider, en ese orden y con parametros', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencion.visitaId,
      eventoActivacionDePrueba(1, 55, { equipoDefinido: true }),
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_hpp_activacion',
      'dbo.mat_hpp_equipo',
    ]);
    expect(consultas[0]?.parametros).toMatchObject({
      id: uuidDePrueba(1, '7'),
      visitaId: atencion.visitaId,
      app: 'HPP',
      clase: 'HPP_ACTIVACION',
      usuarioId: USUARIO_A,
      parametroVersionId: null,
      contenidoVersionId: null,
    });
    expect(consultas[1]?.parametros).toEqual({
      eventoId: uuidDePrueba(1, '7'),
      visitaId: atencion.visitaId,
      clase: 'HPP_ACTIVACION',
      equipoDefinido: true,
    });
    expect(consultas[2]?.parametros).toEqual({
      eventoId: uuidDePrueba(1, '7'),
      lider: 'Dra. Perez (ginecologia)',
      asignadaEn: '2026-12-03T15:55:00.000-05:00',
    });
  });

  it('la fila del equipo es la del lider y el texto viaja como parametro, no como SQL', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActivacionDePrueba(1, 55, { lider: "Perez'; DROP TABLE x;--" }),
      USUARIO_A,
    );
    const sql = consultas[2]?.sql ?? '';
    expect(sql).toContain("'LIDER'");
    expect(sql).not.toContain('DROP');
    expect(sql).not.toContain('Perez');
    expect(consultas[2]?.parametros['lider']).toBe("Perez'; DROP TABLE x;--");
  });

  it('sin texto del lider no escribe la fila del equipo', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActivacionDePrueba(1, 55, { lider: null, equipoDefinido: true }),
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_hpp_activacion',
    ]);
  });

  it('la correccion lleva el evento anterior y su motivo en la cabecera', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActivacionDePrueba(2, 56, {}, { id: uuidDePrueba(1, '7'), motivo: 'CAMBIO_DE_LIDER' }),
      USUARIO_A,
    );
    expect(consultas[0]?.parametros).toMatchObject({
      corrigeEventoId: uuidDePrueba(1, '7'),
      motivoCorreccion: 'CAMBIO_DE_LIDER',
    });
  });
});
