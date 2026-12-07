/**
 * Auditoria de cambios de datos criticos de la atencion HPP (dbo.mat_hpp_auditoria_dato).
 *
 * Solo se lee y se agrega: el servicio no tiene permiso de UPDATE ni de DELETE sobre la tabla y este
 * repositorio no ofrece ninguna operacion que los necesite. La hora de recepcion la pone la base
 * (`sysutcdatetime()`), no el telefono. Los valores auditados no se escriben en ningun registro.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import sql from 'mssql';
import type { AuditoriasHpp } from '../../domain/hpp/ports.js';
import type { AuditoriaDto, CampoAuditoria } from '../../domain/hpp/types.js';
import { uuidEnMinuscula, type FabricaDeSolicitudes } from './hpp-sql.js';

interface FilaAuditoria {
  id: string;
  evento_id: string;
  campo: string;
  valor_anterior: string | null;
  valor_nuevo: string | null;
  ocurrido_en: string;
}

const aAuditoria = (fila: FilaAuditoria): AuditoriaDto => ({
  id: uuidEnMinuscula(fila.id),
  eventoId: uuidEnMinuscula(fila.evento_id),
  campo: fila.campo.trim() as CampoAuditoria,
  valorAnterior: fila.valor_anterior,
  valorNuevo: fila.valor_nuevo,
  ocurridoEn: fila.ocurrido_en,
});

/** Crea el repositorio de auditoria sobre la transaccion que entrega la fabrica de solicitudes. */
export const createHppAuditRepository = (solicitud: FabricaDeSolicitudes): AuditoriasHpp => ({
  deLaVisita: async (visitaId) => {
    const resultado = await solicitud()
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .query<FilaAuditoria>(
        `SELECT id, evento_id, campo, valor_anterior, valor_nuevo,
                CONVERT(varchar(34), ocurrido_en, 126) AS ocurrido_en
         FROM dbo.mat_hpp_auditoria_dato
         WHERE visita_id = @visitaId
         ORDER BY ocurrido_en, id`,
      );
    return resultado.recordset.map(aAuditoria);
  },

  insertar: async (visitaId, auditoria, usuarioId) => {
    await solicitud()
      .input('id', sql.UniqueIdentifier, auditoria.id)
      .input('visitaId', sql.UniqueIdentifier, visitaId)
      .input('eventoId', sql.UniqueIdentifier, auditoria.eventoId)
      .input('usuarioId', sql.UniqueIdentifier, usuarioId)
      .input('campo', sql.VarChar(40), auditoria.campo)
      .input('valorAnterior', sql.VarChar(40), auditoria.valorAnterior)
      .input('valorNuevo', sql.VarChar(40), auditoria.valorNuevo)
      .input('ocurridoEn', sql.VarChar(40), auditoria.ocurridoEn)
      .query(
        `INSERT INTO dbo.mat_hpp_auditoria_dato
           (id, visita_id, evento_id, usuario_id, campo, valor_anterior, valor_nuevo, ocurrido_en)
         VALUES
           (@id, @visitaId, @eventoId, @usuarioId, @campo, @valorAnterior, @valorNuevo,
            CAST(@ocurridoEn AS datetimeoffset(3)))`,
      );
  },
});
