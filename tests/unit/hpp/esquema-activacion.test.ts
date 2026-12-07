/**
 * Script de esquema de la activacion (`db/init/12-hpp-activacion.sql`): idempotente, sin borrar
 * tablas ni datos, con las restricciones del contrato v4, con los dos cambios al esquema compartido
 * (la activacion no exige version de parametros; la auditoria admite el campo LIDER) y con permisos
 * de solo agregar para el rol del servicio. Se lee el texto del script porque la base real no esta
 * disponible en las pruebas unitarias.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CAMPOS_AUDITORIA, MAXIMO_LIDER } from '../../../src/domain/hpp/types.js';

const DIRECTORIO = fileURLToPath(new URL('../../../db/init/', import.meta.url));
const ARCHIVO = '12-hpp-activacion.sql';
const script = readFileSync(`${DIRECTORIO}${ARCHIVO}`, 'utf-8');
const sinComentarios = script
  .split('\n')
  .filter((linea) => !linea.trim().startsWith('--'))
  .join('\n');
const lista = (valores: readonly string[]): string => valores.map((v) => `'${v}'`).join(', ');

describe('script 12-hpp-activacion.sql', () => {
  it('se aplica despues del script de la medicion y del de auditoria (orden alfabetico)', () => {
    const scripts = readdirSync(DIRECTORIO).filter((n) => n.endsWith('.sql')).sort();
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('11-hpp-medicion.sql'));
    expect(scripts.indexOf(ARCHIVO)).toBeGreaterThan(scripts.indexOf('10-hpp-auditoria-dato.sql'));
  });

  it('es idempotente: cada objeto se crea solo si falta', () => {
    for (const tabla of ['dbo.mat_hpp_activacion', 'dbo.mat_hpp_equipo']) {
      expect(sinComentarios).toContain(`IF OBJECT_ID(N'${tabla}', N'U') IS NULL`);
    }
    expect(sinComentarios).toContain('IX_mat_hpp_activacion_1');
    expect(sinComentarios).toContain("name = N'FK_mat_hpp_activacion_3'");
  });

  it('no borra tablas ni datos y solo quita las dos restricciones que cambia', () => {
    expect(sinComentarios).not.toMatch(/\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i);
    const quitadas = [...sinComentarios.matchAll(/DROP CONSTRAINT \[([^\]]+)\]/gi)].map((m) => m[1]);
    expect(quitadas.sort()).toEqual(['CK_mat_evento_10', 'CK_mat_hpp_auditoria_dato_1']);
  });

  it('la activacion cuelga del evento de la misma visita y de la misma clase', () => {
    const referencia = (col: string): string =>
      `FOREIGN KEY ([evento_id], [${col}]) REFERENCES [dbo].[mat_evento] ([id], [${col}])`;
    expect(sinComentarios).toContain(referencia('clase'));
    expect(sinComentarios).toContain(referencia('visita_id'));
    expect(sinComentarios).toContain("CHECK (clase = 'HPP_ACTIVACION')");
  });

  it('el equipo admite las cinco posiciones y el lider va como texto libre de hasta 120', () => {
    expect(sinComentarios).toContain(
      `posicion IN (${lista(['LIDER', 'CABEZA', 'BRAZOS', 'UTERO_FUENTE', 'CIRCULANTE'])})`,
    );
    expect(sinComentarios).toContain('[identificacion_local] nvarchar(120) NULL');
    // La app limita el texto a MAXIMO_LIDER (40): cabe en la columna y en el valor auditado.
    expect(MAXIMO_LIDER).toBeLessThanOrEqual(40);
    expect(sinComentarios).toContain('PRIMARY KEY CLUSTERED ([activacion_id], [posicion])');
  });

  it('la activacion deja de exigir version de parametros, pero la decision la sigue exigiendo', () => {
    const nueva = /ADD CONSTRAINT \[CK_mat_evento_10\]\s+CHECK \(([^;]*)\);/.exec(sinComentarios);
    expect(nueva?.[1]).toBeDefined();
    expect(nueva?.[1]).not.toContain('HPP_ACTIVACION');
    expect(nueva?.[1]).toContain("'HPP_DECISION'");
    expect(nueva?.[1]).toContain('parametro_version_id IS NOT NULL');
    // Solo se cambia si la restriccion vigente todavia nombra a la activacion.
    expect(sinComentarios).toContain("definition LIKE N'%HPP_ACTIVACION%'");
  });

  it('la auditoria admite exactamente los campos del contrato, incluido LIDER', () => {
    expect(CAMPOS_AUDITORIA).toContain('LIDER');
    expect(sinComentarios).toContain(`CHECK (campo IN (${lista(CAMPOS_AUDITORIA)}))`);
    expect(sinComentarios).toContain("definition NOT LIKE N'%LIDER%'");
  });

  it('el rol del servicio solo lee y agrega: nunca edita ni borra', () => {
    for (const tabla of ['dbo.mat_hpp_activacion', 'dbo.mat_hpp_equipo']) {
      expect(sinComentarios).toContain(`GRANT SELECT, INSERT ON ${tabla} TO hpp_app;`);
      expect(sinComentarios).toContain(`DENY UPDATE ON ${tabla} TO hpp_app;`);
      expect(sinComentarios).toContain(`DENY DELETE ON ${tabla} TO hpp_app;`);
    }
  });
});
