/**
 * Repositorio SQL de las actuaciones (UoW-HU-14; causas 4T y segunda linea, v7) con una solicitud falsa: la
 * lectura une la fila de `mat_actuacion` y toma el dominio, el codigo, si se realizo, la via y el numero de dosis; la fila se mapea al
 * contrato y la escritura va parametrizada y en orden (cabecera y detalle) sin dosis ni unidad.
 *
 * @author Jorge Vidal Orozco
 * @version 1.1.0
 */
import { describe, expect, it } from 'vitest';
import type { EventoDto } from '../../../src/domain/hpp/types.js';
import { createHppAttentionRepository } from '../../../src/infrastructure/database/hpp-attention.repository.js';
import {
  atencionDePrueba,
  eventoActuacionDePrueba,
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
  contacto_motivo: null,
};

const filaDeActuacion = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: uuidDePrueba(1, '5').toUpperCase(),
  clase: 'ACTUACION',
  sucedido_en: '2026-12-03T15:52:00.000-05:00',
  parametro_version_id: null,
  contenido_version_id: null,
  corrige_evento_id: null,
  motivo_correccion: null,
  ...SIN_OTROS_DETALLES,
  actuacion_dominio: 'HPP_AB_CDE',
  actuacion_codigo: 'VIA_AEREA_PERMEABLE',
  actuacion_realizada: true,
  actuacion_via: null,
  actuacion_dosis_ordinal: null,
  actuacion_causas: null,
  ...extra,
});

const leer = async (fila: Record<string, unknown>): Promise<EventoDto[]> => {
  const { solicitud } = crearSolicitudesFalsas(() => [fila]);
  return createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
};

describe('lectura de actuaciones', () => {
  it('une mat_actuacion, toma sus columnas y pide tambien la clase ACTUACION', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas(() => []);
    await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    const sql = consultas[0]?.sql ?? '';
    expect(sql).toContain('LEFT JOIN dbo.mat_actuacion AS t ON t.evento_id = e.id');
    expect(sql).toContain('t.dominio AS actuacion_dominio');
    expect(sql).toContain('t.codigo AS actuacion_codigo');
    expect(sql).toContain('FROM dbo.mat_seleccion AS s');
    expect(sql).toContain("s.dominio = 'HPP_4T'");
    expect(sql).toContain('t.realizada AS actuacion_realizada');
    expect(sql).toContain('t.via AS actuacion_via');
    expect(sql).toContain('t.dosis_ordinal AS actuacion_dosis_ordinal');
    expect(sql).toContain("'ACTUACION'");
    // La dosis y la unidad de la fila no se leen: la app no las envia.
    expect(sql).not.toContain('t.dosis,');
    expect(sql).not.toContain('t.unidad');
  });

  it('mapea la fila de un paso al contrato', async () => {
    const [evento] = await leer(filaDeActuacion());
    expect(evento).toEqual({
      id: uuidDePrueba(1, '5'),
      clase: 'ACTUACION',
      sucedidoEn: '2026-12-03T15:52:00.000-05:00',
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
      actuacion: {
        dominio: 'HPP_AB_CDE',
        codigo: 'VIA_AEREA_PERMEABLE',
        realizada: true,
        via: null,
        dosisOrdinal: null,
        causas: null,
      },
    });
  });

  it('mapea la seleccion de causas 4T: las marcadas, en el orden del catalogo', async () => {
    const [evento] = await leer(
      filaDeActuacion({
        actuacion_codigo: 'DIAGNOSTICO_4T',
        actuacion_causas: 'TROMBINA:1,TONO:1,TRAUMA:0,TEJIDO:0',
      }),
    );
    expect(evento).toMatchObject({
      actuacion: { codigo: 'DIAGNOSTICO_4T', causas: ['TONO', 'TROMBINA'] },
    });
  });

  it('una seleccion con todas las causas sin marcar es una lista vacia, no el «Hecho» del paso D', async () => {
    const [vacia] = await leer(
      filaDeActuacion({
        actuacion_codigo: 'DIAGNOSTICO_4T',
        actuacion_causas: 'TONO:0,TRAUMA:0,TEJIDO:0,TROMBINA:0',
      }),
    );
    expect(vacia).toMatchObject({ actuacion: { causas: [] } });
    const [hecho] = await leer(filaDeActuacion({ actuacion_codigo: 'DIAGNOSTICO_4T' }));
    expect(hecho).toMatchObject({ actuacion: { causas: null } });
  });

  it('mapea una medida de segunda linea con su dominio', async () => {
    const [evento] = await leer(
      filaDeActuacion({ actuacion_dominio: 'HPP_SEGUNDA_LINEA ', actuacion_codigo: 'TANN' }),
    );
    expect(evento).toMatchObject({ actuacion: { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'TANN' } });
  });

  it('mapea una dosis de misoprostol con su via y su numero, quitando el relleno', async () => {
    const [evento] = await leer(
      filaDeActuacion({
        actuacion_codigo: 'MISOPROSTOL',
        actuacion_via: 'INTRARRECTAL ',
        actuacion_dosis_ordinal: 2,
      }),
    );
    expect(evento).toMatchObject({
      actuacion: { codigo: 'MISOPROSTOL', via: 'INTRARRECTAL', dosisOrdinal: 2, realizada: true },
    });
  });

  it('mapea una anulacion: realizada falso y el registro que corrige', async () => {
    const [evento] = await leer(
      filaDeActuacion({
        actuacion_realizada: false,
        corrige_evento_id: uuidDePrueba(1, '5').toUpperCase(),
        motivo_correccion: 'ERROR_DE_REGISTRO',
      }),
    );
    expect(evento).toMatchObject({
      corrigeEventoId: uuidDePrueba(1, '5'),
      motivoCorreccion: 'ERROR_DE_REGISTRO',
      actuacion: { realizada: false },
    });
  });

  it.each([
    ['sin dominio', { actuacion_dominio: null }, 'dominio'],
    ['sin codigo', { actuacion_codigo: null }, 'codigo'],
    ['sin saber si se realizo', { actuacion_realizada: null }, 'realizada'],
  ])('una fila de actuacion %s es una fila corrupta y falla', async (_, extra, columna) => {
    await expect(leer(filaDeActuacion(extra))).rejects.toThrow(columna);
  });

  it('las otras clases siguen leyendose como antes', async () => {
    const [inicio] = await leer({
      ...filaDeActuacion(),
      clase: 'HPP_INICIO',
      complejidad: 'BAJA',
      actuacion_codigo: null,
      actuacion_realizada: null,
    });
    expect(inicio).toMatchObject({ clase: 'HPP_INICIO', inicio: { complejidad: 'BAJA' } });
  });
});

