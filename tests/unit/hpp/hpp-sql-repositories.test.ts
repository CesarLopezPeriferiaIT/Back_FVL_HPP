/**
 * Pruebas de los repositorios SQL del modulo hpp con una solicitud falsa: las consultas van
 * parametrizadas, las fechas conservan su desplazamiento y las filas se mapean al dominio.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { createHppAttentionRepository } from '../../../src/infrastructure/database/hpp-attention.repository.js';
import { createHppAuditRepository } from '../../../src/infrastructure/database/hpp-audit.repository.js';
import { createHppIdempotencyRepository } from '../../../src/infrastructure/database/hpp-idempotency.repository.js';
import {
  base64ABuffer,
  bufferABase64,
  bufferAHex,
  codigoDeError,
  esBaseNoDisponible,
  esInterbloqueo,
  hexABuffer,
  numeroDeError,
} from '../../../src/infrastructure/database/hpp-sql.js';
import { huellaCanonica } from '../../../src/domain/hpp/canonical.js';
import type { Recibo } from '../../../src/domain/hpp/types.js';
import {
  atencionDePrueba,
  inicioDe,
  INSTALACION,
  USUARIO_A,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { crearSolicitudesFalsas, errorDeDriver } from '../../helpers/hpp-sql-doubles.js';

const VERSION = 'AAAAAAAAAAE=';

const reciboDePrueba = (extra: Partial<Recibo> = {}): Recibo => ({
  id: uuidDePrueba(1, 'f'),
  instalacionId: INSTALACION,
  usuarioId: USUARIO_A,
  visitaId: uuidDePrueba(1, 'b'),
  atencionId: uuidDePrueba(1, 'a'),
  huella: huellaCanonica(atencionDePrueba()),
  versionBase: null,
  versionResultado: VERSION,
  estado: 'APLICADA',
  ...extra,
});

describe('conversiones binarias', () => {
  it('la huella hexadecimal y su binario de 32 bytes son inversos', () => {
    const hex = huellaCanonica(atencionDePrueba());
    expect(hexABuffer(hex)).toHaveLength(32);
    expect(bufferAHex(hexABuffer(hex))).toBe(hex);
  });

  it('la version en base64 y su binario de 8 bytes son inversos y conservan null', () => {
    expect(base64ABuffer(VERSION)).toHaveLength(8);
    expect(bufferABase64(base64ABuffer(VERSION))).toBe(VERSION);
    expect(base64ABuffer(null)).toBeNull();
    expect(bufferABase64(null)).toBeNull();
  });
});

describe('clasificacion de errores del driver', () => {
  it('reconoce interbloqueos, esperas agotadas y bases no disponibles', () => {
    expect(esInterbloqueo(errorDeDriver({ number: 1205 }))).toBe(true);
    expect(esInterbloqueo(errorDeDriver({ number: 547 }))).toBe(false);
    expect(esBaseNoDisponible(errorDeDriver({ code: 'ETIMEOUT' }))).toBe(true);
    expect(esBaseNoDisponible(errorDeDriver({ code: 'ESOCKET' }))).toBe(true);
    expect(esBaseNoDisponible(errorDeDriver({ number: 1222 }))).toBe(true);
    expect(esBaseNoDisponible(errorDeDriver({ number: 2627 }))).toBe(false);
    expect(esBaseNoDisponible(new Error('otro'))).toBe(false);
    expect(esBaseNoDisponible('texto')).toBe(false);
  });

  it('lee el numero del error original y tolera valores que no son errores', () => {
    expect(numeroDeError({ originalError: { info: { number: 1205 } } })).toBe(1205);
    expect(numeroDeError(null)).toBeNull();
    expect(codigoDeError(null)).toBeNull();
    expect(codigoDeError({ code: 12 })).toBeNull();
  });
});

describe('repositorio de recibos', () => {
  it('busca por clave y aplicacion con parametros y mapea la fila', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas(() => [
      {
        id: uuidDePrueba(1, 'f').toUpperCase(),
        instalacion_id: INSTALACION.toUpperCase(),
        usuario_id: USUARIO_A.toUpperCase(),
        visita_id: uuidDePrueba(1, 'b').toUpperCase(),
        objeto_id: uuidDePrueba(1, 'a').toUpperCase(),
        huella: hexABuffer(huellaCanonica(atencionDePrueba())),
        version_base: null,
        version_resultado: base64ABuffer(VERSION),
        estado: 'APLICADA   ',
      },
    ]);
    const clave = "x'; DROP TABLE dbo.mat_sync_operacion;--";

    const recibo = await createHppIdempotencyRepository(solicitud).buscar(clave);

    expect(recibo).toEqual(reciboDePrueba());
    expect(consultas[0]?.parametros).toEqual({ id: clave, app: 'HPP' });
    expect(consultas[0]?.sql).not.toContain('DROP TABLE');
    expect(consultas[0]?.sql).toContain('FROM dbo.mat_sync_operacion');
  });

  it('devuelve null cuando no hay recibo', async () => {
    const { solicitud } = crearSolicitudesFalsas();
    expect(await createHppIdempotencyRepository(solicitud).buscar(uuidDePrueba(1, 'f'))).toBeNull();
  });

  it('inserta con la huella y las versiones como binarios y nada concatenado', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const recibo = reciboDePrueba({ versionBase: 'AAAAAAAAAAA=', estado: 'APLICADA' });

    await createHppIdempotencyRepository(solicitud).insertar(recibo);

    const consulta = consultas[0];
    expect(consulta?.sql).toContain('INSERT INTO dbo.mat_sync_operacion');
    expect(consulta?.sql).not.toContain(recibo.id);
    expect(consulta?.parametros['huella']).toEqual(hexABuffer(recibo.huella));
    expect(consulta?.parametros['versionBase']).toEqual(base64ABuffer('AAAAAAAAAAA='));
    expect(consulta?.parametros['versionResultado']).toEqual(base64ABuffer(VERSION));
    expect(consulta?.parametros['tipoObjeto']).toBe('HPP_ATENCION');
    expect(consulta?.parametros['app']).toBe('HPP');
    expect(consulta?.parametros['objetoId']).toBe(recibo.atencionId);
  });

  it('un conflicto se inserta sin version resultado ni visita cuando la atencion no existe', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppIdempotencyRepository(solicitud).insertar(
      reciboDePrueba({ estado: 'CONFLICTO', versionResultado: null, visitaId: null }),
    );
    expect(consultas[0]?.parametros['versionResultado']).toBeNull();
    expect(consultas[0]?.parametros['visitaId']).toBeNull();
    expect(consultas[0]?.parametros['estado']).toBe('CONFLICTO');
  });
});

describe('repositorio de atenciones', () => {
  it('lee y bloquea la atencion con UPDLOCK y HOLDLOCK, tambien cuando no existe', async () => {
    const vacia = crearSolicitudesFalsas();
    expect(await createHppAttentionRepository(vacia.solicitud).cargarBloqueando(uuidDePrueba(1, 'a'))).toBeNull();
    const texto = vacia.consultas[0]?.sql ?? '';
    expect(texto).toContain('dbo.mat_episodio AS e WITH (UPDLOCK, HOLDLOCK)');
    expect(texto).toContain('dbo.mat_visita AS v WITH (UPDLOCK, HOLDLOCK)');

    const { solicitud } = crearSolicitudesFalsas(() => [
      {
        episodio_id: uuidDePrueba(1, 'a').toUpperCase(),
        visita_id: uuidDePrueba(1, 'b').toUpperCase(),
        usuario_id: USUARIO_A.toUpperCase(),
        version_fila: base64ABuffer(VERSION),
      },
    ]);
    expect(await createHppAttentionRepository(solicitud).cargarBloqueando(uuidDePrueba(1, 'a'))).toEqual({
      episodioId: uuidDePrueba(1, 'a'),
      visitaId: uuidDePrueba(1, 'b'),
      usuarioId: USUARIO_A,
      version: VERSION,
    });
  });

  it('crea episodio y visita con las fechas como texto convertido en la base', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba({ cerrada: true, pasoActual: "P01'; DROP TABLE dbo.mat_visita;--" });

    await createHppAttentionRepository(solicitud).crear(atencion, USUARIO_A);

    expect(consultas).toHaveLength(2);
    expect(consultas[0]?.sql).toContain('INSERT INTO dbo.mat_episodio');
    expect(consultas[0]?.sql).toContain('CAST(@abiertoEn AS datetimeoffset(3))');
    expect(consultas[0]?.parametros).toMatchObject({
      episodioId: atencion.episodioId,
      app: 'HPP',
      usuarioId: USUARIO_A,
      abiertoEn: atencion.abiertoEn,
      cerradoEn: atencion.cerradoEn,
    });
    expect(consultas[1]?.sql).toContain('INSERT INTO dbo.mat_visita');
    expect(consultas[1]?.sql).not.toContain('DROP TABLE');
    expect(consultas[1]?.parametros['pasoActual']).toBe(atencion.pasoActual);
    expect(consultas[1]?.parametros['inicioEn']).toBe(atencion.abiertoEn);
  });

  it('actualiza siempre la visita para que la version avance, y solo columnas permitidas', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    await createHppAttentionRepository(solicitud).actualizar(atencionDePrueba());

    expect(consultas).toHaveLength(2);
    expect(consultas[0]?.sql).toMatch(/UPDATE dbo\.mat_episodio\s+SET cerrado_en = /);
    expect(consultas[1]?.sql).toMatch(/UPDATE dbo\.mat_visita\s+SET fin_en = .*paso_actual = @pasoActual/s);
    for (const consulta of consultas) {
      expect(consulta.sql).toContain('WHERE');
    }
  });

  it('lee estados y eventos con las fechas en ISO 8601 y los identificadores en minuscula', async () => {
    const estados = crearSolicitudesFalsas(() => [
      {
        id: uuidDePrueba(1, 'c').toUpperCase(),
        orden: 1,
        estado: 'ABIERTA',
        ocurrido_en: '2026-12-03T15:42:10.123-05:00',
        motivo: null,
        continua_atencion: null,
      },
    ]);
    expect(await createHppAttentionRepository(estados.solicitud).estadosDe(uuidDePrueba(1, 'b'))).toEqual([
      {
        id: uuidDePrueba(1, 'c'),
        orden: 1,
        estado: 'ABIERTA',
        ocurridoEn: '2026-12-03T15:42:10.123-05:00',
        motivo: null,
        continuaAtencion: null,
      },
    ]);
    expect(estados.consultas[0]?.sql).toContain('CONVERT(varchar(34), ocurrido_en, 126)');

    const eventos = crearSolicitudesFalsas(() => [
      {
        id: uuidDePrueba(1, 'd').toUpperCase(),
        clase: 'HPP_INICIO',
        sucedido_en: '2026-12-03T15:42:10.123-05:00',
        parametro_version_id: null,
        contenido_version_id: null,
        corrige_evento_id: uuidDePrueba(2, 'd').toUpperCase(),
        motivo_correccion: 'Error',
        complejidad: 'BAJA',
        nacimiento_fecha: null,
        peso_kg: null,
      },
    ]);
    const [evento] = await createHppAttentionRepository(eventos.solicitud).eventosDe(uuidDePrueba(1, 'b'));
    expect(evento).toEqual({
      id: uuidDePrueba(1, 'd'),
      clase: 'HPP_INICIO',
      sucedidoEn: '2026-12-03T15:42:10.123-05:00',
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: uuidDePrueba(2, 'd'),
      motivoCorreccion: 'Error',
      inicio: { complejidad: 'BAJA', nacimientoFecha: null, pesoKg: null },
    });
    expect(eventos.consultas[0]?.sql).toContain("e.clase IN ('HPP_INICIO', 'HPP_MEDICION', 'HPP_ACTIVACION', 'CONTACTO', 'ACTUACION')");
    expect(eventos.consultas[0]?.sql).toContain('CONVERT(char(10), i.nacimiento_fecha, 23)');
  });

  it('lee la fecha de nacimiento y el peso del detalle de inicio', async () => {
    const filas = crearSolicitudesFalsas(() => [
      {
        id: uuidDePrueba(2, 'd').toUpperCase(),
        clase: 'HPP_INICIO',
        sucedido_en: '2026-12-03T15:43:30.456-05:00',
        parametro_version_id: null,
        contenido_version_id: null,
        corrige_evento_id: uuidDePrueba(1, 'd').toUpperCase(),
        motivo_correccion: 'DATOS_INICIALES',
        complejidad: 'BAJA ',
        nacimiento_fecha: '1994-03-07',
        peso_kg: 65.5,
      },
    ]);
    const [evento] = await createHppAttentionRepository(filas.solicitud).eventosDe(uuidDePrueba(1, 'b'));
    expect(inicioDe(evento)).toEqual({ complejidad: 'BAJA', nacimientoFecha: '1994-03-07', pesoKg: 65.5 });
  });

  it('inserta la fecha de nacimiento y el peso en el detalle con parametros, sin armar texto SQL con ellos', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const atencion = atencionDePrueba();
    const [evento] = atencion.eventos;
    if (!evento) {
      throw new Error('Datos de prueba incompletos');
    }
    const conDatos = { ...evento, inicio: { ...evento.inicio, nacimientoFecha: '1994-03-07', pesoKg: 65.5 } };

    await createHppAttentionRepository(solicitud).insertarEvento(atencion.visitaId, conDatos, USUARIO_A);

    const detalle = consultas[1];
    expect(detalle?.parametros).toMatchObject({ nacimientoFecha: '1994-03-07', pesoKg: 65.5 });
    expect(detalle?.sql).toContain('CAST(@nacimientoFecha AS date)');
    expect(detalle?.sql).not.toContain('1994-03-07');
    expect(detalle?.sql).not.toContain('65.5');
  });

  it('inserta estados y eventos (cabecera y detalle) con parametros', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const repositorio = createHppAttentionRepository(solicitud);
    const atencion = atencionDePrueba();
    const [estado] = atencion.estados;
    const [evento] = atencion.eventos;
    if (!estado || !evento) {
      throw new Error('Datos de prueba incompletos');
    }

    await repositorio.insertarEstado(atencion.visitaId, estado, USUARIO_A);
    await repositorio.insertarEvento(atencion.visitaId, evento, USUARIO_A);

    expect(consultas.map((c) => /INSERT INTO (\S+)/.exec(c.sql)?.[1])).toEqual([
      'dbo.mat_estado_visita',
      'dbo.mat_evento',
      'dbo.mat_hpp_inicio',
    ]);
    expect(consultas[0]?.parametros).toMatchObject({ orden: 1, estado: 'ABIERTA', usuarioId: USUARIO_A });
    expect(consultas[1]?.parametros).toMatchObject({
      id: evento.id,
      visitaId: atencion.visitaId,
      clase: 'HPP_INICIO',
      corrigeEventoId: null,
    });
    expect(consultas[2]?.parametros).toEqual({
      eventoId: evento.id,
      clase: 'HPP_INICIO',
      complejidad: 'BAJA',
      nacimientoFecha: null,
      pesoKg: null,
    });
  });

  it('lee la version y el resumen de la visita', async () => {
    const version = crearSolicitudesFalsas(() => [{ version_fila: base64ABuffer(VERSION) }]);
    expect(await createHppAttentionRepository(version.solicitud).versionDe(uuidDePrueba(1, 'b'))).toBe(VERSION);

    const resumen = crearSolicitudesFalsas(() => [{ eventos: 3, estados: 2, cerrada: 1 }]);
    expect(await createHppAttentionRepository(resumen.solicitud).resumenDe(uuidDePrueba(1, 'b'))).toEqual({
      eventos: 3,
      estados: 2,
      cerrada: true,
    });
    const abierta = crearSolicitudesFalsas(() => [{ eventos: 1, estados: 1, cerrada: 0 }]);
    expect((await createHppAttentionRepository(abierta.solicitud).resumenDe(uuidDePrueba(1, 'b'))).cerrada).toBe(false);
  });

  it('falla de forma explicita si la visita no devuelve version ni resumen', async () => {
    const { solicitud } = crearSolicitudesFalsas();
    const repositorio = createHppAttentionRepository(solicitud);
    await expect(repositorio.versionDe(uuidDePrueba(1, 'b'))).rejects.toThrow('version de la visita');
    await expect(repositorio.resumenDe(uuidDePrueba(1, 'b'))).rejects.toThrow('resumen de la visita');
  });
});

describe('repositorio de auditoria', () => {
  const registro = {
    id: uuidDePrueba(1, '9'),
    eventoId: uuidDePrueba(2, 'd'),
    campo: 'PESO_KG' as const,
    valorAnterior: '65.5',
    valorNuevo: '70.0',
    ocurridoEn: '2026-12-03T15:50:30.456-05:00',
  };

  it('lee los registros de la visita con la fecha con desplazamiento y los identificadores en minuscula', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas(() => [
      {
        id: registro.id.toUpperCase(),
        evento_id: registro.eventoId.toUpperCase(),
        campo: 'PESO_KG',
        valor_anterior: '65.5',
        valor_nuevo: '70.0',
        ocurrido_en: registro.ocurridoEn,
      },
    ]);

    const filas = await createHppAuditRepository(solicitud).deLaVisita(uuidDePrueba(1, 'b'));

    expect(filas).toEqual([registro]);
    expect(consultas[0]?.sql).toContain('FROM dbo.mat_hpp_auditoria_dato');
    expect(consultas[0]?.sql).toContain('CONVERT(varchar(34), ocurrido_en, 126)');
    expect(consultas[0]?.parametros).toEqual({ visitaId: uuidDePrueba(1, 'b') });
  });

  it('inserta con parametros; la hora de recepcion la pone la base y los valores no van en el texto SQL', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();

    await createHppAuditRepository(solicitud).insertar(uuidDePrueba(1, 'b'), registro, USUARIO_A);

    expect(consultas).toHaveLength(1);
    expect(consultas[0]?.parametros).toEqual({
      id: registro.id,
      visitaId: uuidDePrueba(1, 'b'),
      eventoId: registro.eventoId,
      usuarioId: USUARIO_A,
      campo: 'PESO_KG',
      valorAnterior: '65.5',
      valorNuevo: '70.0',
      ocurridoEn: registro.ocurridoEn,
    });
    const texto = consultas[0]?.sql ?? '';
    expect(texto).toContain('INSERT INTO dbo.mat_hpp_auditoria_dato');
    expect(texto).not.toContain('recibido_en');
    expect(texto).not.toContain('65.5');
    expect(texto).toContain('CAST(@ocurridoEn AS datetimeoffset(3))');
  });

  it('solo lee e inserta: ninguna consulta del repositorio actualiza ni borra', async () => {
    const { solicitud, consultas } = crearSolicitudesFalsas();
    const repositorio = createHppAuditRepository(solicitud);

    await repositorio.deLaVisita(uuidDePrueba(1, 'b'));
    await repositorio.insertar(uuidDePrueba(1, 'b'), registro, USUARIO_A);

    for (const consulta of consultas) {
      expect(consulta.sql).not.toMatch(/\b(UPDATE|DELETE|MERGE|TRUNCATE|DROP|ALTER)\b/i);
    }
  });
});
