/**
 * Pruebas de integracion del modulo hpp contra un SQL Server real: transaccion, bloqueo, version de
 * fila, fechas con desplazamiento, datos basicos con su auditoria y permisos del rol `hpp_app`.
 *
 * Se omiten por completo si no esta definida `HPP_TEST_DB_HOST`. Requieren una base de pruebas con
 * el esquema aplicado (`npm run db:init`) y un inicio de sesion con permiso para crear usuarios,
 * agregarlos a roles y borrar las filas de prueba. Variables:
 *
 *   HPP_TEST_DB_HOST, HPP_TEST_DB_PORT (1433), HPP_TEST_DB_NAME, HPP_TEST_DB_USER,
 *   HPP_TEST_DB_PASSWORD, HPP_TEST_DB_ENCRYPT (true), HPP_TEST_DB_TRUST_CERT (true)
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { randomUUID } from 'node:crypto';
import sql from 'mssql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHppSyncService } from '../../src/domain/hpp/sync-service.js';
import type { AtencionDto, EventoInicioDto } from '../../src/domain/hpp/types.js';
import {
  createHppUnitOfWork,
  transaccionesMssql,
} from '../../src/infrastructure/database/hpp-unit-of-work.js';
import { createLogger } from '../../src/shared/logger.js';
import {
  conDatosBasicos,
  eventoMedicionDePrueba,
  solicitudDePrueba,
  uuidDePrueba,
  type AtencionConInicio,
} from '../helpers/hpp-in-memory.js';

const anfitrion = process.env['HPP_TEST_DB_HOST'];
const describeSql = anfitrion ? describe : describe.skip;

const usuarioId = randomUUID();
const instalacionId = randomUUID();
// Con semilla * 1000 + n * 10 el primer grupo del UUID de prueba cabe en 8 digitos hexadecimales.
const semilla = Math.floor(Math.random() * 0x3ffff) + 1;

/** Atencion de prueba con identificadores unicos por ejecucion. */
const atencionNueva = (n: number): AtencionConInicio => {
  const id = (clase: string, indice = 0): string =>
    uuidDePrueba(semilla * 1000 + n * 10 + indice, clase);
  const abiertoEn = '2026-12-03T15:42:10.123-05:00';
  return {
    episodioId: id('a'),
    visitaId: id('b'),
    abiertoEn,
    cerradoEn: null,
    pasoActual: 'P01',
    estados: [
      {
        id: id('c'),
        orden: 1,
        estado: 'ABIERTA',
        ocurridoEn: abiertoEn,
        motivo: null,
        continuaAtencion: null,
      },
    ],
    eventos: [
      {
        id: id('d'),
        clase: 'HPP_INICIO',
        sucedidoEn: abiertoEn,
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        inicio: { complejidad: 'BAJA', nacimientoFecha: null, pesoKg: null },
      },
    ],
    auditoria: [],
  };
};

/** Atencion con los datos basicos registrados: ids de la correccion y de la auditoria unicos por ejecucion. */
const conDatosGuardados = (atencion: AtencionDto, n: number): AtencionDto => {
  const cambiada = conDatosBasicos(atencion, { nacimientoFecha: '1994-03-07', pesoKg: 65.5 }, 7);
  const idEvento = uuidDePrueba(semilla * 1000 + n * 10 + 7, 'd');
  const reasignado = cambiada.eventos.map((e) =>
    e.corrigeEventoId === null ? e : { ...e, id: idEvento },
  );
  return {
    ...cambiada,
    eventos: reasignado,
    auditoria: cambiada.auditoria.map((a, i) => ({
      ...a,
      id: uuidDePrueba(semilla * 1000 + n * 10 + 8 + i, '9'),
      eventoId: idEvento,
    })),
  };
};

const eventoExtra = (n: number, indice: number): EventoInicioDto => ({
  id: uuidDePrueba(semilla * 1000 + n * 10 + indice, 'd'),
  clase: 'HPP_INICIO',
  sucedidoEn: '2026-12-03T16:00:00.000-05:00',
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: null,
  motivoCorreccion: null,
  inicio: { complejidad: 'MEDIANA_ALTA', nacimientoFecha: null, pesoKg: null },
});

