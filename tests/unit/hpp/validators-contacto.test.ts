/**
 * Validacion del evento de contacto con el Hospital Padrino (UoW-HU-13, contrato v5): el motivo es
 * uno de los dos del contrato, el detalle no admite claves extra, un contacto no se corrige ni lleva
 * versiones, el tope por atencion y que los mensajes no repitan lo recibido.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { MOTIVOS_CONTACTO, type AtencionDto } from '../../../src/domain/hpp/types.js';
import {
  MAXIMO_CONTACTOS,
  validarSincronizacionHpp,
} from '../../../src/http/validators/hpp.validators.js';
import {
  atencionDePrueba,
  conContacto,
  eventoContactoDePrueba,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';

type Cuerpo = { versionBase: string | null; atencion: Record<string, unknown> };
type EventoCrudo = Record<string, unknown> & { contacto: Record<string, unknown> };

const cuerpoCon = (atencion: unknown): Cuerpo => ({
  versionBase: null,
  atencion: structuredClone(atencion) as Record<string, unknown>,
});

const eventos = (cuerpo: Cuerpo): EventoCrudo[] => cuerpo.atencion['eventos'] as EventoCrudo[];
const contactoDe = (cuerpo: Cuerpo): EventoCrudo => {
  const evento = eventos(cuerpo).find((e) => e['clase'] === 'CONTACTO');
  if (!evento) {
    throw new Error('Datos de prueba incompletos');
  }
  return evento;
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

const conDetalle = (cambio: (evento: EventoCrudo) => void): string[] | null => {
  const cuerpo = cuerpoCon(conContacto(atencionDePrueba()));
  cambio(contactoDe(cuerpo));
  return rechazos(cuerpo);
};

describe('evento de contacto valido', () => {
  it('acepta el contacto de ejemplo y conserva sus campos', () => {
    const entrada = cuerpoCon(conContacto(atencionDePrueba()));
    const salida = validarSincronizacionHpp(entrada);
    expect(salida.atencion.eventos[1]).toEqual(eventos(entrada)[1]);
  });

  it.each(MOTIVOS_CONTACTO)('acepta el motivo %s', (motivo) => {
    expect(conDetalle((e) => (e.contacto['motivo'] = motivo))).toBeNull();
  });

  it('el contrato tiene exactamente dos motivos: la confirmacion y el estadio', () => {
    expect([...MOTIVOS_CONTACTO]).toEqual(['CONFIRMACION_HPP', 'ESTADIO']);
  });

  it('admite varios contactos, incluso con el mismo motivo', () => {
    const atencion = conContacto(conContacto(atencionDePrueba(), 1, 50), 2, 58);
    expect(rechazos(cuerpoCon(atencion))).toBeNull();
  });
});

describe('evento de contacto invalido', () => {
  it.each([
    ['un motivo desconocido', 'OTRO'],
    ['un motivo en minuscula', 'estadio'],
    ['un motivo vacio', ''],
    ['un motivo nulo', null],
    ['un numero', 3],
  ])('rechaza %s', (_nombre, motivo) => {
    expect(conDetalle((e) => (e.contacto['motivo'] = motivo))).not.toBeNull();
  });

  it('exige el motivo y no admite claves extra (ningun dato de la paciente)', () => {
    expect(conDetalle((e) => delete e.contacto['motivo'])).not.toBeNull();
    expect(conDetalle((e) => (e.contacto['numero'] = '3001234567'))).not.toBeNull();
    expect(conDetalle((e) => (e.contacto['resultado'] = 'contesto'))).not.toBeNull();
  });

  it('exige el detalle `contacto` y no admite el de otra clase', () => {
    expect(conDetalle((e) => delete (e as Record<string, unknown>)['contacto'])).not.toBeNull();
    expect(
      conDetalle((e) => ((e as Record<string, unknown>)['activacion'] = { equipoDefinido: true })),
    ).not.toBeNull();
  });

  it('un contacto no se corrige: ni apunta a otro evento ni lleva motivo de correccion', () => {
    const anterior = uuidDePrueba(7, '8');
    const mensajes = conDetalle((e) => {
      e['corrigeEventoId'] = anterior;
      e['motivoCorreccion'] = 'ESTADIO';
    });
    expect(mensajes?.join()).toContain('Un contacto no se corrige.');
    expect(
      conDetalle((e) => {
        e['motivoCorreccion'] = 'ESTADIO';
      }),
    ).not.toBeNull();
  });

  it.each(['parametroVersionId', 'contenidoVersionId'])(
    'no lleva %s: la base no tiene el catalogo que lo respalde',
    (clave) => {
      const mensajes = conDetalle((e) => {
        e[clave] = uuidDePrueba(1, 'e');
      });
      expect(mensajes?.join()).toContain('Un contacto no lleva version');
    },
  );

  it('el mensaje no repite el motivo recibido', () => {
    const mensajes = conDetalle((e) => (e.contacto['motivo'] = 'Paciente 123 sangrando'))?.join(
      ' ',
    );
    expect(mensajes).not.toContain('Paciente');
    expect(mensajes).not.toContain('123');
  });
});

describe('tope de contactos por atencion', () => {
  const conCantidad = (cantidad: number): Cuerpo => {
    let atencion: AtencionDto = atencionDePrueba();
    for (let n = 1; n <= cantidad; n += 1) {
      atencion = {
        ...atencion,
        eventos: [...atencion.eventos, eventoContactoDePrueba(n, 50 + (n % 9))],
      };
    }
    return cuerpoCon(atencion);
  };

  it('acepta el maximo y rechaza uno de mas', () => {
    expect(MAXIMO_CONTACTOS).toBe(50);
    expect(rechazos(conCantidad(MAXIMO_CONTACTOS))).toBeNull();
    expect(rechazos(conCantidad(MAXIMO_CONTACTOS + 1))?.join()).toContain(
      'contactos con el Hospital Padrino',
    );
  });
});
