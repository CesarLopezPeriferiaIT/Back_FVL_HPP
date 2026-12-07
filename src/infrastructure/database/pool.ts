/**
 * Pool de conexiones contra SQL Server.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.1.0
 */
import sql from 'mssql';
import type { AppConfig } from '../../config/env.js';

/** Pool de conexiones a SQL Server usado por los repositorios. */
export type Database = sql.ConnectionPool;

/**
 * Crea el pool de conexiones y verifica la conectividad con el servidor.
 *
 * @param config Configuracion validada del servicio.
 * @param database Catalogo inicial de la conexion. Por defecto es la base de la aplicacion; se
 *   usa `master` para las tareas de administracion de la base.
 * @throws Error cuando el servidor no responde o las credenciales son invalidas.
 */
export const createPool = async (
  config: AppConfig,
  database: string = config.db.database,
): Promise<Database> => {
  const pool = new sql.ConnectionPool({
    server: config.db.server,
    port: config.db.port,
    database,
    user: config.db.user,
    password: config.db.password,
    connectionTimeout: config.db.connectTimeoutMs,
    // Tiempo maximo de cada consulta: una base que no responde libera la conexion en lugar de
    // dejar la peticion colgada. El tiempo de la transaccion completa lo controla la unidad de trabajo.
    requestTimeout: config.db.queryTimeoutMs,
    pool: {
      max: config.db.poolMax,
      // Conexiones siempre abiertas: la primera peticion tras un reposo no paga el handshake.
      min: config.db.poolMin,
      idleTimeoutMillis: 30000,
      // La primera conexion contra una base remota tarda mas que las siguientes: sin este margen
      // la primera peticion tras un despliegue se queda esperando una conexion del pool.
      acquireTimeoutMillis: config.db.poolAcquireTimeoutMs,
    },
    options: {
      encrypt: config.db.encrypt,
      trustServerCertificate: config.db.trustServerCertificate,
    },
  });

  await pool.connect();
  return pool;
};

/** Cierra el pool de conexiones liberando los recursos del proceso. */
export const closePool = async (pool: Database): Promise<void> => {
  await pool.close();
};
