/**
 * Validacion de los datos basicos de la paciente y de la auditoria de cambios (UoW-HU-02): formato
 * y plausibilidad en el servidor (D2-16), coherencia entre eventos y auditoria, y mensajes que no
 * repiten los valores recibidos.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  fechaNacimientoValida,
  MAXIMO_AUDITORIAS,
  pesoKgValido,
  validarSincronizacionHpp,
} from '../../../src/http/validators/hpp.validators.js';
import { fechaNacimiento, pesoKg } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conDatosBasicos,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

type Cuerpo = { versionBase: string | null; atencion: Record<string, unknown> };

const cuerpoConDatos = (): Cuerpo => ({
  versionBase: null,
  atencion: structuredClone(
    conDatosBasicos(atencionDePrueba(), { nacimientoFecha: '1994-03-07', pesoKg: 65.5 }),
  ) as unknown as Record<string, unknown>,
});

const rechazos = (cuerpo: unknown): string[] | null => {
  try {
    validarSincronizacionHpp(cuerpo);
    return null;
  } catch (error) {
    const { issues } = error as { issues: { path: (string | number)[]; message: string }[] };
    return issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  }
};

const auditorias = (cuerpo: Cuerpo): Record<string, unknown>[] =>
  cuerpo.atencion['auditoria'] as Record<string, unknown>[];

const eventos = (cuerpo: Cuerpo): { inicio: Record<string, unknown> }[] =>
  cuerpo.atencion['eventos'] as { inicio: Record<string, unknown> }[];

describe('fechaNacimientoValida', () => {
  it.each(['1900-01-01', '1994-03-07', '2000-02-29', '2024-02-29', '2100-12-31'])('acepta %s', (valor: string) => {
    expect(fechaNacimientoValida(valor)).toBe(true);
  });

  it.each([
    '1899-12-31',
    '2101-01-01',
    '1994-02-30',
    '2023-02-29',
    '1994-13-01',
    '1994-00-10',
    '1994-03-00',
    '94-03-07',
    '1994-3-7',
    '07/03/1994',
    '1994-03-07T00:00:00Z',
    '',
  ])('rechaza %j', (valor: string) => {
    expect(fechaNacimientoValida(valor)).toBe(false);
  });
});

describe('pesoKgValido', () => {
  it.each([0.1, 30, 65.5, 200, 499.9, 500])('acepta %s', (valor: number) => {
    expect(pesoKgValido(valor)).toBe(true);
  });

  it.each([0, -1, -0.1, 65.55, 0.05, 500.1, 501, Number.NaN, Number.POSITIVE_INFINITY])(
    'rechaza %s',
    (valor: number) => {
      expect(pesoKgValido(valor)).toBe(false);
    },
  );
});

describe('cuerpo con datos basicos y auditoria', () => {
  it('acepta la correccion con fecha, peso y su auditoria', () => {
    expect(rechazos(cuerpoConDatos())).toBeNull();
  });

  it('acepta fecha y peso nulos (aun no registrados)', () => {
    const cuerpo: Cuerpo = { versionBase: null, atencion: structuredClone(atencionDePrueba()) as never };
    expect(rechazos(cuerpo)).toBeNull();
  });

  it('exige las claves nuevas: sin nacimientoFecha, sin pesoKg o sin auditoria se rechaza', () => {
    const sinFecha = cuerpoConDatos();
    delete eventos(sinFecha)[1]?.inicio['nacimientoFecha'];
    expect(rechazos(sinFecha)).not.toBeNull();

    const sinPeso = cuerpoConDatos();
    delete eventos(sinPeso)[1]?.inicio['pesoKg'];
    expect(rechazos(sinPeso)).not.toBeNull();

    const sinAuditoria = cuerpoConDatos();
    delete sinAuditoria.atencion['auditoria'];
    expect(rechazos(sinAuditoria)).not.toBeNull();
  });

  it('rechaza una fecha de nacimiento imposible o con otro formato', () => {
    for (const invalida of ['1994-02-30', '1899-12-31', '07/03/1994', '1994-03-07T10:00:00Z', 19940307]) {
      const cuerpo = cuerpoConDatos();
      eventos(cuerpo)[1]!.inicio['nacimientoFecha'] = invalida;
      expect(rechazos(cuerpo), String(invalida)).not.toBeNull();
    }
  });

  it('rechaza un peso con mas de un decimal, cero, negativo, mayor que 500 o como texto', () => {
    for (const invalido of [65.55, 0, -3, 500.1, '65.5', true]) {
      const cuerpo = cuerpoConDatos();
      eventos(cuerpo)[1]!.inicio['pesoKg'] = invalido;
      expect(rechazos(cuerpo), String(invalido)).not.toBeNull();
    }
  });

  it('no aplica reglas de captura: acepta una edad o un peso fuera del rango de la pantalla', () => {
    const cuerpo = cuerpoConDatos();
    eventos(cuerpo)[1]!.inicio['nacimientoFecha'] = '2100-12-31';
    eventos(cuerpo)[1]!.inicio['pesoKg'] = 5;
    expect(rechazos(cuerpo)).toBeNull();
  });

  it('rechaza un nivel de complejidad distinto entre los eventos de inicio', () => {
    const cuerpo = cuerpoConDatos();
    eventos(cuerpo)[1]!.inicio['complejidad'] = 'MEDIANA_ALTA';
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  describe('auditoria', () => {
    it('rechaza un campo que no es un dato critico de la lista', () => {
      const cuerpo = cuerpoConDatos();
      auditorias(cuerpo)[0]!['campo'] = 'TALLA_CM';
      expect(rechazos(cuerpo)).not.toBeNull();
    });

    it('rechaza un cambio que no cambia nada: valores iguales o ambos vacios', () => {
      const igual = cuerpoConDatos();
      auditorias(igual)[1]!['valorAnterior'] = '65.5';
      expect(rechazos(igual)).not.toBeNull();

      const vacios = cuerpoConDatos();
      auditorias(vacios)[1]!['valorAnterior'] = null;
      auditorias(vacios)[1]!['valorNuevo'] = null;
      expect(rechazos(vacios)).not.toBeNull();
    });

    it('rechaza valores vacios, de mas de 40 caracteres o con caracteres nulos', () => {
      for (const invalido of ['', 'x'.repeat(41), 'a\u0000b']) {
        const cuerpo = cuerpoConDatos();
        auditorias(cuerpo)[1]!['valorNuevo'] = invalido;
        expect(rechazos(cuerpo), JSON.stringify(invalido)).not.toBeNull();
      }
    });

    it('exige que cada registro apunte a un evento del mismo envio', () => {
      const cuerpo = cuerpoConDatos();
      auditorias(cuerpo)[0]!['eventoId'] = uuidDePrueba(99, 'd');
      expect(rechazos(cuerpo)).not.toBeNull();
    });

    it('rechaza identificadores repetidos y campos desconocidos', () => {
      const repetido = cuerpoConDatos();
      auditorias(repetido)[1]!['id'] = auditorias(repetido)[0]!['id'];
      expect(rechazos(repetido)).not.toBeNull();

      const extra = cuerpoConDatos();
      auditorias(extra)[0]!['usuarioId'] = uuidDePrueba(1, 'a');
      expect(rechazos(extra)).not.toBeNull();
    });

    it('admite hasta el maximo de registros y rechaza uno mas', () => {
      const cuerpo = cuerpoConDatos();
      const [base] = auditorias(cuerpo);
      const generar = (cantidad: number): Record<string, unknown>[] =>
        Array.from({ length: cantidad }, (_, i) => ({
          ...base,
          id: uuidDePrueba(i + 1000, '9'),
          valorAnterior: i.toString(),
          valorNuevo: `${i.toString()}x`,
        }));
      cuerpo.atencion['auditoria'] = generar(MAXIMO_AUDITORIAS);
      expect(rechazos(cuerpo)).toBeNull();
      cuerpo.atencion['auditoria'] = generar(MAXIMO_AUDITORIAS + 1);
      expect(rechazos(cuerpo)).not.toBeNull();
    });
  });

  it('los mensajes no repiten la fecha ni el peso recibidos', () => {
    const cuerpo = cuerpoConDatos();
    eventos(cuerpo)[1]!.inicio['nacimientoFecha'] = '1899-11-22';
    eventos(cuerpo)[1]!.inicio['pesoKg'] = 123.456;
    auditorias(cuerpo)[1]!['valorNuevo'] = 'x'.repeat(41);
    const texto = JSON.stringify(rechazos(cuerpo));
    expect(texto).not.toContain('1899-11-22');
    expect(texto).not.toContain('123.456');
    expect(texto).not.toContain('xxxxxxxxxx');
  });
});

describe('propiedades de la validacion de datos basicos', () => {
  it('toda fecha generada dentro del rango y todo peso de un decimal hasta 500 son validos', () => {
    fc.assert(
      fc.property(fechaNacimiento(), pesoKg(), (fecha, peso) => {
        expect(fechaNacimientoValida(fecha)).toBe(true);
        expect(pesoKgValido(peso)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('un peso con dos decimales significativos nunca es valido', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4999 }),
        fc.integer({ min: 1, max: 9 }),
        (decimas, centesima) => {
          expect(pesoKgValido((decimas * 10 + centesima) / 100)).toBe(false);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
