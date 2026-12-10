/**
 * Atencion HPP sobre SQL Server: episodio, visita, estados y eventos con el detalle de su clase
 * (inicio en mat_hpp_inicio y medicion en mat_hpp_medicion).
 *
 * Las fechas viajan como texto ISO 8601 y se convierten en la base con `CAST(... AS
 * datetimeoffset(3))`, que conserva el desplazamiento horario enviado por la app; al leer se
 * devuelven con `CONVERT(..., 126)`. La version de la atencion es la `version_fila` de la visita.
 * La lectura que bloquea (`UPDLOCK, HOLDLOCK`) sirve tambien para la atencion que aun no existe:
 * el bloqueo de rango hace esperar a un segundo envio que intente crear la misma.
 *
 * @author Jorge Vidal Orozco
 * @version 1.2.0
 */
import sql from 'mssql';
import type { AtencionesHpp } from '../../domain/hpp/ports.js';
import type {
  Complejidad,
  EstadoDto,
  EstadoHemoglobina,
  EstadoVisita,
  EventoDto,
  LlenadoCapilar,
  MetodoMedicion,
  Perfusion,
  Sensorio,
  TiempoSangrado,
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
                m.hemoglobina_g_dl, m.colapso_coagulopatia, m.version_reglas
         FROM dbo.mat_evento AS e
         LEFT JOIN dbo.mat_hpp_inicio AS i ON i.evento_id = e.id
         LEFT JOIN dbo.mat_hpp_medicion AS m ON m.evento_id = e.id
         WHERE e.visita_id = @visitaId
           AND e.clase IN ('HPP_INICIO', 'HPP_MEDICION')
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
