/**
 * Validacion del evento de activacion del equipo (UoW-HU-11, contrato v4): el texto del lider
 * (una linea de hasta 40 caracteres, sin espacios de mas ni signos de marcado), la cadena de
 * correcciones, que no lleve version de parametros ni de contenido, el tope por atencion, la
 * auditoria del lider y que los mensajes no repitan el texto recibido. Las propiedades usan
 * `fast-check`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  liderValido,
  MAXIMO_ACTIVACIONES,
  validarSincronizacionHpp,
} from '../../../src/http/validators/hpp.validators.js';
import { liderTexto } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conActivacion,
  eventoActivacionDePrueba,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

type Cuerpo = { versionBase: string | null; atencion: Record<string, unknown> };
type EventoCrudo = Record<string, unknown> & { activacion: Record<string, unknown> };

const cuerpoCon = (atencion: unknown): Cuerpo => ({
  versionBase: null,
  atencion: structuredClone(atencion) as Record<string, unknown>,
});

const cuerpoConActivacion = (extra: Record<string, unknown> = {}): Cuerpo => {
  const cuerpo = cuerpoCon(conActivacion(atencionDePrueba()));
  Object.assign(activacionDe(cuerpo), extra);
  return cuerpo;
};

const eventos = (cuerpo: Cuerpo): EventoCrudo[] => cuerpo.atencion['eventos'] as EventoCrudo[];
const activacionDe = (cuerpo: Cuerpo): Record<string, unknown> => {
  const evento = eventos(cuerpo).find((e) => e['clase'] === 'HPP_ACTIVACION');
  if (!evento) {
    throw new Error('Datos de prueba incompletos');
  }
  return evento.activacion;
};

const rechazos = (cuerpo: unknown): string[] | null => {
  try {
    validarSincronizacionHpp(cuerpo);
    return null;
  } catch (error) {
    const { issues } = error as { issues: { path: (string | number)[]; message: string }[] };
    return issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  }
};

const conLider = (lider: unknown): string[] | null =>
  rechazos(cuerpoConActivacion({ lider }));

describe('evento de activacion valido', () => {
  it('acepta la activacion de ejemplo y conserva sus campos', () => {
    const entrada = cuerpoConActivacion();
    const salida = validarSincronizacionHpp(entrada);
    expect(salida.atencion.eventos[1]).toEqual(eventos(entrada)[1]);
  });

  it('acepta el lider en null (no se escribio) y el «Hecho» sin lider', () => {
    expect(conLider(null)).toBeNull();
    expect(rechazos(cuerpoConActivacion({ lider: null, equipoDefinido: true }))).toBeNull();
  });

  it('acepta el texto del lider con letras con tilde, digitos y los signos permitidos', () => {
    for (const lider of ['Dra. Pérez', 'Ñandú López', "O'Brien (anestesia)", 'Jefe 2/turno-3', 'A', '7']) {
      expect(conLider(lider)).toBeNull();
    }
  });

  it('acepta un texto de exactamente 40 caracteres y rechaza uno de 41', () => {
    expect(conLider('a'.repeat(40))).toBeNull();
    expect(conLider('a'.repeat(41))?.join()).toContain('lider');
  });

  it('exige las dos claves y no admite claves extra', () => {
    const sinLider = cuerpoConActivacion();
    delete activacionDe(sinLider)['lider'];
    expect(rechazos(sinLider)).not.toBeNull();
    const sinHecho = cuerpoConActivacion();
    delete activacionDe(sinHecho)['equipoDefinido'];
    expect(rechazos(sinHecho)).not.toBeNull();
    expect(rechazos(cuerpoConActivacion({ posicion: 'CABEZA' }))).not.toBeNull();
  });

  it('exige un booleano en «Hecho»', () => {
    expect(rechazos(cuerpoConActivacion({ equipoDefinido: 'si' }))).not.toBeNull();
    expect(rechazos(cuerpoConActivacion({ equipoDefinido: null }))).not.toBeNull();
  });
});

describe('texto del lider invalido', () => {
  it.each([
    ['vacio', ''],
    ['solo espacios', '   '],
    ['espacio al principio', ' Dra. Perez'],
    ['espacio al final', 'Dra. Perez '],
    ['espacios dobles', 'Dra.  Perez'],
    ['salto de linea', 'Dra.\nPerez'],
    ['tabulador', 'Dra.\tPerez'],
    ['signo de marcado', '<b>Perez</b>'],
    ['comilla doble', 'Dra "Perez"'],
    ['barra invertida', 'Dra\\Perez'],
    ['arroba', 'perez@hospital'],
    ['punto y coma', 'Perez; Gomez'],
    ['caracter nulo', 'Dra.\u0000Perez'],
    ['empieza con signo', '.Perez'],
    ['emoji', 'Perez 🚑'],
    ['numero en vez de texto', 12],
  ])('rechaza %s', (_nombre, lider) => {
    expect(conLider(lider)).not.toBeNull();
  });

  it('el mensaje no repite el texto recibido', () => {
    const secreto = '<script>Paciente 123</script>';
    const mensajes = conLider(secreto)?.join(' ') ?? '';
    expect(mensajes).not.toContain('Paciente');
    expect(mensajes).not.toContain('script');
  });

  it('propiedad: cualquier texto que cumple la regla se acepta y cualquiera con espacios de mas se rechaza', () => {
    fc.assert(
      fc.property(liderTexto(), (lider) => {
        expect(liderValido(lider)).toBe(true);
        expect(conLider(lider)).toBeNull();
        expect(conLider(` ${lider}`)).not.toBeNull();
        expect(conLider(`${lider} `)).not.toBeNull();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('propiedad: un texto de mas de 40 caracteres nunca se acepta', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 41, maxLength: 120 }), (texto) => {
        expect(liderValido(texto)).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('cadena de activaciones', () => {
  it('acepta que un evento corrija a otro de activacion con su motivo', () => {
    const base = conActivacion(atencionDePrueba(), 1, 55);
    const primero = base.eventos[base.eventos.length - 1];
    const atencion = conActivacion(
      base,
      2,
      56,
      { equipoDefinido: true },
      { id: primero?.id ?? '', motivo: 'EQUIPO_DEFINIDO' },
    );
    expect(rechazos(cuerpoCon(atencion))).toBeNull();
  });

  it('el motivo y el evento corregido van juntos', () => {
    const atencion = conActivacion(atencionDePrueba(), 2, 56, {}, { id: uuidDePrueba(1, '7'), motivo: 'x' });
    const cuerpo = cuerpoCon(atencion);
    const evento = eventos(cuerpo).find((e) => e['clase'] === 'HPP_ACTIVACION');
    if (evento) {
      evento['motivoCorreccion'] = null;
    }
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('no lleva version de parametros ni de contenido (el catalogo aun no se publica)', () => {
    for (const campo of ['parametroVersionId', 'contenidoVersionId']) {
      const cuerpo = cuerpoConActivacion();
      const evento = eventos(cuerpo).find((e) => e['clase'] === 'HPP_ACTIVACION');
      if (evento) {
        evento[campo] = uuidDePrueba(9, '1');
      }
      expect(rechazos(cuerpo)?.join()).toContain('parametroVersionId');
    }
  });

  it(`admite hasta ${MAXIMO_ACTIVACIONES.toString()} eventos de activacion y rechaza uno mas`, () => {
    const crear = (cuantos: number): unknown => {
      const base = atencionDePrueba();
      return {
        ...base,
        eventos: [
          ...base.eventos,
          ...Array.from({ length: cuantos }, (_unused, i) =>
            eventoActivacionDePrueba(100 + i, (i % 50) + 1),
          ),
        ],
      };
    };
    expect(rechazos(cuerpoCon(crear(MAXIMO_ACTIVACIONES)))).toBeNull();
    expect(rechazos(cuerpoCon(crear(MAXIMO_ACTIVACIONES + 1)))?.join()).toContain('activacion');
  });
});

describe('auditoria del lider', () => {
  const conAuditoria = (valorAnterior: string | null, valorNuevo: string | null): string[] | null => {
    const atencion = conActivacion(atencionDePrueba());
    const evento = atencion.eventos[atencion.eventos.length - 1];
    return rechazos(
      cuerpoCon({
        ...atencion,
        auditoria: [
          {
            id: uuidDePrueba(1, '9'),
            eventoId: evento?.id,
            campo: 'LIDER',
            valorAnterior,
            valorNuevo,
            ocurridoEn: '2026-12-03T15:55:00.000-05:00',
          },
        ],
      }),
    );
  };

  it('acepta el campo LIDER con valores que cumplen la regla del texto', () => {
    expect(conAuditoria(null, 'Dra. Perez')).toBeNull();
    expect(conAuditoria('Dra. Perez', 'Dr. Gomez')).toBeNull();
    expect(conAuditoria('Dra. Perez', null)).toBeNull();
  });

  it('rechaza valores del lider que no cumplen la regla del texto', () => {
    expect(conAuditoria(null, '<b>x</b>')).not.toBeNull();
    expect(conAuditoria(' Perez', 'Gomez')).not.toBeNull();
  });

  it('un cambio cambia algo: de vacio a vacio o de un valor a si mismo se rechaza', () => {
    expect(conAuditoria(null, null)).not.toBeNull();
    expect(conAuditoria('Perez', 'Perez')).not.toBeNull();
  });
});
