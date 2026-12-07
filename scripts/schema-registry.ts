/**
 * Registro de los scripts de esquema aplicados (dbo.schema_version).
 *
 * Separado de apply-schema.ts para poder probarlo con un pool simulado: apply-schema.ts arranca
 * al importarse. Aqui no hay DDL: la tabla la crea db/init/08-hpp-schema-version.sql.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { createHash } from 'node:crypto';
import sql from 'mssql';
import type { IRecordSet } from 'mssql';
import type { Database } from '../src/infrastructure/database/pool.js';

/** Script de db/init con la huella de su contenido. */
export interface ScriptDeEsquema {
  archivo: string;
  huella: string;
}

/** Huellas ya registradas por cada script. */
export type RegistroDeEsquema = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * Huella SHA-256 del contenido de un script. Los saltos de linea se normalizan para que el mismo
 * script tenga la misma huella en Windows y en Linux.
 */
export const huellaDeScript = (contenido: string): string =>
  createHash('sha256').update(contenido.replace(/\r\n/g, '\n'), 'utf8').digest('hex');

/** Indica si la tabla de registro ya existe en la base. */
export const existeRegistro = async (pool: Database): Promise<boolean> => {
  const resultado = await pool
    .request()
    .query<IRecordSet<{ existe: number }>>(
      "SELECT CASE WHEN OBJECT_ID(N'dbo.schema_version', N'U') IS NULL THEN 0 ELSE 1 END AS existe",
    );
  return Number(resultado.recordset[0]?.existe ?? 0) === 1;
};

/** Lee lo ya aplicado; si la tabla todavia no existe, el registro esta vacio. */
export const leerRegistro = async (pool: Database): Promise<RegistroDeEsquema> => {
  const registro = new Map<string, Set<string>>();
  if (!(await existeRegistro(pool))) {
    return registro;
  }
  const resultado = await pool
    .request()
    .query<IRecordSet<{ script: string; huella: string }>>(
      'SELECT script, huella FROM dbo.schema_version',
    );
  for (const fila of resultado.recordset) {
    const huellas = registro.get(fila.script) ?? new Set<string>();
    huellas.add(fila.huella.trim());
    registro.set(fila.script, huellas);
  }
  return registro;
};

/** Indica si el script ya se aplico con exactamente este contenido. */
export const yaAplicado = (registro: RegistroDeEsquema, script: ScriptDeEsquema): boolean =>
  registro.get(script.archivo)?.has(script.huella) ?? false;

/** Anota los scripts aplicados, uno por fila. */
export const registrarScripts = async (
  pool: Database,
  scripts: readonly ScriptDeEsquema[],
): Promise<void> => {
  for (const script of scripts) {
    await pool
      .request()
      .input('script', sql.VarChar(200), script.archivo)
      .input('huella', sql.Char(64), script.huella)
      .query('INSERT INTO dbo.schema_version (script, huella) VALUES (@script, @huella)');
  }
};
