/**
 * Lectura de credenciales de cliente (API Key) sobre SQL Server.
 *
 * La tabla `dbo.api_key` es de `Back_FVL_Login`, que emite las claves: este servicio solo la lee.
 * Solo se persiste el hash SHA-256 de la clave.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import sql from 'mssql';
import type { IRecordSet } from 'mssql';
import { PERMISOS } from '../../domain/entities.js';
import type { ApiKey, Permiso, TipoCliente } from '../../domain/entities.js';
import type { ApiKeyRepository } from '../../domain/ports.js';
import type { Database } from './pool.js';

interface ApiKeyRow {
  uuid: string;
  key_hash: string;
  nombre: string;
  tipo_cliente: string;
  permisos: string;
  revocado: boolean;
  fecha_creacion: Date;
  fecha_modificacion: Date;
  ultimo_uso: Date | null;
}

const SELECT_API_KEY = `
  SELECT uuid, key_hash, nombre, tipo_cliente, permisos, revocado,
         fecha_creacion, fecha_modificacion, ultimo_uso
  FROM dbo.api_key`;

// Se deriva de PERMISOS para que un alcance nuevo no pueda quedar descartado por olvido.
const PERMISOS_VALIDOS: readonly string[] = Object.values(PERMISOS);

const parsearPermisos = (valor: string): Permiso[] =>
  valor
    .split(',')
    .map((permiso) => permiso.trim())
    .filter((permiso): permiso is Permiso => PERMISOS_VALIDOS.includes(permiso));

const toApiKey = (row: ApiKeyRow): ApiKey => ({
  uuid: row.uuid,
  keyHash: row.key_hash,
  nombre: row.nombre,
  tipoCliente: row.tipo_cliente.trim() as TipoCliente,
  permisos: parsearPermisos(row.permisos),
  revocado: row.revocado,
  fechaCreacion: row.fecha_creacion,
  fechaModificacion: row.fecha_modificacion,
  ultimoUso: row.ultimo_uso,
});

/**
 * Crea el repositorio de credenciales de cliente respaldado por el pool de conexiones indicado.
 */
export const createApiKeyRepository = (pool: Database): ApiKeyRepository => ({
  findByHash: async (keyHash: string): Promise<ApiKey | null> => {
    const result = await pool
      .request()
      .input('keyHash', sql.Char(64), keyHash)
      .query<IRecordSet<ApiKeyRow>>(`${SELECT_API_KEY} WHERE key_hash = @keyHash`);

    const fila = result.recordset[0];
    return fila ? toApiKey(fila) : null;
  },
});
