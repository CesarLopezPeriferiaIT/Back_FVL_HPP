/**
 * Script de esquema de las actuaciones (`db/init/14-hpp-actuacion.sql`): idempotente, sin borrar tablas
 * ni datos ni cambiar restricciones del esquema compartido, con la definicion de `mat_actuacion` del
 * esquema general, con el catalogo del dominio `HPP_AB_CDE` completo y con permisos de solo agregar
 * para el rol del servicio. Se lee el texto del script porque la base real no esta disponible en las
 * pruebas unitarias.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CODIGOS_ACTUACION,
  DOMINIO_DE_CODIGO_ACTUACION,
  VIAS_ACTUACION,
} from '../../../src/domain/hpp/types.js';

const DIRECTORIO = fileURLToPath(new URL('../../../db/init/', import.meta.url));
const ARCHIVO = '14-hpp-actuacion.sql';
const script = readFileSync(`${DIRECTORIO}${ARCHIVO}`, 'utf-8');
const sinComentarios = script
  .split('\n')
  .filter((linea) => !linea.trim().startsWith('--'))
  .join('\n');

describe('script 14-hpp-actuacion.sql', () => {
  it('se aplica despues del script del contacto (orden alfabetico)', () => {
    const scripts = readdirSync(DIRECTORIO)
      .filter((n) => n.endsWith('.sql'))
      .sort();
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('13-hpp-contacto.sql'));
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('07-hpp-core-schema.sql'));
  });

  it('es idempotente: cada objeto se crea solo si falta', () => {
    expect(sinComentarios).toContain("IF OBJECT_ID(N'dbo.mat_actuacion', N'U') IS NULL");
    expect(sinComentarios).toContain("name = N'FK_mat_actuacion_2'");
    expect(sinComentarios).toContain('WHERE NOT EXISTS (');
  });

  it('no borra tablas, datos ni restricciones del esquema compartido', () => {
    expect(sinComentarios).not.toMatch(
      /\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM|DROP\s+CONSTRAINT)\b/i,
    );
    expect(sinComentarios).not.toContain('CK_mat_evento');
  });

  it('la actuacion cuelga del evento de la misma clase y de la misma app, sin columnas de dosis llenas', () => {
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase])',
    );
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([evento_id], [app]) REFERENCES [dbo].[mat_evento] ([id], [app])',
    );
    expect(sinComentarios).toContain("CHECK (clase = 'ACTUACION')");
    expect(sinComentarios).toContain('[realizada] bit NOT NULL');
    expect(sinComentarios).toContain('[dosis_ordinal] smallint NULL');
    // La app no envia la dosis: el servicio nunca escribe esas columnas.
    expect(sinComentarios).not.toMatch(/INSERT INTO dbo\.mat_actuacion[^;]*\bdosis\b/);
  });

  it('el catalogo del dominio incluye todos los codigos de HPP_AB_CDE que el contrato admite', () => {
    for (const codigo of CODIGOS_ACTUACION) {
      expect(codigo.length).toBeLessThanOrEqual(40);
      if (DOMINIO_DE_CODIGO_ACTUACION[codigo] === 'HPP_AB_CDE') {
        expect(sinComentarios).toContain(`N'HPP_AB_CDE', N'${codigo}'`);
      }
    }
    for (const via of VIAS_ACTUACION) {
      expect(via.length).toBeLessThanOrEqual(40);
    }
  });

  it('el catalogo y su clave foranea solo se tocan si la tabla del catalogo existe', () => {
    expect(sinComentarios).toContain("OBJECT_ID(N'dbo.mat_opcion', N'U') IS NOT NULL");
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([dominio], [codigo]) REFERENCES [dbo].[mat_opcion] ([dominio], [codigo])',
    );
    expect(sinComentarios).not.toMatch(/CREATE TABLE \[dbo\]\.\[mat_opcion\]/);
  });

  it('el rol del servicio solo lee y agrega: nunca edita ni borra', () => {
    expect(sinComentarios).toContain('GRANT SELECT, INSERT ON dbo.mat_actuacion TO hpp_app;');
    expect(sinComentarios).toContain('DENY UPDATE ON dbo.mat_actuacion TO hpp_app;');
    expect(sinComentarios).toContain('DENY DELETE ON dbo.mat_actuacion TO hpp_app;');
  });
});
