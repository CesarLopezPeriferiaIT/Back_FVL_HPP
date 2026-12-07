/**
 * Repositorio SQL de la medicion (UoW-HU-03) con una solicitud falsa: la consulta de lectura une
 * ambos detalles, la fila de medicion se mapea al contrato (enumeraciones sin relleno, decimales
 * como numero, bits como booleano) y la escritura va parametrizada y en orden (cabecera y detalle).
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { createHppAttentionRepository } from '../../../src/infrastructure/database/hpp-attention.repository.js';
import {
  atencionDePrueba,
  eventoMedicionDePrueba,
  inicioDe,
  USUARIO_A,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { crearSolicitudesFalsas } from '../../helpers/hpp-sql-doubles.js';

const filaDeMedicion = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: uuidDePrueba(1, '8').toUpperCase(),
  clase: 'HPP_MEDICION',
  sucedido_en: '2026-12-03T15:50:00.000-05:00',
  parametro_version_id: null,
  contenido_version_id: null,
  corrige_evento_id: null,
  motivo_correccion: null,
  complejidad: null,
  nacimiento_fecha: null,
  peso_kg: null,
  sangrado_ml: 600,
  metodo: 'BOLSA_GRADUADA',
  tiempo_sangrado: 'MENOS_DE_2H',
  tono_anormal: false,
  tas: 100,
  tad: 60,
  fc: 110,
  temperatura: 36.5,
  sensorio: 'NORMAL',
  perfusion: 'NORMAL',
  llenado_capilar: 'HASTA_3_SEG',
  hemoglobina_estado: 'MENOR_DE_10',
  hemoglobina_g_dl: 9.5,
  colapso_coagulopatia: false,
  version_reglas: 'HPP-PARAM-2026-12-03-borrador',
  ...extra,
});

/** Columnas del detalle de medicion en la fila de un evento de inicio: todas nulas. */
const SIN_DETALLE_DE_MEDICION = {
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

describe('lectura de eventos con mediciones', () => {
  it('une ambos detalles y pide solo las clases que el servicio conoce', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas(() => []);
    await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    const sql = consultas[0]?.sql ?? '';
    expect(sql).toContain('LEFT JOIN dbo.mat_hpp_inicio AS i ON i.evento_id = e.id');
    expect(sql).toContain('LEFT JOIN dbo.mat_hpp_medicion AS m ON m.evento_id = e.id');
    expect(sql).toContain("e.clase IN ('HPP_INICIO', 'HPP_MEDICION', 'HPP_ACTIVACION', 'CONTACTO', 'ACTUACION')");
    expect(sql).toContain('ORDER BY e.sucedido_en, e.id');
    expect(consultas[0]?.parametros).toEqual({ visitaId: uuidDePrueba(1, 'b') });
  });

  it('mapea la fila de medicion al contrato', async () => {
    const { solicitud } = crearSolicitudesFalsas(() => [filaDeMedicion()]);
    const [evento] = await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    expect(evento).toEqual(eventoMedicionDePrueba(1, 50));
  });

  it('quita el relleno de las enumeraciones y convierte los decimales a numero', async () => {
    const { solicitud } = crearSolicitudesFalsas(() => [
      filaDeMedicion({
        metodo: 'PESO_COMPRESAS ',
        tiempo_sangrado: 'DOS_HORAS_O_MAS ',
        sensorio: 'AGITADA ',
        perfusion: 'CIANOTICA ',
        llenado_capilar: 'MAS_DE_3_SEG ',
        hemoglobina_estado: 'NO_DISPONIBLE ',
        temperatura: '37.00',
        hemoglobina_g_dl: '10.50',
        version_reglas: 'HPP-PARAM-2026-12-03-borrador   ',
      }),
    ]);
    const [evento] = await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    expect(evento?.clase).toBe('HPP_MEDICION');
    if (evento?.clase === 'HPP_MEDICION') {
      expect(evento.medicion).toMatchObject({
        metodo: 'PESO_COMPRESAS',
        tiempoSangrado: 'DOS_HORAS_O_MAS',
        sensorio: 'AGITADA',
        perfusion: 'CIANOTICA',
        llenadoCapilar: 'MAS_DE_3_SEG',
        hemoglobinaEstado: 'NO_DISPONIBLE',
        temperaturaC: 37,
        hemoglobinaGdl: 10.5,
        versionReglas: 'HPP-PARAM-2026-12-03-borrador',
      });
    }
  });

  it('conserva los opcionales vacios como null (no como 0 ni como texto vacio)', async () => {
    const { solicitud } = crearSolicitudesFalsas(() => [
      filaDeMedicion({
        metodo: null,
        tono_anormal: null,
        temperatura: null,
        sensorio: null,
        perfusion: null,
        llenado_capilar: null,
        hemoglobina_estado: null,
        hemoglobina_g_dl: null,
        colapso_coagulopatia: null,
      }),
    ]);
    const [evento] = await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    if (evento?.clase !== 'HPP_MEDICION') {
      throw new Error('Se esperaba una medicion');
    }
    expect(evento.medicion).toMatchObject({
      metodo: null,
      tonoAnormal: null,
      temperaturaC: null,
      sensorio: null,
      perfusion: null,
      llenadoCapilar: null,
      hemoglobinaEstado: null,
      hemoglobinaGdl: null,
      colapsoCoagulopatia: null,
    });
  });

  it('un inicio y una medicion de la misma visita se leen cada uno con su detalle', async () => {
    const inicio = {
      id: uuidDePrueba(1, 'd').toUpperCase(),
      clase: 'HPP_INICIO',
      sucedido_en: '2026-12-03T15:42:10.123-05:00',
      parametro_version_id: null,
      contenido_version_id: null,
      corrige_evento_id: null,
      motivo_correccion: null,
      complejidad: 'BAJA',
      nacimiento_fecha: '1994-03-07',
      peso_kg: 65.5,
      ...SIN_DETALLE_DE_MEDICION,
    };
    const { solicitud } = crearSolicitudesFalsas(() => [inicio, filaDeMedicion()]);
    const eventos = await createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b'));
    expect(eventos.map((e) => e.clase)).toEqual(['HPP_INICIO', 'HPP_MEDICION']);
    expect(inicioDe(eventos[0])).toEqual({
      complejidad: 'BAJA',
      nacimientoFecha: '1994-03-07',
      pesoKg: 65.5,
    });
  });

  it('una fila de medicion sin un dato obligatorio es una fila corrupta y falla', async () => {
    const obligatorias = ['sangrado_ml', 'tiempo_sangrado', 'tas', 'tad', 'fc', 'version_reglas'];
    for (const columna of obligatorias) {
      const { solicitud } = crearSolicitudesFalsas(() => [filaDeMedicion({ [columna]: null })]);
      await expect(
        createHppAttentionRepository(solicitud).eventosDe(uuidDePrueba(1, 'b')),
      ).rejects.toThrow(columna);
    }
  });
});

