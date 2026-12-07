/**
 * Script de esquema del contacto (`db/init/13-hpp-contacto.sql`): idempotente, sin borrar tablas ni
 * datos ni cambiar restricciones del esquema compartido, con la definicion de `mat_contacto` del
 * esquema general y con permisos de solo agregar para el rol del servicio. Se lee el texto del
 * script porque la base real no esta disponible en las pruebas unitarias.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MOTIVOS_CONTACTO } from '../../../src/domain/hpp/types.js';

const DIRECTORIO = fileURLToPath(new URL('../../../db/init/', import.meta.url));
const ARCHIVO = '13-hpp-contacto.sql';
const script = readFileSync(`${DIRECTORIO}${ARCHIVO}`, 'utf-8');
const sinComentarios = script
  .split('\n')
  .filter((linea) => !linea.trim().startsWith('--'))
  .join('\n');

describe('script 13-hpp-contacto.sql', () => {
  it('se aplica despues del script de la activacion (orden alfabetico)', () => {
    const scripts = readdirSync(DIRECTORIO)
      .filter((n) => n.endsWith('.sql'))
      .sort();
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('12-hpp-activacion.sql'));
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('07-hpp-core-schema.sql'));
  });

  it('es idempotente: cada objeto se crea solo si falta', () => {
    expect(sinComentarios).toContain("IF OBJECT_ID(N'dbo.mat_contacto', N'U') IS NULL");
    expect(sinComentarios).toContain("name = N'FK_mat_contacto_2'");
  });

  it('no borra tablas, datos ni restricciones del esquema compartido', () => {
    expect(sinComentarios).not.toMatch(
      /\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM|DROP\s+CONSTRAINT)\b/i,
    );
    expect(sinComentarios).not.toContain('CK_mat_evento');
  });

  it('el contacto cuelga del evento de la misma clase y deja motivo y realizado', () => {
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase])',
    );
    expect(sinComentarios).toContain("CHECK (clase = 'CONTACTO')");
    expect(sinComentarios).toContain('[motivo] nvarchar(250) NULL');
    expect(sinComentarios).toContain('[realizado] bit NOT NULL');
    // Los codigos del contrato caben en la columna del motivo.
    for (const motivo of MOTIVOS_CONTACTO) {
      expect(motivo.length).toBeLessThanOrEqual(250);
    }
  });

  it('la clave foranea al canal solo se agrega si la tabla del canal existe', () => {
    expect(sinComentarios).toContain(
      "OBJECT_ID(N'dbo.mat_contacto_institucion', N'U') IS NOT NULL",
    );
    expect(sinComentarios).toContain(
      'FOREIGN KEY ([contacto_id]) REFERENCES [dbo].[mat_contacto_institucion] ([id])',
    );
    expect(sinComentarios).not.toMatch(/CREATE TABLE \[dbo\]\.\[mat_contacto_institucion\]/);
  });

  it('el rol del servicio solo lee y agrega: nunca edita ni borra', () => {
    expect(sinComentarios).toContain('GRANT SELECT, INSERT ON dbo.mat_contacto TO hpp_app;');
    expect(sinComentarios).toContain('DENY UPDATE ON dbo.mat_contacto TO hpp_app;');
    expect(sinComentarios).toContain('DENY DELETE ON dbo.mat_contacto TO hpp_app;');
  });
});
