/**
 * Recibos de sincronizacion de la atencion HPP (dbo.mat_sync_operacion).
 *
 * El recibo guarda la huella del cuerpo y la version resultante: es lo que hace idempotente el
 * envio. Todas las consultas van parametrizadas; la huella y las versiones viajan como binarios.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import sql from 'mssql';
import type { RecibosHpp } from '../../domain/hpp/ports.js';
import type { EstadoRecibo, Recibo } from '../../domain/hpp/types.js';
import {
  APP_HPP,
  TIPO_OBJETO_ATENCION,
  base64ABuffer,
  bufferABase64,
  bufferAHex,
  hexABuffer,
  uuidEnMinuscula,
  type FabricaDeSolicitudes,
} from './hpp-sql.js';

interface FilaRecibo {
  id: string;
  instalacion_id: string;
  usuario_id: string;
  visita_id: string | null;
  objeto_id: string;
  huella: Buffer;
  version_base: Buffer | null;
  version_resultado: Buffer | null;
  estado: string;
}

const aRecibo = (fila: FilaRecibo): Recibo => ({
  id: uuidEnMinuscula(fila.id),
  instalacionId: uuidEnMinuscula(fila.instalacion_id),
  usuarioId: uuidEnMinuscula(fila.usuario_id),
  visitaId: fila.visita_id === null ? null : uuidEnMinuscula(fila.visita_id),
  atencionId: uuidEnMinuscula(fila.objeto_id),
  huella: bufferAHex(fila.huella),
  versionBase: bufferABase64(fila.version_base),
  versionResultado: bufferABase64(fila.version_resultado),
  estado: fila.estado.trim() as EstadoRecibo,
});

/** Crea el repositorio de recibos sobre la transaccion que entrega la fabrica de solicitudes. */
export const createHppIdempotencyRepository = (solicitud: FabricaDeSolicitudes): RecibosHpp => ({
  buscar: async (id) => {
    const resultado = await solicitud()
      .input('id', sql.UniqueIdentifier, id)
      .input('app', sql.Char(3), APP_HPP)
      .query<FilaRecibo>(
        `SELECT TOP (1) id, instalacion_id, usuario_id, visita_id, objeto_id, huella,
                version_base, version_resultado, estado
         FROM dbo.mat_sync_operacion
         WHERE id = @id AND app = @app`,
      );
    const fila = resultado.recordset[0];
    return fila ? aRecibo(fila) : null;
  },

  insertar: async (recibo) => {
    await solicitud()
      .input('id', sql.UniqueIdentifier, recibo.id)
      .input('instalacionId', sql.UniqueIdentifier, recibo.instalacionId)
      .input('usuarioId', sql.UniqueIdentifier, recibo.usuarioId)
      .input('app', sql.Char(3), APP_HPP)
      .input('visitaId', sql.UniqueIdentifier, recibo.visitaId)
      .input('objetoId', sql.UniqueIdentifier, recibo.atencionId)
      .input('tipoObjeto', sql.VarChar(40), TIPO_OBJETO_ATENCION)
      .input('huella', sql.Binary(), hexABuffer(recibo.huella))
      .input('versionBase', sql.Binary(), base64ABuffer(recibo.versionBase))
      .input('versionResultado', sql.Binary(), base64ABuffer(recibo.versionResultado))
      .input('estado', sql.VarChar(40), recibo.estado)
      .query(
        `INSERT INTO dbo.mat_sync_operacion
           (id, instalacion_id, usuario_id, app, visita_id, objeto_id, tipo_objeto, huella,
            version_base, version_resultado, estado)
         VALUES
           (@id, @instalacionId, @usuarioId, @app, @visitaId, @objetoId, @tipoObjeto, @huella,
            @versionBase, @versionResultado, @estado)`,
      );
  },
});
