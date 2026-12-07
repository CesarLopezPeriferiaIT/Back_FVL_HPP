/**
 * Atencion HPP sobre SQL Server: episodio, visita, estados y eventos con el detalle de su clase
 * (inicio en mat_hpp_inicio, medicion en mat_hpp_medicion, activacion en mat_hpp_activacion y su
 * lider en la fila `LIDER` de mat_hpp_equipo, contacto con el Hospital Padrino en mat_contacto, pasos A-B-C y
 * medicamentos en mat_actuacion).
 *
 * Las fechas viajan como texto ISO 8601 y se convierten en la base con `CAST(... AS
 * datetimeoffset(3))`, que conserva el desplazamiento horario enviado por la app; al leer se
 * devuelven con `CONVERT(..., 126)`. La version de la atencion es la `version_fila` de la visita.
 * La lectura que bloquea (`UPDLOCK, HOLDLOCK`) sirve tambien para la atencion que aun no existe:
 * el bloqueo de rango hace esperar a un segundo envio que intente crear la misma.
 *
 * @author Jorge Vidal Orozco
 * @version 1.6.0
 */
import sql from 'mssql';
import type { AtencionesHpp } from '../../domain/hpp/ports.js';
import { CAUSAS_4T, DOMINIO_CAUSAS_4T } from '../../domain/hpp/types.js';
import type {
  Causa4T,
  CodigoActuacion,
  Complejidad,
  DominioActuacion,
  EstadoDto,
  EstadoHemoglobina,
  EstadoVisita,
  EventoDto,
  LlenadoCapilar,
  MetodoMedicion,
  MotivoContacto,
  Perfusion,
  Sensorio,
  TiempoSangrado,
  ViaActuacion,
} from '../../domain/hpp/types.js';
import {
  APP_HPP,
  bufferABase64,
  uuidEnMinuscula,
  type FabricaDeSolicitudes,
} from './hpp-sql.js';

interface FilaCarga {
  episodio_id: string;
  visita_id: string;
  usuario_id: string;
  version_fila: Buffer;
}

interface FilaEstado {
  id: string;
  orden: number;
  estado: string;
  ocurrido_en: string;
  motivo: string | null;
  continua_atencion: boolean | null;
}

interface FilaEvento {
  id: string;
  clase: string;
  sucedido_en: string;
  parametro_version_id: string | null;
  contenido_version_id: string | null;
  corrige_evento_id: string | null;
  motivo_correccion: string | null;
  // Detalle de inicio (nulo en una medicion).
  complejidad: string | null;
  nacimiento_fecha: string | null;
  peso_kg: number | null;
  // Detalle de medicion (nulo en un inicio).
  sangrado_ml: number | null;
  metodo: string | null;
  tiempo_sangrado: string | null;
  tono_anormal: boolean | null;
  tas: number | null;
  tad: number | null;
  fc: number | null;
  temperatura: number | null;
  sensorio: string | null;
  perfusion: string | null;
  llenado_capilar: string | null;
  hemoglobina_estado: string | null;
  hemoglobina_g_dl: number | null;
  colapso_coagulopatia: boolean | null;
  version_reglas: string | null;
  // Detalle de activacion (nulo en las otras clases): el lider es nulo si no se escribio.
  equipo_definido: boolean | null;
  lider: string | null;
  // Detalle de contacto (nulo en las otras clases): codigo del motivo.
  contacto_motivo: string | null;
  // Detalle de actuacion (nulo en las otras clases): codigo, si se realizo, via y numero de dosis.
  actuacion_dominio: string | null;
  actuacion_codigo: string | null;
  actuacion_realizada: boolean | null;
  actuacion_via: string | null;
  actuacion_dosis_ordinal: number | null;
  // Las cuatro causas 4T con su respuesta («TONO:1,TRAUMA:0,...»); nulo si el evento no es una seleccion.
  actuacion_causas: string | null;
}

interface FilaVersion {
  version_fila: Buffer;
}

interface FilaResumen {
  eventos: number;
  estados: number;
  cerrada: number;
}

const opcionalEnMinuscula = (valor: string | null): string | null =>
  valor === null ? null : uuidEnMinuscula(valor);

const aEstado = (fila: FilaEstado): EstadoDto => ({
  id: uuidEnMinuscula(fila.id),
  orden: fila.orden,
  estado: fila.estado.trim() as EstadoVisita,
  ocurridoEn: fila.ocurrido_en,
  motivo: fila.motivo,
  continuaAtencion: fila.continua_atencion,
});

