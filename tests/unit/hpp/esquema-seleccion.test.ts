/**
 * Script de esquema de las causas 4T y las medidas de segunda linea (`db/init/15-hpp-seleccion.sql`):
 * idempotente, sin borrar tablas ni datos ni cambiar restricciones del esquema compartido, con la
 * definicion de `mat_seleccion` del esquema general, con los catalogos `HPP_4T` y `HPP_SEGUNDA_LINEA`
 * completos y con permisos de solo agregar para el rol del servicio. Se lee el texto del script porque la
 * base real no esta disponible en las pruebas unitarias.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CAUSAS_4T,
  CODIGOS_ACTUACION,
  DOMINIO_CAUSAS_4T,
  DOMINIO_DE_CODIGO_ACTUACION,
} from '../../../src/domain/hpp/types.js';

const DIRECTORIO = fileURLToPath(new URL('../../../db/init/', import.meta.url));
const ARCHIVO = '15-hpp-seleccion.sql';
const script = readFileSync(`${DIRECTORIO}${ARCHIVO}`, 'utf-8');
const sinComentarios = script
  .split('\n')
  .filter((linea) => !linea.trim().startsWith('--'))
  .join('\n');

describe('script 15-hpp-seleccion.sql', () => {
  it('se aplica despues del script de las actuaciones (orden alfabetico)', () => {
    const scripts = readdirSync(DIRECTORIO)
      .filter((n) => n.endsWith('.sql'))
      .sort();
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('14-hpp-actuacion.sql'));
  });

  it('es idempotente: cada objeto se crea solo si falta', () => {
    expect(sinComentarios).toContain("IF OBJECT_ID(N'dbo.mat_seleccion', N'U') IS NULL");
    expect(sinComentarios).toContain("name = N'FK_mat_seleccion_1'");
    expect(sinComentarios).toContain('WHERE NOT EXISTS (');
  });

  it('no borra tablas, datos ni restricciones del esquema compartido', () => {
    expect(sinComentarios).not.toMatch(
      /\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM|DROP\s+CONSTRAINT)\b/i,
    );
    expect(sinComentarios).not.toContain('CK_mat_evento');
  });

  it('la seleccion cuelga del evento de la misma clase y de la misma app, una fila por opcion', () => {
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase])',
    );
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([evento_id], [app]) REFERENCES [dbo].[mat_evento] ([id], [app])',
    );
    expect(sinComentarios).toContain(
      'PRIMARY KEY CLUSTERED ([evento_id], [dominio], [opcion_codigo])',
    );
    expect(sinComentarios).toContain('[respuesta] bit NOT NULL');
  });

  it('la restriccion del esquema general admite las causas 4T en un evento ACTUACION de HPP', () => {
    expect(sinComentarios).toContain(
      "(dominio = 'HPP_4T' AND clase IN ('HPP_AVANZADO', 'HPP_DECISION', 'ACTUACION') AND app = 'HPP')",
    );
    expect(DOMINIO_CAUSAS_4T).toBe('HPP_4T');
  });

  it('el catalogo incluye las cuatro causas y las medidas de segunda linea que el contrato admite', () => {
    for (const causa of CAUSAS_4T) {
      expect(sinComentarios).toContain(`N'HPP_4T', N'${causa}'`);
    }
    for (const codigo of CODIGOS_ACTUACION) {
      if (DOMINIO_DE_CODIGO_ACTUACION[codigo] === 'HPP_SEGUNDA_LINEA') {
        expect(sinComentarios).toContain(`N'HPP_SEGUNDA_LINEA', N'${codigo}'`);
      }
    }
  });

  it('el catalogo y su clave foranea solo se tocan si la tabla del catalogo existe', () => {
    expect(sinComentarios).toContain("OBJECT_ID(N'dbo.mat_opcion', N'U') IS NOT NULL");
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([dominio], [opcion_codigo]) REFERENCES [dbo].[mat_opcion] ([dominio], [codigo])',
    );
    expect(sinComentarios).not.toMatch(/CREATE TABLE \[dbo\]\.\[mat_opcion\]/);
  });

  it('el rol del servicio solo lee y agrega: nunca edita ni borra', () => {
    expect(sinComentarios).toContain('GRANT SELECT, INSERT ON dbo.mat_seleccion TO hpp_app;');
    expect(sinComentarios).toContain('DENY UPDATE ON dbo.mat_seleccion TO hpp_app;');
    expect(sinComentarios).toContain('DENY DELETE ON dbo.mat_seleccion TO hpp_app;');
  });
});
