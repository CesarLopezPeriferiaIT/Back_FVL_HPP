/**
 * Aplica los scripts de esquema de db/init del microservicio HPP contra la base configurada.
 *
 * La base de datos es compartida con `Back_FVL_Login`, que es quien la crea y quien es dueno de
 * las tablas de cuentas y catalogos (scripts 00 a 06 de su propio db/init). Este servicio solo
 * agrega sus tablas (scripts 07 en adelante), que tienen llaves foraneas a `dbo.usuario` y a
 * `dbo.catalogo_municipio`. Por eso este script nunca crea la base: si faltan esas tablas, se
 * detiene con un mensaje claro y no aplica nada.
 *
 * Todo el DDL vive en archivos .sql: este script no contiene sentencias de creacion, solo las lee
 * y las envia al servidor. Los scripts se ejecutan en orden alfabetico y cada bloque separado por
 * GO se envia como un lote independiente, de modo que los archivos pueden reutilizarse con sqlcmd.
 *
 * Cada script aplicado se anota en dbo.schema_version con la huella de su contenido. Los que ya
 * estan anotados con la misma huella se omiten; si un script cambio, se vuelve a aplicar (todos
 * son idempotentes). La tabla la crea db/init/08-hpp-schema-version.sql, de modo que el script
 * anterior se anota en cuanto existe.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { IRecordSet } from 'mssql';
import { loadConfig } from '../src/config/env.js';
import { closePool, createPool } from '../src/infrastructure/database/pool.js';
import type { Database } from '../src/infrastructure/database/pool.js';
import {
  existeRegistro,
  huellaDeScript,
  leerRegistro,
  registrarScripts,
  yaAplicado,
} from './schema-registry.js';
import type { ScriptDeEsquema } from './schema-registry.js';

const SCHEMA_DIR = path.resolve(process.cwd(), 'db', 'init');

/** Tablas de Back_FVL_Login que este esquema referencia con llaves foraneas. */
const TABLAS_DE_LOGIN = ['dbo.usuario', 'dbo.catalogo_municipio', 'dbo.api_key'] as const;

const listarScripts = async (): Promise<string[]> => {
  const entradas = await readdir(SCHEMA_DIR);
  return entradas.filter((entrada) => entrada.endsWith('.sql')).sort();
};

const dividirEnLotes = (contenido: string): string[] =>
  contenido
    .split(/^\s*GO\s*$/gim)
    .map((lote) => lote.trim())
    .filter((lote) => lote.length > 0);

/**
 * Envia un script al servidor, lote por lote.
 */
const aplicarScript = async (pool: Database, archivo: string, contenido: string): Promise<void> => {
  for (const lote of dividirEnLotes(contenido)) {
    await pool.request().batch(lote);
  }
  process.stdout.write(`Esquema aplicado: ${archivo}\n`);
};

/**
 * Devuelve las tablas de login que todavia no existen en la base.
 */
const tablasDeLoginFaltantes = async (pool: Database): Promise<string[]> => {
  const faltantes: string[] = [];
  for (const tabla of TABLAS_DE_LOGIN) {
    const resultado = await pool
      .request()
      .query<IRecordSet<{ existe: number }>>(
        `SELECT CASE WHEN OBJECT_ID(N'${tabla}', N'U') IS NULL THEN 0 ELSE 1 END AS existe`,
      );
    if (Number(resultado.recordset[0]?.existe ?? 0) !== 1) {
      faltantes.push(tabla);
    }
  }
  return faltantes;
};

const main = async (): Promise<void> => {
  const config = loadConfig();
  const pool = await createPool(config);
  try {
    const faltantes = await tablasDeLoginFaltantes(pool);
    if (faltantes.length > 0) {
      throw new Error(
        `Faltan tablas de Back_FVL_Login en ${config.db.database}: ${faltantes.join(', ')}. ` +
          'Aplique primero el esquema de login (npm run db:init en Back_FVL_Login).',
      );
    }

    const registro = await leerRegistro(pool);
    // Aplicados en esta corrida que aun no se pueden anotar porque la tabla de registro no existe.
    const sinAnotar: ScriptDeEsquema[] = [];
    for (const archivo of await listarScripts()) {
      const contenido = await readFile(path.join(SCHEMA_DIR, archivo), 'utf8');
      const script: ScriptDeEsquema = { archivo, huella: huellaDeScript(contenido) };
      if (yaAplicado(registro, script)) {
        process.stdout.write(`Esquema omitido (ya aplicado): ${archivo}\n`);
        continue;
      }
      await aplicarScript(pool, archivo, contenido);
      sinAnotar.push(script);
      if (await existeRegistro(pool)) {
        await registrarScripts(pool, sinAnotar);
        sinAnotar.length = 0;
      }
    }
    if (sinAnotar.length > 0) {
      throw new Error(
        `No se pudo anotar ${sinAnotar.length} script(s) porque falta dbo.schema_version ` +
          '(db/init/08-hpp-schema-version.sql).',
      );
    }
  } finally {
    await closePool(pool);
  }

  process.stdout.write(`Esquema HPP verificado en la base ${config.db.database}\n`);
};

main().catch((error: unknown) => {
  process.stderr.write(`No fue posible aplicar el esquema: ${String(error)}\n`);
  process.exitCode = 1;
});