describe('escritura de una actuacion', () => {
  it('inserta la cabecera y el detalle, en ese orden y con parametros', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencion.visitaId,
      eventoActuacionDePrueba(1, 52, { codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1 }),
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_actuacion',
    ]);
    expect(consultas[0]?.parametros).toMatchObject({
      id: uuidDePrueba(1, '5'),
      visitaId: atencion.visitaId,
      app: 'HPP',
      clase: 'ACTUACION',
      usuarioId: USUARIO_A,
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
    });
    expect(consultas[1]?.parametros).toEqual({
      eventoId: uuidDePrueba(1, '5'),
      clase: 'ACTUACION',
      dominio: 'HPP_AB_CDE',
      codigo: 'MISOPROSTOL',
      realizada: true,
      via: 'SUBLINGUAL',
      app: 'HPP',
      dosisOrdinal: 1,
    });
  });

  it('la anulacion lleva el registro y el motivo en la cabecera y realizada falso en el detalle', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const registro = eventoActuacionDePrueba(1, 52);
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(2, 54, {}, registro),
      USUARIO_A,
    );
    expect(consultas[0]?.parametros).toMatchObject({
      corrigeEventoId: registro.id,
      motivoCorreccion: 'ERROR_DE_REGISTRO',
    });
    expect(consultas[1]?.parametros).toMatchObject({ realizada: false });
  });

  it('nunca escribe la dosis, la unidad ni el detalle: la dosis es la del protocolo', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(1, 52, { codigo: 'OXITOCINA', dosisOrdinal: 1 }),
      USUARIO_A,
    );
    const sql = consultas[1]?.sql ?? '';
    expect(sql).toContain(
      '(evento_id, clase, dominio, codigo, realizada, via, app, dosis_ordinal)',
    );
    expect(sql).not.toMatch(/\bdosis\b(?!_ordinal)/);
    expect(sql).not.toContain('unidad');
    expect(sql).not.toContain('detalle');
  });

  it('el codigo viaja como parametro, no como SQL', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(1, 52, { codigo: "x'; DROP TABLE y;--" as never }),
      USUARIO_A,
    );
    expect(consultas[1]?.sql).not.toContain('DROP');
    expect(consultas[1]?.parametros['codigo']).toBe("x'; DROP TABLE y;--");
  });
});

describe('escritura de la seleccion de causas 4T (contrato v7)', () => {
  it('guarda las cuatro opciones con su respuesta, en el orden del catalogo, tras la cabecera y el detalle', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(1, 52, { codigo: 'DIAGNOSTICO_4T', causas: ['TROMBINA', 'TONO'] }),
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_actuacion',
      'dbo.mat_seleccion',
      'dbo.mat_seleccion',
      'dbo.mat_seleccion',
      'dbo.mat_seleccion',
    ]);
    expect(
      consultas
        .slice(2)
        .map((c) => `${String(c.parametros['opcion'])}=${String(c.parametros['respuesta'])}`),
    ).toEqual(['TONO=true', 'TRAUMA=false', 'TEJIDO=false', 'TROMBINA=true']);
    expect(consultas[2]?.parametros).toMatchObject({
      eventoId: uuidDePrueba(1, '5'),
      dominio: 'HPP_4T',
      clase: 'ACTUACION',
      app: 'HPP',
    });
  });

  it('una seleccion vacia guarda las cuatro opciones en falso', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(1, 52, { codigo: 'DIAGNOSTICO_4T', causas: [] }),
      USUARIO_A,
    );
    expect(consultas.slice(2).map((c) => c.parametros['respuesta'])).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('el «Hecho» del paso D y las demas actuaciones no guardan filas de seleccion', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(1, 52, { codigo: 'DIAGNOSTICO_4T' }),
      USUARIO_A,
    );
    expect(consultas).toHaveLength(2);
  });

  it('una medida de segunda linea viaja con su dominio como parametro', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencionDePrueba().visitaId,
      eventoActuacionDePrueba(1, 52, { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'TANN' }),
      USUARIO_A,
    );
    expect(consultas[1]?.parametros).toMatchObject({
      dominio: 'HPP_SEGUNDA_LINEA',
      codigo: 'TANN',
    });
  });
});