/** Valor que la base garantiza (columna NOT NULL de la clase): si falta, la fila esta corrupta. */
const requerido = <T>(valor: T | null, columna: string): T => {
  if (valor === null) {
    throw new Error(`La fila del evento no tiene ${columna}.`);
  }
  return valor;
};

// Las causas 4T de una seleccion («TONO:1,TRAUMA:0,TEJIDO:1,TROMBINA:0»): las marcadas, en el orden del
// catalogo. Un evento sin filas de seleccion (el «Hecho» del paso D o cualquier otra actuacion) no tiene causas.
const causasDeFila = (valor: string | null): Causa4T[] | null =>
  valor === null
    ? null
    : CAUSAS_4T.filter((causa) => valor.split(',').includes(`${causa}:1`));

const opcionalNumero = (valor: number | null): number | null =>
  valor === null ? null : Number(valor);

const opcionalTexto = <T extends string>(valor: string | null): T | null =>
  valor === null ? null : (valor.trim() as T);

const aEvento = (fila: FilaEvento): EventoDto => {
  const comunes = {
    id: uuidEnMinuscula(fila.id),
    sucedidoEn: fila.sucedido_en,
    parametroVersionId: opcionalEnMinuscula(fila.parametro_version_id),
    contenidoVersionId: opcionalEnMinuscula(fila.contenido_version_id),
    corrigeEventoId: opcionalEnMinuscula(fila.corrige_evento_id),
    motivoCorreccion: fila.motivo_correccion,
  };
  if (fila.clase.trim() === 'HPP_MEDICION') {
    return {
      ...comunes,
      clase: 'HPP_MEDICION',
      medicion: {
        sangradoMl: requerido(fila.sangrado_ml, 'sangrado_ml'),
        metodo: opcionalTexto<MetodoMedicion>(fila.metodo),
        tiempoSangrado: requerido(
          opcionalTexto<TiempoSangrado>(fila.tiempo_sangrado),
          'tiempo_sangrado',
        ),
        tonoAnormal: fila.tono_anormal,
        tas: requerido(fila.tas, 'tas'),
        tad: requerido(fila.tad, 'tad'),
        fc: requerido(fila.fc, 'fc'),
        temperaturaC: opcionalNumero(fila.temperatura),
        sensorio: opcionalTexto<Sensorio>(fila.sensorio),
        perfusion: opcionalTexto<Perfusion>(fila.perfusion),
        llenadoCapilar: opcionalTexto<LlenadoCapilar>(fila.llenado_capilar),
        hemoglobinaEstado: opcionalTexto<EstadoHemoglobina>(fila.hemoglobina_estado),
        hemoglobinaGdl: opcionalNumero(fila.hemoglobina_g_dl),
        colapsoCoagulopatia: fila.colapso_coagulopatia,
        versionReglas: requerido(fila.version_reglas, 'version_reglas').trim(),
      },
    };
  }
  if (fila.clase.trim() === 'HPP_ACTIVACION') {
    return {
      ...comunes,
      clase: 'HPP_ACTIVACION',
      activacion: {
        equipoDefinido: requerido(fila.equipo_definido, 'equipo_definido'),
        lider: fila.lider === null ? null : fila.lider.trim(),
      },
    };
  }
  if (fila.clase.trim() === 'CONTACTO') {
    return {
      ...comunes,
      clase: 'CONTACTO',
      contacto: {
        motivo: requerido(opcionalTexto<MotivoContacto>(fila.contacto_motivo), 'motivo'),
      },
    };
  }
  if (fila.clase.trim() === 'ACTUACION') {
    return {
      ...comunes,
      clase: 'ACTUACION',
      actuacion: {
        dominio: requerido(opcionalTexto<DominioActuacion>(fila.actuacion_dominio), 'dominio'),
        codigo: requerido(opcionalTexto<CodigoActuacion>(fila.actuacion_codigo), 'codigo'),
        realizada: requerido(fila.actuacion_realizada, 'realizada'),
        via: opcionalTexto<ViaActuacion>(fila.actuacion_via),
        dosisOrdinal: opcionalNumero(fila.actuacion_dosis_ordinal),
        causas: causasDeFila(fila.actuacion_causas),
      },
    };
  }
  return {
    ...comunes,
    clase: 'HPP_INICIO',
    inicio: {
      complejidad: requerido(opcionalTexto<Complejidad>(fila.complejidad), 'complejidad'),
      nacimientoFecha: fila.nacimiento_fecha,
      pesoKg: opcionalNumero(fila.peso_kg),
    },
  };
};

