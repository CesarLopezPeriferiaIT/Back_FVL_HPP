/**
 * Piezas comunes de los repositorios SQL del modulo hpp: el contrato minimo de una solicitud SQL,
 * las conversiones entre los formatos del dominio (hexadecimal, base64, UUID en minuscula) y los
 * binarios de SQL Server, y los codigos de error del driver que el modulo distingue.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */

/** Aplicacion a la que pertenecen las filas que escribe este modulo. */
export const APP_HPP = 'HPP';

/** Tipo de objeto que se anota en el recibo de sincronizacion. */
export const TIPO_OBJETO_ATENCION = 'HPP_ATENCION';

/** Solicitud SQL ligada a una conexion o a una transaccion; cada consulta crea la suya. */
export interface SolicitudSql {
  input(nombre: string, tipo: unknown, valor: unknown): SolicitudSql;
  query<T>(texto: string): Promise<{ recordset: T[] }>;
}

/** Entrega una solicitud nueva sobre la transaccion en curso. */
export type FabricaDeSolicitudes = () => SolicitudSql;

/** Convierte una huella hexadecimal de 64 caracteres a su binario de 32 bytes. */
export const hexABuffer = (hex: string): Buffer => Buffer.from(hex, 'hex');

/** Convierte un binario a hexadecimal en minuscula. */
export const bufferAHex = (valor: Buffer): string => valor.toString('hex');

/** Convierte una version en base64 a su binario de 8 bytes; null se conserva. */
export const base64ABuffer = (version: string | null): Buffer | null =>
  version === null ? null : Buffer.from(version, 'base64');

/** Convierte una version binaria a base64; null se conserva. */
export const bufferABase64 = (valor: Buffer | null): string | null =>
  valor === null ? null : valor.toString('base64');

/** SQL Server devuelve los uniqueidentifier en mayuscula; el dominio los usa en minuscula. */
export const uuidEnMinuscula = (valor: string): string => valor.toLowerCase();

/** Numero del error del driver, ya venga en el error o en el error original. */
export const numeroDeError = (error: unknown): number | null => {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const candidato = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  if (typeof candidato.number === 'number') {
    return candidato.number;
  }
  const anidado = candidato.originalError?.info?.number;
  return typeof anidado === 'number' ? anidado : null;
};

/** Codigo de error del driver (`ETIMEOUT`, `ESOCKET`...), si el error lo trae. */
export const codigoDeError = (error: unknown): string | null => {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : null;
};

/** Interbloqueo: SQL Server elige a esta transaccion como victima (error 1205). */
export const esInterbloqueo = (error: unknown): boolean => numeroDeError(error) === 1205;

/** Tiempo de espera de un bloqueo agotado (error 1222). */
const ESPERA_DE_BLOQUEO_AGOTADA = 1222;

/** Codigos del driver que indican que la base no responde o no esta disponible. */
const CODIGOS_BASE_NO_DISPONIBLE = new Set([
  'ETIMEOUT',
  'ESOCKET',
  'ECONNCLOSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTOPEN',
  'ELOGIN',
  'EREQUEST_CANCELED',
  'ECANCEL',
]);

/** La base no respondio a tiempo o no esta disponible: la app debe reintentar mas tarde. */
export const esBaseNoDisponible = (error: unknown): boolean => {
  const codigo = codigoDeError(error);
  if (codigo !== null && CODIGOS_BASE_NO_DISPONIBLE.has(codigo)) {
    return true;
  }
  return numeroDeError(error) === ESPERA_DE_BLOQUEO_AGOTADA;
};