const numero = (version: string): bigint => Buffer.from(version, 'base64').readBigUInt64BE();

describeSql('hpp contra SQL Server', () => {
  let pool: sql.ConnectionPool;
  let servicio: ReturnType<typeof createHppSyncService>;

  const ejecutar = async (
    texto: string,
    parametros: Record<string, unknown> = {},
  ): Promise<sql.IResult<Record<string, unknown>>> => {
    const solicitud = pool.request();
    for (const [nombre, valor] of Object.entries(parametros)) {
      solicitud.input(nombre, valor);
    }
    return solicitud.query<Record<string, unknown>>(texto);
  };

  beforeAll(async () => {
    pool = new sql.ConnectionPool({
      server: anfitrion ?? 'localhost',
      port: Number(process.env['HPP_TEST_DB_PORT'] ?? 1433),
      database: process.env['HPP_TEST_DB_NAME'] ?? '',
      user: process.env['HPP_TEST_DB_USER'] ?? '',
      password: process.env['HPP_TEST_DB_PASSWORD'] ?? '',
      requestTimeout: 5000,
      pool: { max: 8, min: 1 },
      options: {
        encrypt: (process.env['HPP_TEST_DB_ENCRYPT'] ?? 'true') === 'true',
        trustServerCertificate: (process.env['HPP_TEST_DB_TRUST_CERT'] ?? 'true') === 'true',
      },
    });
    await pool.connect();
    const tablas = await ejecutar(
      `SELECT COUNT(*) AS n FROM sys.tables
       WHERE name IN ('mat_episodio','mat_visita','mat_evento','mat_estado_visita','mat_hpp_inicio','mat_hpp_medicion','mat_sync_operacion','mat_hpp_auditoria_dato')`,
    );
    if (tablas.recordset[0]?.['n'] !== 8) {
      throw new Error(
        'Falta el esquema del modulo hpp: ejecute `npm run db:init` sobre la base de pruebas.',
      );
    }
    await ejecutar(
      `INSERT INTO dbo.usuario (uuid, Email, estado, tyc, codigo_departamento, codigo_municipio, codigo_rol)
       SELECT TOP 1 @uuid, @email, 'A', 1, m.codigo_departamento, m.codigo, r.codigo
       FROM dbo.catalogo_municipio AS m
       CROSS JOIN dbo.catalogo_rol AS r`,
      { uuid: usuarioId, email: `hpp-${usuarioId}@pruebas.invalid` },
    );
    const unidad = createHppUnitOfWork({
      transacciones: transaccionesMssql(pool),
      logger: createLogger('error'),
      transactionTimeoutMs: 10_000,
      lockTimeoutMs: 5000,
    });
    servicio = createHppSyncService({ unidad });
  });

  afterAll(async () => {
    // Esta conexion es de administracion: el rol hpp_app no puede borrar, pero la prueba si.
    await ejecutar(
      `DELETE FROM dbo.mat_hpp_auditoria_dato WHERE usuario_id = @u;
       DELETE FROM dbo.mat_hpp_medicion WHERE evento_id IN (SELECT id FROM dbo.mat_evento WHERE usuario_id = @u);
       DELETE FROM dbo.mat_hpp_inicio WHERE evento_id IN (SELECT id FROM dbo.mat_evento WHERE usuario_id = @u);
       DELETE FROM dbo.mat_evento WHERE usuario_id = @u;
       DELETE FROM dbo.mat_estado_visita WHERE usuario_id = @u;
       DELETE FROM dbo.mat_sync_operacion WHERE usuario_id = @u;
       DELETE FROM dbo.mat_visita WHERE usuario_id = @u;
       DELETE FROM dbo.mat_episodio WHERE usuario_id = @u;
       DELETE FROM dbo.usuario WHERE uuid = @u;`,
      { u: usuarioId },
    );
    await pool.close();
  });

  it('crea la atencion, conserva el desplazamiento horario y repite el envio sin escribir de nuevo', async () => {
    const atencion = atencionNueva(1);
    const envio = solicitudDePrueba(atencion, {
      clave: semilla * 10 + 1,
      usuarioId,
      instalacionId,
    });

    const creada = await servicio.sincronizar(envio);
    const repetida = await servicio.sincronizar(envio);

    expect(creada.tipo).toBe('creada');
    expect(repetida).toEqual({
      tipo: 'repetida',
      version: creada.tipo === 'creada' ? creada.version : '',
    });
    const filas = await ejecutar(
      `SELECT CONVERT(varchar(34), sucedido_en, 126) AS sucedido_en FROM dbo.mat_evento WHERE visita_id = @v`,
      { v: atencion.visitaId },
    );
    expect(filas.recordset).toHaveLength(1);
    expect(String(filas.recordset[0]?.['sucedido_en'])).toMatch(/15:42:10\.123-05:00$/);
  });

  it('actualiza con la version vigente y rechaza la version vieja con conflicto', async () => {
    const atencion = atencionNueva(2);
    const creada = await servicio.sincronizar(
      solicitudDePrueba(atencion, { clave: semilla * 10 + 2, usuarioId, instalacionId }),
    );
    if (creada.tipo !== 'creada') {
      throw new Error('Se esperaba una creacion');
    }
    const v1 = creada.version;
    const conExtra: AtencionDto = {
      ...atencion,
      eventos: [...atencion.eventos, eventoExtra(2, 5)],
    };

    const aplicada = await servicio.sincronizar(
      solicitudDePrueba(conExtra, {
        clave: semilla * 10 + 3,
        usuarioId,
        instalacionId,
        versionBase: v1,
      }),
    );
    const conflicto = await servicio.sincronizar(
      solicitudDePrueba(atencion, {
        clave: semilla * 10 + 4,
        usuarioId,
        instalacionId,
        versionBase: v1,
      }),
    );

    expect(aplicada.tipo).toBe('aplicada');
    if (aplicada.tipo === 'aplicada') {
      expect(numero(aplicada.version)).toBeGreaterThan(numero(v1));
    }
    expect(conflicto).toMatchObject({
      tipo: 'conflicto',
      resumen: { eventos: 2, estados: 1, cerrada: false },
    });
  });

  it('de dos envios simultaneos desde la misma version, uno aplica y el otro recibe conflicto', async () => {
    const atencion = atencionNueva(3);
    const creada = await servicio.sincronizar(
      solicitudDePrueba(atencion, { clave: semilla * 10 + 5, usuarioId, instalacionId }),
    );
    if (creada.tipo !== 'creada') {
      throw new Error('Se esperaba una creacion');
    }
    const envio = (clave: number, indice: number): ReturnType<typeof solicitudDePrueba> =>
      solicitudDePrueba(
        { ...atencion, eventos: [...atencion.eventos, eventoExtra(3, indice)] },
        { clave: semilla * 10 + clave, usuarioId, instalacionId, versionBase: creada.version },
      );

    const resultados = await Promise.all([
      servicio.sincronizar(envio(6, 5)),
      servicio.sincronizar(envio(7, 6)),
    ]);

    expect(resultados.map((r) => r.tipo).sort()).toEqual(['aplicada', 'conflicto']);
  });

  it('un evento ya guardado con otro contenido responde 422 y no deja nada a medias', async () => {
    const atencion = atencionNueva(4);
    const creada = await servicio.sincronizar(
      solicitudDePrueba(atencion, { clave: semilla * 10 + 8, usuarioId, instalacionId }),
    );
    if (creada.tipo !== 'creada') {
      throw new Error('Se esperaba una creacion');
    }
    const [original] = atencion.eventos;
    if (!original) {
      throw new Error('Datos de prueba incompletos');
    }
    const alterada: AtencionDto = {
      ...atencion,
      eventos: [
        {
          ...original,
          inicio: { complejidad: 'MEDIANA_ALTA', nacimientoFecha: null, pesoKg: null },
        },
        eventoExtra(4, 5),
      ],
    };

    await expect(
      servicio.sincronizar(
        solicitudDePrueba(alterada, {
          clave: semilla * 10 + 9,
          usuarioId,
          instalacionId,
          versionBase: creada.version,
        }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });

    const filas = await ejecutar(`SELECT COUNT(*) AS n FROM dbo.mat_evento WHERE visita_id = @v`, {
      v: atencion.visitaId,
    });
    expect(filas.recordset[0]?.['n']).toBe(1);
  });

  it('guarda fecha de nacimiento, peso y auditoria con la hora del servidor, y no deja corregir la auditoria', async () => {
    const atencion = atencionNueva(5);
    const creada = await servicio.sincronizar(
      solicitudDePrueba(atencion, { clave: semilla * 10 + 10, usuarioId, instalacionId }),
    );
    if (creada.tipo !== 'creada') {
      throw new Error('Se esperaba una creacion');
    }
    const conDatos = conDatosGuardados(atencion, 5);

    const aplicada = await servicio.sincronizar(
      solicitudDePrueba(conDatos, {
        clave: semilla * 10 + 11,
        usuarioId,
        instalacionId,
        versionBase: creada.version,
      }),
    );
    expect(aplicada.tipo).toBe('aplicada');

    const inicio = await ejecutar(
      `SELECT CONVERT(char(10), i.nacimiento_fecha, 23) AS nacimiento, i.peso_kg
       FROM dbo.mat_hpp_inicio AS i JOIN dbo.mat_evento AS e ON e.id = i.evento_id
       WHERE e.visita_id = @v AND e.corrige_evento_id IS NOT NULL`,
      { v: atencion.visitaId },
    );
    expect(inicio.recordset[0]?.['nacimiento']).toBe('1994-03-07');
    expect(Number(inicio.recordset[0]?.['peso_kg'])).toBe(65.5);

    const auditoria = await ejecutar(
      `SELECT campo, valor_anterior, valor_nuevo, usuario_id,
              DATEDIFF(MINUTE, recibido_en, SYSUTCDATETIME()) AS minutos
       FROM dbo.mat_hpp_auditoria_dato WHERE visita_id = @v ORDER BY campo`,
      { v: atencion.visitaId },
    );
    expect(auditoria.recordset).toHaveLength(2);
    expect(
      auditoria.recordset.map((f) => [f['campo'], f['valor_anterior'], f['valor_nuevo']]),
    ).toEqual([
      ['NACIMIENTO_FECHA', null, '1994-03-07'],
      ['PESO_KG', null, '65.5'],
    ]);
    expect(auditoria.recordset.every((f) => Number(f['minutos']) <= 1)).toBe(true);

    const alterada: AtencionDto = {
      ...conDatos,
      auditoria: conDatos.auditoria.map((a) =>
        a.campo === 'PESO_KG' ? { ...a, valorNuevo: '66.5' } : a,
      ),
    };
    if (aplicada.tipo !== 'aplicada') {
      throw new Error('Se esperaba una actualizacion');
    }
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(alterada, {
          clave: semilla * 10 + 12,
          usuarioId,
          instalacionId,
          versionBase: aplicada.version,
        }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_AUDITORIA_MODIFICADA', status: 422 });
    const igual = await ejecutar(
      `SELECT valor_nuevo FROM dbo.mat_hpp_auditoria_dato WHERE visita_id = @v AND campo = 'PESO_KG'`,
      { v: atencion.visitaId },
    );
    expect(igual.recordset[0]?.['valor_nuevo']).toBe('65.5');
  });

  it('el rol hpp_app no puede borrar ni modificar eventos, y no cambia el esquema', async () => {
    const usuarioPrueba = `hpp_prueba_${semilla}`;
    await ejecutar(
      `CREATE USER [${usuarioPrueba}] WITHOUT LOGIN; ALTER ROLE hpp_app ADD MEMBER [${usuarioPrueba}];`,
    );
    try {
      // La suplantacion se revierte dentro del mismo lote, tambien cuando la sentencia falla: asi
      // ninguna conexion del grupo queda suplantando al usuario de prueba.
      const comoMiembro = async (texto: string): Promise<unknown> => {
        try {
          await ejecutar(
            `EXECUTE AS USER = '${usuarioPrueba}';
             BEGIN TRY ${texto}; END TRY
             BEGIN CATCH REVERT; THROW; END CATCH;
             REVERT;`,
          );
          return null;
        } catch (error) {
          return error;
        }
      };
      // 229: permiso denegado sobre el objeto.
      for (const texto of [
        'DELETE FROM dbo.mat_evento WHERE 1 = 0',
        'DELETE FROM dbo.mat_visita WHERE 1 = 0',
        'DELETE FROM dbo.mat_sync_operacion WHERE 1 = 0',
        "UPDATE dbo.mat_evento SET motivo_correccion = 'x' WHERE 1 = 0",
        'DELETE FROM dbo.mat_hpp_medicion WHERE 1 = 0',
        'UPDATE dbo.mat_hpp_medicion SET sangrado_ml = 1 WHERE 1 = 0',
        'DELETE FROM dbo.mat_hpp_auditoria_dato WHERE 1 = 0',
        "UPDATE dbo.mat_hpp_auditoria_dato SET valor_nuevo = 'x' WHERE 1 = 0",
        'CREATE TABLE dbo.hpp_no_permitida (id int)',
      ]) {
        const error = (await comoMiembro(texto)) as { number?: number } | null;
        expect(error, texto).not.toBeNull();
        expect([229, 262]).toContain(error?.number);
      }
      // Lo que si necesita el servicio funciona.
      expect(await comoMiembro('SELECT TOP (1) id FROM dbo.mat_evento')).toBeNull();
      expect(await comoMiembro('SELECT TOP (1) id FROM dbo.mat_hpp_auditoria_dato')).toBeNull();
      expect(await comoMiembro('SELECT TOP (1) evento_id FROM dbo.mat_hpp_medicion')).toBeNull();
    } finally {
      await ejecutar(
        `ALTER ROLE hpp_app DROP MEMBER [${usuarioPrueba}]; DROP USER [${usuarioPrueba}];`,
      );
    }
  });
  it('guarda la medicion con sus decimales y enumeraciones, la lee igual y no la reescribe', async () => {
    const base = atencionNueva(6);
    const medicion = {
      ...eventoMedicionDePrueba(1, 50, { temperaturaC: 36.7, hemoglobinaGdl: 9.5 }),
      id: uuidDePrueba(semilla * 1000 + 600, '8'),
    };
    const atencion: AtencionDto = {
      ...base,
      pasoActual: 'P05',
      eventos: [...base.eventos, medicion],
    };
    const envio = solicitudDePrueba(atencion, {
      clave: semilla * 10 + 13,
      usuarioId,
      instalacionId,
    });

    const creada = await servicio.sincronizar(envio);
    const repetida = await servicio.sincronizar(envio);

    expect(creada.tipo).toBe('creada');
    expect(repetida.tipo).toBe('repetida');
    const filas = await ejecutar(
      `SELECT sangrado_ml, metodo, tiempo_sangrado, tono_anormal, tas, tad, fc, fr, temperatura,
              sensorio, perfusion, llenado_capilar, hemoglobina_estado, hemoglobina_g_dl,
              colapso_coagulopatia, version_reglas
       FROM dbo.mat_hpp_medicion WHERE visita_id = @v`,
      { v: atencion.visitaId },
    );
    expect(filas.recordset).toHaveLength(1);
    expect(filas.recordset[0]).toMatchObject({
      sangrado_ml: 600,
      metodo: 'BOLSA_GRADUADA',
      tiempo_sangrado: 'MENOS_DE_2H',
      tas: 100,
      tad: 60,
      fc: 110,
      fr: null,
      sensorio: 'NORMAL',
      hemoglobina_estado: 'MENOR_DE_10',
      version_reglas: 'HPP-PARAM-2026-12-03-borrador',
    });
    expect(Number(filas.recordset[0]?.['temperatura'])).toBeCloseTo(36.7, 5);
    expect(Number(filas.recordset[0]?.['hemoglobina_g_dl'])).toBeCloseTo(9.5, 5);

    // Una medicion ya guardada con otro contenido se rechaza y la base no cambia.
    const alterada: AtencionDto = {
      ...atencion,
      eventos: [...base.eventos, { ...medicion, medicion: { ...medicion.medicion, fc: 111 } }],
    };
    if (creada.tipo !== 'creada') {
      throw new Error('Se esperaba una creacion');
    }
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(alterada, {
          clave: semilla * 10 + 14,
          usuarioId,
          instalacionId,
          versionBase: creada.version,
        }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
    const despues = await ejecutar('SELECT fc FROM dbo.mat_hpp_medicion WHERE visita_id = @v', {
      v: atencion.visitaId,
    });
    expect(despues.recordset[0]?.['fc']).toBe(110);
  });
});