const primeraFila = <T>(filas: readonly T[], descripcion: string): T => {
  const fila = filas[0];
  if (!fila) {
    throw new Error(`La consulta no devolvio ${descripcion}.`);
  }
  return fila;
};

/** Crea el repositorio de atenciones sobre la transaccion que entrega la fabrica de solicitudes. */
export const createHppAttentionRepository = (solicitud: FabricaDeSolicitudes): AtencionesHpp => ({
  cargarBloqueando: async (episodioId) => {
    const resultado = await solicitud()
      .input('episodioId', sql.UniqueIdentifier, episodioId)
      .input('app', sql.Char(3), APP_HPP)
      .query<FilaCarga>(
        `SELECT e.id AS episodio_id, v.id AS visita_id, e.usuario_id, v.version_fila
         FROM dbo.mat_episodio AS e WITH (UPDLOCK, HOLDLOCK)
         JOIN dbo.mat_visita AS v WITH (UPDLOCK, HOLDLOCK)
           ON v.episodio_id = e.id AND v.app = e.app
         WHERE e.id = @episodioId AND e.app = @app`,
      );
    const fila = resultado.recordset[0];
    if (!fila) {
      return null;
    }
    return {
      episodioId: uuidEnMinuscula(fila.episodio_id),
      visitaId: uuidEnMinuscula(fila.visita_id),
      usuarioId: uuidEnMinuscula(fila.usuario_id),
      version: bufferABase64(fila.version_fila) ?? '',
    };
  },

  crear: async (atencion, usuarioId) => {
    await solicitud()
      .input('episodioId', sql.UniqueIdentifier, atencion.episodioId)
      .input('app', sql.Char(3), APP_HPP)
      .input('usuarioId', sql.UniqueIdentifier, usuarioId)
      .input('abiertoEn', sql.VarChar(40), atencion.abiertoEn)
      .input('cerradoEn', sql.VarChar(40), atencion.cerradoEn)
      .query(
        `INSERT INTO dbo.mat_episodio (id, app, usuario_id, abierto_en, cerrado_en)
         VALUES (@episodioId, @app, @usuarioId, CAST(@abiertoEn AS datetimeoffset(3)),
                 CAST(@cerradoEn AS datetimeoffset(3)))`,
      );
    await solicitud()
      .input('visitaId', sql.UniqueIdentifier, atencion.visitaId)
      .input('episodioId', sql.UniqueIdentifier, atencion.episodioId)
      .input('app', sql.Char(3), APP_HPP)
      .input('usuarioId', sql.UniqueIdentifier, usuarioId)
      .input('inicioEn', sql.VarChar(40), atencion.abiertoEn)
      .input('finEn', sql.VarChar(40), atencion.cerradoEn)
      .input('pasoActual', sql.VarChar(40), atencion.pasoActual)
      .query(
        `INSERT INTO dbo.mat_visita (id, episodio_id, app, usuario_id, inicio_en, fin_en, paso_actual)
         VALUES (@visitaId, @episodioId, @app, @usuarioId, CAST(@inicioEn AS datetimeoffset(3)),
                 CAST(@finEn AS datetimeoffset(3)), @pasoActual)`,
      );
  },

  actualizar: async (atencion) => {
    await solicitud()
      .input('episodioId', sql.UniqueIdentifier, atencion.episodioId)
      .input('app', sql.Char(3), APP_HPP)
      .input('cerradoEn', sql.VarChar(40), atencion.cerradoEn)
      .query(
        `UPDATE dbo.mat_episodio
         SET cerrado_en = CAST(@cerradoEn AS datetimeoffset(3))
         WHERE id = @episodioId AND app = @app`,
      );
    // Cada PUT aplicado actualiza la visita aunque nada cambie: asi la version siempre avanza.
    await solicitud()
      .input('visitaId', sql.UniqueIdentifier, atencion.visitaId)
      .input('app', sql.Char(3), APP_HPP)
      .input('finEn', sql.VarChar(40), atencion.cerradoEn)
      .input('pasoActual', sql.VarChar(40), atencion.pasoActual)
      .query(
        `UPDATE dbo.mat_visita
         SET fin_en = CAST(@finEn AS datetimeoffset(3)), paso_actual = @pasoActual
         WHERE id = @visitaId AND app = @app`,
      );
  },

  estadosDe: async (visitaId) => {
    const resultado = await solicitud()
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .query<FilaEstado>(
        `SELECT id, orden, estado, CONVERT(varchar(34), ocurrido_en, 126) AS ocurrido_en, motivo,
                continua_atencion
         FROM dbo.mat_estado_visita
         WHERE visita_id = @visitaId
         ORDER BY orden`,
      );
    return resultado.recordset.map(aEstado);
  },

  eventosDe: async (visitaId) => {
    const resultado = await solicitud()
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .query<FilaEvento>(
        `SELECT e.id, e.clase, CONVERT(varchar(34), e.sucedido_en, 126) AS sucedido_en,
                e.parametro_version_id, e.contenido_version_id, e.corrige_evento_id,
                e.motivo_correccion,
                i.complejidad, CONVERT(char(10), i.nacimiento_fecha, 23) AS nacimiento_fecha,
                i.peso_kg,
                m.sangrado_ml, m.metodo, m.tiempo_sangrado, m.tono_anormal, m.tas, m.tad, m.fc,
                m.temperatura, m.sensorio, m.perfusion, m.llenado_capilar, m.hemoglobina_estado,
                m.hemoglobina_g_dl, m.colapso_coagulopatia, m.version_reglas,
                a.equipo_definido, q.identificacion_local AS lider, c.motivo AS contacto_motivo,
                t.dominio AS actuacion_dominio, t.codigo AS actuacion_codigo,
                t.realizada AS actuacion_realizada, t.via AS actuacion_via,
                t.dosis_ordinal AS actuacion_dosis_ordinal,
                (SELECT STRING_AGG(CONCAT(s.opcion_codigo, ':', CAST(s.respuesta AS int)), ',')
                   FROM dbo.mat_seleccion AS s
                  WHERE s.evento_id = e.id AND s.dominio = 'HPP_4T') AS actuacion_causas
         FROM dbo.mat_evento AS e
         LEFT JOIN dbo.mat_hpp_inicio AS i ON i.evento_id = e.id
         LEFT JOIN dbo.mat_hpp_medicion AS m ON m.evento_id = e.id
         LEFT JOIN dbo.mat_hpp_activacion AS a ON a.evento_id = e.id
         LEFT JOIN dbo.mat_hpp_equipo AS q ON q.activacion_id = e.id AND q.posicion = 'LIDER'
         LEFT JOIN dbo.mat_contacto AS c ON c.evento_id = e.id
         LEFT JOIN dbo.mat_actuacion AS t ON t.evento_id = e.id
         WHERE e.visita_id = @visitaId
           AND e.clase IN ('HPP_INICIO', 'HPP_MEDICION', 'HPP_ACTIVACION', 'CONTACTO', 'ACTUACION')
         ORDER BY e.sucedido_en, e.id`,
      );
    return resultado.recordset.map(aEvento);
  },

  insertarEstado: async (visitaId, estado, usuarioId) => {
    await solicitud()
      .input('id', sql.UniqueIdentifier, estado.id)
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .input('orden', sql.Int, estado.orden)
      .input('estado', sql.VarChar(40), estado.estado)
      .input('ocurridoEn', sql.VarChar(40), estado.ocurridoEn)
      .input('usuarioId', sql.UniqueIdentifier, usuarioId)
      .input('motivo', sql.NVarChar(350), estado.motivo)
      .input('continuaAtencion', sql.Bit, estado.continuaAtencion)
      .query(
        `INSERT INTO dbo.mat_estado_visita
           (id, visita_id, orden, estado, ocurrido_en, usuario_id, motivo, continua_atencion)
         VALUES
           (@id, @visitaId, @orden, @estado, CAST(@ocurridoEn AS datetimeoffset(3)), @usuarioId,
            @motivo, @continuaAtencion)`,
      );
  },

  insertarEvento: async (visitaId, evento, usuarioId) => {
    await solicitud()
      .input('id', sql.UniqueIdentifier, evento.id)
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .input('app', sql.Char(3), APP_HPP)
      .input('clase', sql.VarChar(40), evento.clase)
      .input('sucedidoEn', sql.VarChar(40), evento.sucedidoEn)
      .input('usuarioId', sql.UniqueIdentifier, usuarioId)
      .input('parametroVersionId', sql.UniqueIdentifier, evento.parametroVersionId)
      .input('contenidoVersionId', sql.UniqueIdentifier, evento.contenidoVersionId)
      .input('corrigeEventoId', sql.UniqueIdentifier, evento.corrigeEventoId)
      .input('motivoCorreccion', sql.NVarChar(250), evento.motivoCorreccion)
      .query(
        `INSERT INTO dbo.mat_evento
           (id, visita_id, app, clase, sucedido_en, usuario_id, parametro_version_id,
            contenido_version_id, corrige_evento_id, motivo_correccion)
         VALUES
           (@id, @visitaId, @app, @clase, CAST(@sucedidoEn AS datetimeoffset(3)), @usuarioId,
            @parametroVersionId, @contenidoVersionId, @corrigeEventoId, @motivoCorreccion)`,
      );
    if (evento.clase === 'HPP_MEDICION') {
      const { medicion } = evento;
      await solicitud()
        .input('eventoId', sql.UniqueIdentifier, evento.id)
        .input('visitaId', sql.UniqueIdentifier, visitaId)
        .input('clase', sql.VarChar(40), evento.clase)
        .input('sangradoMl', sql.Int, medicion.sangradoMl)
        .input('metodo', sql.VarChar(40), medicion.metodo)
        .input('tiempoSangrado', sql.VarChar(40), medicion.tiempoSangrado)
        .input('tonoAnormal', sql.Bit, medicion.tonoAnormal)
        .input('tas', sql.SmallInt, medicion.tas)
        .input('tad', sql.SmallInt, medicion.tad)
        .input('fc', sql.SmallInt, medicion.fc)
        .input('temperatura', sql.Decimal(5, 2), medicion.temperaturaC)
        .input('sensorio', sql.VarChar(40), medicion.sensorio)
        .input('perfusion', sql.VarChar(40), medicion.perfusion)
        .input('llenadoCapilar', sql.VarChar(40), medicion.llenadoCapilar)
        .input('hemoglobinaEstado', sql.VarChar(40), medicion.hemoglobinaEstado)
        .input('hemoglobinaGdl', sql.Decimal(6, 2), medicion.hemoglobinaGdl)
        .input('colapsoCoagulopatia', sql.Bit, medicion.colapsoCoagulopatia)
        .input('versionReglas', sql.VarChar(60), medicion.versionReglas)
        .query(
          `INSERT INTO dbo.mat_hpp_medicion
             (evento_id, clase, visita_id, sangrado_ml, metodo, tiempo_sangrado, tono_anormal, tas,
              tad, fc, temperatura, sensorio, perfusion, llenado_capilar, hemoglobina_estado,
              hemoglobina_g_dl, colapso_coagulopatia, version_reglas)
           VALUES
             (@eventoId, @clase, @visitaId, @sangradoMl, @metodo, @tiempoSangrado, @tonoAnormal,
              @tas, @tad, @fc, @temperatura, @sensorio, @perfusion, @llenadoCapilar,
              @hemoglobinaEstado, @hemoglobinaGdl, @colapsoCoagulopatia, @versionReglas)`,
        );
      return;
    }
    if (evento.clase === 'HPP_ACTIVACION') {
      const { activacion } = evento;
      await solicitud()
        .input('eventoId', sql.UniqueIdentifier, evento.id)
        .input('visitaId', sql.UniqueIdentifier, visitaId)
        .input('clase', sql.VarChar(40), evento.clase)
        .input('equipoDefinido', sql.Bit, activacion.equipoDefinido)
        .query(
          `INSERT INTO dbo.mat_hpp_activacion (evento_id, clase, visita_id, equipo_definido)
           VALUES (@eventoId, @clase, @visitaId, @equipoDefinido)`,
        );
      // El lider es una fila de mat_hpp_equipo con su texto libre (`identificacion_local`); la hora
      // de asignacion es la del evento. Sin texto no hay fila.
      if (activacion.lider !== null) {
        await solicitud()
          .input('eventoId', sql.UniqueIdentifier, evento.id)
          .input('lider', sql.NVarChar(120), activacion.lider)
          .input('asignadaEn', sql.VarChar(40), evento.sucedidoEn)
          .query(
            `INSERT INTO dbo.mat_hpp_equipo (activacion_id, posicion, identificacion_local, asignada_en)
             VALUES (@eventoId, 'LIDER', @lider, CAST(@asignadaEn AS datetimeoffset(3)))`,
          );
      }
      return;
    }
    if (evento.clase === 'CONTACTO') {
      // El motivo es el codigo del aviso; `realizado` es siempre verdadero: solo se registra lo hecho.
      await solicitud()
        .input('eventoId', sql.UniqueIdentifier, evento.id)
        .input('clase', sql.VarChar(40), evento.clase)
        .input('motivo', sql.NVarChar(250), evento.contacto.motivo)
        .query(
          `INSERT INTO dbo.mat_contacto (evento_id, clase, motivo, realizado)
           VALUES (@eventoId, @clase, @motivo, 1)`,
        );
      return;
    }
    if (evento.clase === 'ACTUACION') {
      // Sin dosis ni unidad: la dosis es la del protocolo y la app no la envia (D14-05). `app` es la de la visita.
      const { actuacion } = evento;
      await solicitud()
        .input('eventoId', sql.UniqueIdentifier, evento.id)
        .input('clase', sql.VarChar(40), evento.clase)
        .input('dominio', sql.VarChar(40), actuacion.dominio)
        .input('codigo', sql.VarChar(40), actuacion.codigo)
        .input('realizada', sql.Bit, actuacion.realizada)
        .input('via', sql.NVarChar(40), actuacion.via)
        .input('app', sql.Char(3), APP_HPP)
        .input('dosisOrdinal', sql.SmallInt, actuacion.dosisOrdinal)
        .query(
          `INSERT INTO dbo.mat_actuacion
             (evento_id, clase, dominio, codigo, realizada, via, app, dosis_ordinal)
           VALUES (@eventoId, @clase, @dominio, @codigo, @realizada, @via, @app, @dosisOrdinal)`,
        );
      // Una seleccion de causas 4T guarda las cuatro opciones con su respuesta (1 marcada, 0 no): asi una
      // seleccion vacia se distingue del «Hecho» del paso D, que no tiene filas.
      if (actuacion.causas !== null) {
        for (const causa of CAUSAS_4T) {
          await solicitud()
            .input('eventoId', sql.UniqueIdentifier, evento.id)
            .input('clase', sql.VarChar(40), evento.clase)
            .input('dominio', sql.VarChar(40), DOMINIO_CAUSAS_4T)
            .input('opcion', sql.VarChar(40), causa)
            .input('respuesta', sql.Bit, actuacion.causas.includes(causa))
            .input('app', sql.Char(3), APP_HPP)
            .query(
              `INSERT INTO dbo.mat_seleccion (evento_id, dominio, opcion_codigo, respuesta, clase, app)
               VALUES (@eventoId, @dominio, @opcion, @respuesta, @clase, @app)`,
            );
        }
      }
      return;
    }
    await solicitud()
      .input('eventoId', sql.UniqueIdentifier, evento.id)
      .input('clase', sql.VarChar(40), evento.clase)
      .input('complejidad', sql.VarChar(40), evento.inicio.complejidad)
      .input('nacimientoFecha', sql.VarChar(10), evento.inicio.nacimientoFecha)
      .input('pesoKg', sql.Decimal(12, 3), evento.inicio.pesoKg)
      .query(
        `INSERT INTO dbo.mat_hpp_inicio (evento_id, clase, complejidad, nacimiento_fecha, peso_kg)
         VALUES (@eventoId, @clase, @complejidad, CAST(@nacimientoFecha AS date), @pesoKg)`,
      );
  },

  versionDe: async (visitaId) => {
    const resultado = await solicitud()
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .query<FilaVersion>(`SELECT version_fila FROM dbo.mat_visita WHERE id = @visitaId`);
    const fila = primeraFila(resultado.recordset, 'la version de la visita');
    return bufferABase64(fila.version_fila) ?? '';
  },

  resumenDe: async (visitaId) => {
    const resultado = await solicitud()
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .query<FilaResumen>(
        `SELECT (SELECT COUNT(*) FROM dbo.mat_evento WHERE visita_id = @visitaId) AS eventos,
                (SELECT COUNT(*) FROM dbo.mat_estado_visita WHERE visita_id = @visitaId) AS estados,
                CASE WHEN v.fin_en IS NULL THEN 0 ELSE 1 END AS cerrada
         FROM dbo.mat_visita AS v
         WHERE v.id = @visitaId`,
      );
    const fila = primeraFila(resultado.recordset, 'el resumen de la visita');
    return { eventos: fila.eventos, estados: fila.estados, cerrada: fila.cerrada === 1 };
  },
});