describe('escritura de una medicion', () => {
  it('inserta la cabecera del evento y despues el detalle, ambos con parametros', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencion.visitaId,
      eventoMedicionDePrueba(1, 50),
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_hpp_medicion',
    ]);
    expect(consultas[0]?.parametros).toMatchObject({
      id: uuidDePrueba(1, '8'),
      visitaId: atencion.visitaId,
      app: 'HPP',
      clase: 'HPP_MEDICION',
      usuarioId: USUARIO_A,
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
    });
  });

  it('el detalle lleva todos los campos y no arma texto SQL con ellos', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencion.visitaId,
      eventoMedicionDePrueba(1, 50),
      USUARIO_A,
    );
    const detalle = consultas[1];
    expect(detalle?.parametros).toEqual({
      eventoId: uuidDePrueba(1, '8'),
      visitaId: atencion.visitaId,
      clase: 'HPP_MEDICION',
      sangradoMl: 600,
      metodo: 'BOLSA_GRADUADA',
      tiempoSangrado: 'MENOS_DE_2H',
      tonoAnormal: false,
      tas: 100,
      tad: 60,
      fc: 110,
      temperatura: 36.5,
      sensorio: 'NORMAL',
      perfusion: 'NORMAL',
      llenadoCapilar: 'HASTA_3_SEG',
      hemoglobinaEstado: 'MENOR_DE_10',
      hemoglobinaGdl: 9.5,
      colapsoCoagulopatia: false,
      versionReglas: 'HPP-PARAM-2026-12-03-borrador',
    });
    for (const literal of ['600', '36.5', '9.5', 'BOLSA_GRADUADA', 'HPP-PARAM']) {
      expect(detalle?.sql).not.toContain(literal);
    }
    expect(detalle?.sql).toContain('INSERT INTO dbo.mat_hpp_medicion');
  });

  it('cada columna del detalle recibe su propio parametro (sin cruces)', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).insertarEvento(
      uuidDePrueba(1, 'b'),
      eventoMedicionDePrueba(1, 50),
      USUARIO_A,
    );
    const sql = consultas[1]?.sql ?? '';
    const columnas = /\(([^)]*)\)\s*VALUES\s*\(([^)]*)\)/s.exec(sql);
    const nombres = (columnas?.[1] ?? '').split(',').map((c) => c.trim());
    const valores = (columnas?.[2] ?? '').split(',').map((v) => v.trim());
    expect(nombres).toHaveLength(valores.length);
    const esperado: Record<string, string> = {
      evento_id: '@eventoId',
      clase: '@clase',
      visita_id: '@visitaId',
      sangrado_ml: '@sangradoMl',
      metodo: '@metodo',
      tiempo_sangrado: '@tiempoSangrado',
      tono_anormal: '@tonoAnormal',
      tas: '@tas',
      tad: '@tad',
      fc: '@fc',
      temperatura: '@temperatura',
      sensorio: '@sensorio',
      perfusion: '@perfusion',
      llenado_capilar: '@llenadoCapilar',
      hemoglobina_estado: '@hemoglobinaEstado',
      hemoglobina_g_dl: '@hemoglobinaGdl',
      colapso_coagulopatia: '@colapsoCoagulopatia',
      version_reglas: '@versionReglas',
    };
    nombres.forEach((nombre, indice) => {
      expect(valores[indice]).toBe(esperado[nombre]);
    });
    expect(nombres.sort()).toEqual(Object.keys(esperado).sort());
  });

  it('envia null en los opcionales vacios', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const vacio = eventoMedicionDePrueba(1, 50, {
      metodo: null,
      tonoAnormal: null,
      temperaturaC: null,
      sensorio: null,
      perfusion: null,
      llenadoCapilar: null,
      hemoglobinaEstado: null,
      hemoglobinaGdl: null,
      colapsoCoagulopatia: null,
    });
    await createHppAttentionRepository(solicitud).insertarEvento(
      uuidDePrueba(1, 'b'),
      vacio,
      USUARIO_A,
    );
    expect(consultas[1]?.parametros).toMatchObject({
      metodo: null,
      tonoAnormal: null,
      temperatura: null,
      sensorio: null,
      perfusion: null,
      llenadoCapilar: null,
      hemoglobinaEstado: null,
      hemoglobinaGdl: null,
      colapsoCoagulopatia: null,
    });
  });

  it('un evento de inicio sigue escribiendo solo su detalle de inicio', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    const [inicio] = atencion.eventos;
    if (!inicio) {
      throw new Error('Datos de prueba incompletos');
    }
    await createHppAttentionRepository(solicitud).insertarEvento(
      atencion.visitaId,
      inicio,
      USUARIO_A,
    );
    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_evento',
      'dbo.mat_hpp_inicio',
    ]);
  });
});
