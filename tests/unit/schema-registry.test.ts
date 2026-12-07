/**
 * Verify the schema registry helpers of db:init with a simulated pool: content fingerprints,
 * reading what was applied, skipping unchanged scripts and parameterized inserts.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import {
  existeRegistro,
  huellaDeScript,
  leerRegistro,
  registrarScripts,
  yaAplicado,
} from '../../scripts/schema-registry.js';
import type { Database } from '../../src/infrastructure/database/pool.js';

interface Consulta {
  sql: string;
  parametros: Record<string, unknown>;
}

const crearPoolFalso = (
  respuestas: Record<string, unknown>[][],
): { pool: Database; consultas: Consulta[] } => {
  const consultas: Consulta[] = [];
  let indice = 0;
  const request = (): object => {
    const parametros: Record<string, unknown> = {};
    const encadenado = {
      input: (nombre: string, _tipo: unknown, valor: unknown) => {
        parametros[nombre] = valor;
        return encadenado;
      },
      query: async (texto: string) => {
        consultas.push({ sql: texto, parametros: { ...parametros } });
        const recordset = respuestas[indice] ?? [];
        indice += 1;
        return { recordset };
      },
    };
    return encadenado;
  };
  return { pool: { request } as unknown as Database, consultas };
};

describe('huella de un script', () => {
  it('es SHA-256 en hexadecimal y no depende del tipo de salto de linea', () => {
    expect(huellaDeScript('a\nb\n')).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDeScript('a\r\nb\r\n')).toBe(huellaDeScript('a\nb\n'));
  });

  it('cambia cuando cambia el contenido', () => {
    expect(huellaDeScript('SELECT 1;')).not.toBe(huellaDeScript('SELECT 2;'));
  });
});

describe('registro de esquema', () => {
  it('detecta si la tabla de registro existe', async () => {
    expect(await existeRegistro(crearPoolFalso([[{ existe: 1 }]]).pool)).toBe(true);
    expect(await existeRegistro(crearPoolFalso([[{ existe: 0 }]]).pool)).toBe(false);
    expect(await existeRegistro(crearPoolFalso([[]]).pool)).toBe(false);
  });

  it('esta vacio, sin consultar las filas, cuando la tabla no existe', async () => {
    const { pool, consultas } = crearPoolFalso([[{ existe: 0 }]]);
    const registro = await leerRegistro(pool);
    expect(registro.size).toBe(0);
    expect(consultas).toHaveLength(1);
  });

  it('agrupa las huellas por script', async () => {
    const { pool } = crearPoolFalso([
      [{ existe: 1 }],
      [
        { script: '01-schema.sql', huella: 'a'.repeat(64) },
        { script: '01-schema.sql', huella: 'b'.repeat(64) },
        { script: '07-hpp-core-schema.sql', huella: `${'c'.repeat(64)}` },
      ],
    ]);
    const registro = await leerRegistro(pool);
    expect(registro.get('01-schema.sql')?.size).toBe(2);
    expect(registro.get('07-hpp-core-schema.sql')?.has('c'.repeat(64))).toBe(true);
  });

  it('omite solo el script con la misma huella y vuelve a aplicar el que cambio', async () => {
    const { pool } = crearPoolFalso([
      [{ existe: 1 }],
      [{ script: '07-hpp-core-schema.sql', huella: 'a'.repeat(64) }],
    ]);
    const registro = await leerRegistro(pool);
    expect(yaAplicado(registro, { archivo: '07-hpp-core-schema.sql', huella: 'a'.repeat(64) })).toBe(
      true,
    );
    expect(yaAplicado(registro, { archivo: '07-hpp-core-schema.sql', huella: 'b'.repeat(64) })).toBe(
      false,
    );
    expect(yaAplicado(registro, { archivo: '09-hpp-roles.sql', huella: 'a'.repeat(64) })).toBe(false);
  });

  it('anota cada script con una sentencia parametrizada', async () => {
    const { pool, consultas } = crearPoolFalso([]);
    const malicioso = "07'; DROP TABLE dbo.usuario; --";
    await registrarScripts(pool, [
      { archivo: malicioso, huella: 'a'.repeat(64) },
      { archivo: '09-hpp-roles.sql', huella: 'b'.repeat(64) },
    ]);
    expect(consultas).toHaveLength(2);
    expect(consultas[0]?.sql).toContain('INSERT INTO dbo.schema_version');
    expect(consultas[0]?.sql).not.toContain('DROP');
    expect(consultas[0]?.parametros).toEqual({ script: malicioso, huella: 'a'.repeat(64) });
    expect(consultas[1]?.parametros.script).toBe('09-hpp-roles.sql');
  });

  it('no consulta nada cuando no hay scripts que anotar', async () => {
    const { pool, consultas } = crearPoolFalso([]);
    await registrarScripts(pool, []);
    expect(consultas).toHaveLength(0);
  });
});
