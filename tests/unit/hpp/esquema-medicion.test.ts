/**
 * Script de esquema de la medicion (`db/init/11-hpp-medicion.sql`): idempotente, sin borrados, con
 * las restricciones del contrato y con permisos de solo agregar para el rol del servicio. Se lee el
 * texto del script porque la base real no esta disponible en las pruebas unitarias.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ESTADOS_HEMOGLOBINA,
  LLENADOS_CAPILARES,
  METODOS_MEDICION,
  PERFUSIONES,
  SENSORIOS,
  TIEMPOS_SANGRADO,
} from '../../../src/domain/hpp/types.js';
import { TECHOS_MEDICION } from '../../../src/http/validators/hpp.validators.js';

const DIRECTORIO = fileURLToPath(new URL('../../../db/init/', import.meta.url));
const ARCHIVO = '11-hpp-medicion.sql';
const script = readFileSync(`${DIRECTORIO}${ARCHIVO}`, 'utf-8');
const sinComentarios = script
  .split('\n')
  .filter((linea) => !linea.trim().startsWith('--'))
  .join('\n');
const lista = (valores: readonly string[]): string => valores.map((v) => `'${v}'`).join(', ');
const TABLA = 'dbo.mat_hpp_medicion';
const MEDICION = TECHOS_MEDICION;

describe('script 11-hpp-medicion.sql', () => {
  it('se aplica despues del script de auditoria y del de roles (orden alfabetico)', () => {
    const scripts = readdirSync(DIRECTORIO)
      .filter((n) => n.endsWith('.sql'))
      .sort();
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('10-hpp-auditoria-dato.sql'));
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('09-hpp-roles.sql'));
  });

  it('es idempotente: cada objeto se crea solo si falta', () => {
    expect(sinComentarios).toContain(`IF OBJECT_ID(N'${TABLA}', N'U') IS NULL`);
    for (const columna of ['hemoglobina_estado', 'version_reglas']) {
      expect(sinComentarios).toContain(`COL_LENGTH(N'${TABLA}', N'${columna}') IS NULL`);
    }
    for (const numero of [14, 15, 16]) {
      expect(sinComentarios).toContain(`name = N'CK_mat_hpp_medicion_${numero.toString()}'`);
    }
    expect(sinComentarios).toContain('IX_mat_hpp_medicion_1');
  });

  it('nunca borra ni trunca ni elimina objetos', () => {
    expect(sinComentarios).not.toMatch(/\b(DROP|TRUNCATE|DELETE\s+FROM)\b/i);
    expect(sinComentarios).not.toMatch(/ALTER\s+TABLE[^;]*\bDROP\b/i);
  });

  it('la medicion cuelga del evento de la misma visita y de la misma clase', () => {
    const referencia = (col: string): string =>
      `FOREIGN KEY ([evento_id], [${col}]) REFERENCES [dbo].[mat_evento] ([id], [${col}])`;
    expect(sinComentarios).toContain(referencia('clase'));
    expect(sinComentarios).toContain(referencia('visita_id'));
    expect(sinComentarios).toContain("CHECK (clase = 'HPP_MEDICION')");
  });

  it('las enumeraciones de la base son las del contrato', () => {
    expect(sinComentarios).toContain(`metodo IN (${lista(METODOS_MEDICION)})`);
    expect(sinComentarios).toContain(`tiempo_sangrado IN (${lista(TIEMPOS_SANGRADO)})`);
    expect(sinComentarios).toContain(`sensorio IN (${lista(SENSORIOS)})`);
    expect(sinComentarios).toContain(`perfusion IN (${lista(PERFUSIONES)})`);
    expect(sinComentarios).toContain(`llenado_capilar IN (${lista(LLENADOS_CAPILARES)})`);
    expect(sinComentarios).toContain(`hemoglobina_estado IN (${lista(ESTADOS_HEMOGLOBINA)})`);
  });

  it('la sistolica es mayor que la diastolica (CK_mat_hpp_medicion_13)', () => {
    expect(sinComentarios).toContain('CONSTRAINT [CK_mat_hpp_medicion_13] CHECK (tas > tad)');
  });

  it('los techos de la base nunca son mas estrictos que los del validador (D3-12)', () => {
    // El validador responde 400 antes que la base: ningun valor que acepte puede rechazarlo la base.
    const maximo = (columna: string): number =>
      Number(new RegExp(`${columna} <= (\\d+)`).exec(sinComentarios)?.[1]);
    expect(maximo('sangrado_ml')).toBeGreaterThanOrEqual(MEDICION.sangradoMlMaximo);
    expect(maximo('tas')).toBeGreaterThanOrEqual(MEDICION.presionMaxima);
    expect(maximo('tad')).toBeGreaterThanOrEqual(MEDICION.presionMaxima);
    expect(maximo('fc')).toBeGreaterThanOrEqual(MEDICION.frecuenciaCardiacaMaxima);
    const rango = (columna: string): [number, number] => {
      const m = new RegExp(`${columna} BETWEEN (\\d+)\\.0 AND (\\d+)\\.0`).exec(sinComentarios);
      return [Number(m?.[1]), Number(m?.[2])];
    };
    const [tempMin, tempMax] = rango('temperatura');
    expect(tempMin).toBeLessThanOrEqual(MEDICION.temperaturaMinimaC);
    expect(tempMax).toBeGreaterThanOrEqual(MEDICION.temperaturaMaximaC);
    const [hbMin, hbMax] = rango('hemoglobina_g_dl');
    expect(hbMin).toBeLessThanOrEqual(MEDICION.hemoglobinaMinimaGdl);
    expect(hbMax).toBeGreaterThanOrEqual(MEDICION.hemoglobinaMaximaGdl);
  });

  it('la version de reglas cabe en 60 caracteres, igual que el validador', () => {
    expect(sinComentarios).toContain('[version_reglas] varchar(60) NULL');
    expect(TECHOS_MEDICION.versionReglasMaximo).toBe(60);
  });

  it('el rol del servicio solo lee y agrega: nunca actualiza ni borra una medicion', () => {
    expect(sinComentarios).toContain('GRANT SELECT, INSERT ON dbo.mat_hpp_medicion TO hpp_app;');
    expect(sinComentarios).toContain('DENY UPDATE ON dbo.mat_hpp_medicion TO hpp_app;');
    expect(sinComentarios).toContain('DENY DELETE ON dbo.mat_hpp_medicion TO hpp_app;');
    expect(sinComentarios).not.toMatch(/GRANT[^;]*(UPDATE|DELETE)[^;]*mat_hpp_medicion/);
  });

  it('no trae credenciales ni datos', () => {
    expect(sinComentarios).not.toMatch(/PASSWORD|CREATE LOGIN|INSERT INTO/i);
  });

  it('cada lote termina con GO y el script empieza fijando las opciones de sesion', () => {
    expect(sinComentarios.trim().startsWith('SET QUOTED_IDENTIFIER ON;')).toBe(true);
    expect(sinComentarios.trim().endsWith('GO')).toBe(true);
  });
});
