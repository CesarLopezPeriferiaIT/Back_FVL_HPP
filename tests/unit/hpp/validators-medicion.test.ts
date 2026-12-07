/**
 * Validacion del evento de medicion (UoW-HU-03, E-08): enumeraciones cerradas, enteros, un
 * decimal, techos absolutos (D3-12), TAS > TAD, medicion que no se corrige, tope de mediciones por
 * atencion y mensajes que no repiten los valores recibidos. Las propiedades usan `fast-check`.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAXIMO_MEDICIONES,
  TECHOS_MEDICION,
  validarSincronizacionHpp,
} from '../../../src/http/validators/hpp.validators.js';
import { medicion as medicionArbitraria } from '../../helpers/hpp-arbitraries.js';
import {
  atencionDePrueba,
  conMedicion,
  eventoMedicionDePrueba,
  uuidDePrueba,
} from '../../helpers/hpp-in-memory.js';
import { NUM_RUNS } from '../../helpers/property.js';

type Cuerpo = { versionBase: string | null; atencion: Record<string, unknown> };
type EventoCrudo = Record<string, unknown> & { medicion: Record<string, unknown> };

const cuerpoConMedicion = (extra: Record<string, unknown> = {}): Cuerpo => {
  const cuerpo: Cuerpo = {
    versionBase: null,
    atencion: structuredClone(conMedicion(atencionDePrueba())) as unknown as Record<
      string,
      unknown
    >,
  };
  Object.assign(medicionDe(cuerpo), extra);
  return cuerpo;
};

const eventos = (cuerpo: Cuerpo): EventoCrudo[] => cuerpo.atencion['eventos'] as EventoCrudo[];
const eventoDe = (cuerpo: Cuerpo): EventoCrudo => {
  const evento = eventos(cuerpo).find((e) => e['clase'] === 'HPP_MEDICION');
  if (!evento) {
    throw new Error('Datos de prueba incompletos');
  }
  return evento;
};
const medicionDe = (cuerpo: Cuerpo): Record<string, unknown> => eventoDe(cuerpo).medicion;

const rechazos = (cuerpo: unknown): string[] | null => {
  try {
    validarSincronizacionHpp(cuerpo);
    return null;
  } catch (error) {
    const { issues } = error as { issues: { path: (string | number)[]; message: string }[] };
    return issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  }
};

const conCampos = (extra: Record<string, unknown>): string[] | null =>
  rechazos(cuerpoConMedicion(extra));

describe('medicion valida', () => {
  it('acepta la medicion de ejemplo y conserva todos sus campos', () => {
    const entrada = cuerpoConMedicion();
    const salida = validarSincronizacionHpp(entrada);
    expect(salida.atencion.eventos).toHaveLength(2);
    expect(salida.atencion.eventos[1]).toEqual(eventos(entrada)[1]);
  });

  it('acepta una medicion solo con los datos obligatorios (los opcionales en null)', () => {
    const minimos = {
      metodo: null,
      tonoAnormal: null,
      temperaturaC: null,
      sensorio: null,
      perfusion: null,
      llenadoCapilar: null,
      hemoglobinaEstado: null,
      hemoglobinaGdl: null,
      colapsoCoagulopatia: null,
    };
    expect(conCampos(minimos)).toBeNull();
  });

  it('un cuerpo con solo eventos de inicio (version 2) sigue siendo valido', () => {
    expect(rechazos({ versionBase: null, atencion: atencionDePrueba() })).toBeNull();
  });

  it('acepta cualquier medicion que genera el arbitrario del contrato', () => {
    fc.assert(
      fc.property(medicionArbitraria(), (medicion) => {
        const cuerpo = cuerpoConMedicion();
        eventoDe(cuerpo).medicion = medicion as unknown as Record<string, unknown>;
        expect(rechazos(cuerpo)).toBeNull();
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('enumeraciones cerradas', () => {
  it.each([
    ['metodo', 'BOLSA'],
    ['tiempoSangrado', 'MAS_DE_2H'],
    ['sensorio', 'DORMIDA'],
    ['perfusion', 'ROJA'],
    ['llenadoCapilar', 'MAS_DE_5_SEG'],
    ['hemoglobinaEstado', 'ALTA'],
  ])('rechaza un valor desconocido en %s', (campo, valor) => {
    const motivos = conCampos({ [campo]: valor });
    expect(motivos).not.toBeNull();
    expect(motivos?.some((m) => m.includes(campo))).toBe(true);
  });

  it.each(['metodo', 'sensorio', 'perfusion', 'llenadoCapilar', 'hemoglobinaEstado'])(
    'admite null en %s pero no un texto vacio',
    (campo) => {
      expect(conCampos({ [campo]: null })).toBeNull();
      expect(conCampos({ [campo]: '' })).not.toBeNull();
    },
  );

  it('tiempoSangrado es obligatorio: no admite null', () => {
    expect(conCampos({ tiempoSangrado: null })).not.toBeNull();
  });

  it('es sensible a mayusculas: las enumeraciones del contrato van en mayuscula', () => {
    expect(conCampos({ metodo: 'bolsa_graduada' })).not.toBeNull();
  });
});

describe('enteros y techos absolutos (D3-12)', () => {
  it('sangradoMl: acepta 0 y 10.000 y rechaza -1 y 10.001', () => {
    expect(conCampos({ sangradoMl: 0 })).toBeNull();
    expect(conCampos({ sangradoMl: TECHOS_MEDICION.sangradoMlMaximo })).toBeNull();
    expect(conCampos({ sangradoMl: -1 })).not.toBeNull();
    expect(conCampos({ sangradoMl: TECHOS_MEDICION.sangradoMlMaximo + 1 })).not.toBeNull();
  });

  it('tas: acepta de 2 (con TAD 1) a 300 y rechaza 301', () => {
    expect(conCampos({ tas: 2, tad: 1 })).toBeNull();
    expect(conCampos({ tas: TECHOS_MEDICION.presionMaxima, tad: 60 })).toBeNull();
    expect(conCampos({ tas: TECHOS_MEDICION.presionMaxima + 1, tad: 60 })).not.toBeNull();
    expect(conCampos({ tas: 0, tad: 1 })).not.toBeNull();
  });

  it('tad: acepta de 1 a 299 (con TAS 300) y rechaza 0 y 301', () => {
    expect(conCampos({ tas: 100, tad: 1 })).toBeNull();
    expect(conCampos({ tas: 300, tad: 299 })).toBeNull();
    expect(conCampos({ tas: 100, tad: 0 })).not.toBeNull();
    expect(conCampos({ tas: 300, tad: TECHOS_MEDICION.presionMaxima + 1 })).not.toBeNull();
  });

  it('fc: acepta 1 y 300 y rechaza 0 y 301', () => {
    expect(conCampos({ fc: 1 })).toBeNull();
    expect(conCampos({ fc: TECHOS_MEDICION.frecuenciaCardiacaMaxima })).toBeNull();
    expect(conCampos({ fc: 0 })).not.toBeNull();
    expect(conCampos({ fc: TECHOS_MEDICION.frecuenciaCardiacaMaxima + 1 })).not.toBeNull();
  });

  it('la diastolica admite hasta 299 cuando la sistolica es 300', () => {
    expect(conCampos({ tas: 300, tad: 299 })).toBeNull();
    expect(conCampos({ tas: 300, tad: 300 })).not.toBeNull();
  });

  it.each([
    ['sangradoMl', 600.5],
    ['tas', 100.2],
    ['tad', 60.1],
    ['fc', 110.5],
  ])('%s no admite decimales', (campo, valor) => {
    expect(conCampos({ [campo]: valor })).not.toBeNull();
  });

  it.each(['sangradoMl', 'tas', 'tad', 'fc'])('%s es obligatorio y numerico', (campo) => {
    expect(conCampos({ [campo]: null })).not.toBeNull();
    expect(conCampos({ [campo]: '100' })).not.toBeNull();
    expect(conCampos({ [campo]: Number.NaN })).not.toBeNull();
  });
});

describe('un decimal en temperatura y hemoglobina (D3-12)', () => {
  it.each([
    ['temperaturaC', TECHOS_MEDICION.temperaturaMinimaC, TECHOS_MEDICION.temperaturaMaximaC],
    ['hemoglobinaGdl', TECHOS_MEDICION.hemoglobinaMinimaGdl, TECHOS_MEDICION.hemoglobinaMaximaGdl],
  ])('%s: acepta el minimo y el maximo y rechaza lo que los pasa', (campo, minimo, maximo) => {
    expect(conCampos({ [campo]: minimo })).toBeNull();
    expect(conCampos({ [campo]: maximo })).toBeNull();
    expect(conCampos({ [campo]: minimo - 0.1 })).not.toBeNull();
    expect(conCampos({ [campo]: maximo + 0.1 })).not.toBeNull();
  });

  it.each([
    ['temperaturaC', 36.55],
    ['temperaturaC', 36.05],
    ['hemoglobinaGdl', 9.25],
  ])('%s no admite mas de un decimal (%s)', (campo, valor) => {
    expect(conCampos({ [campo]: valor })).not.toBeNull();
  });

  it('acepta los valores con un decimal que se escriben distinto en coma flotante', () => {
    for (const valor of [36.1, 36.7, 37.3, 38.9, 32.3, 42.9]) {
      expect(conCampos({ temperaturaC: valor })).toBeNull();
    }
  });

  it('ambos son opcionales: aceptan null', () => {
    expect(conCampos({ temperaturaC: null, hemoglobinaGdl: null })).toBeNull();
  });
});

describe('TAS mayor que TAD (CK_mat_hpp_medicion_13)', () => {
  it('rechaza una diastolica igual o mayor que la sistolica y senala la diastolica', () => {
    for (const [tas, tad] of [
      [100, 100],
      [100, 101],
      [60, 100],
    ] as const) {
      const motivos = conCampos({ tas, tad });
      expect(motivos?.some((m) => m.includes('tad'))).toBe(true);
    }
  });

  it('acepta una diastolica menor que la sistolica', () => {
    expect(conCampos({ tas: 100, tad: 99 })).toBeNull();
  });

  it('propiedad: toda pareja con TAD >= TAS se rechaza y toda con TAD < TAS se acepta', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 300 }),
        fc.integer({ min: 1, max: 300 }),
        (tas, tad) => {
          const resultado = conCampos({ tas, tad });
          expect(resultado === null).toBe(tas > tad);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('version de reglas', () => {
  it('es obligatoria, no vacia y de hasta 60 caracteres', () => {
    expect(conCampos({ versionReglas: 'a'.repeat(60) })).toBeNull();
    expect(conCampos({ versionReglas: 'a'.repeat(61) })).not.toBeNull();
    expect(conCampos({ versionReglas: '' })).not.toBeNull();
    expect(conCampos({ versionReglas: null })).not.toBeNull();
  });

  it('no admite caracteres nulos', () => {
    expect(conCampos({ versionReglas: 'HPP\u0000X' })).not.toBeNull();
  });
});

describe('forma estricta del evento de medicion', () => {
  it('rechaza una clave desconocida o una clave que falta en medicion', () => {
    expect(conCampos({ fr: 20 })).not.toBeNull();
    expect(conCampos({ indiceDeShock: 1.1 })).not.toBeNull();
    const cuerpo = cuerpoConMedicion();
    delete medicionDe(cuerpo)['sangradoMl'];
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('las opcionales deben viajar: una opcional ausente (no null) se rechaza', () => {
    const cuerpo = cuerpoConMedicion();
    delete medicionDe(cuerpo)['temperaturaC'];
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('el resultado calculado no viaja: indice de shock, estadio y diagnostico se rechazan', () => {
    for (const calculado of ['ic', 'estadio', 'diagnostico', 'resultado', 'criterio']) {
      expect(conCampos({ [calculado]: 1 })).not.toBeNull();
    }
  });

  it('el evento de medicion no puede traer el detalle de inicio ni al reves', () => {
    const conInicio = cuerpoConMedicion();
    Object.assign(eventoDe(conInicio), {
      inicio: { complejidad: 'BAJA', nacimientoFecha: null, pesoKg: null },
    });
    expect(rechazos(conInicio)).not.toBeNull();

    const sinDetalle = cuerpoConMedicion();
    delete (eventoDe(sinDetalle) as Record<string, unknown>)['medicion'];
    expect(rechazos(sinDetalle)).not.toBeNull();

    const inicioConMedicion = cuerpoConMedicion();
    const inicio = eventos(inicioConMedicion).find((e) => e['clase'] === 'HPP_INICIO');
    Object.assign(inicio ?? {}, { medicion: medicionDe(inicioConMedicion) });
    expect(rechazos(inicioConMedicion)).not.toBeNull();
  });

  it('rechaza una clase de evento que el servicio todavia no guarda', () => {
    const cuerpo = cuerpoConMedicion();
    eventoDe(cuerpo)['clase'] = 'HPP_DECISION';
    expect(rechazos(cuerpo)).not.toBeNull();
  });
});

describe('la medicion no se corrige y no lleva versiones del catalogo', () => {
  it('rechaza una medicion que corrige otro evento', () => {
    const cuerpo = cuerpoConMedicion();
    const inicio = eventos(cuerpo).find((e) => e['clase'] === 'HPP_INICIO');
    Object.assign(eventoDe(cuerpo), {
      corrigeEventoId: inicio?.['id'],
      motivoCorreccion: 'CAMBIO',
    });
    const motivos = rechazos(cuerpo);
    expect(motivos?.some((m) => m.includes('corrigeEventoId'))).toBe(true);
  });

  it('rechaza version de parametros o de contenido en una medicion', () => {
    for (const campo of ['parametroVersionId', 'contenidoVersionId']) {
      const cuerpo = cuerpoConMedicion();
      eventoDe(cuerpo)[campo] = uuidDePrueba(7, '7');
      expect(rechazos(cuerpo)).not.toBeNull();
    }
  });
});

describe('tope de mediciones por atencion (D3-08)', () => {
  const conMediciones = (cantidad: number): Cuerpo => {
    const base = atencionDePrueba();
    const mediciones = Array.from({ length: cantidad }, (_, i) =>
      eventoMedicionDePrueba(i + 1, 50 + (i % 9)),
    );
    return {
      versionBase: null,
      atencion: structuredClone({
        ...base,
        eventos: [...base.eventos, ...mediciones],
      }),
    };
  };

  it('acepta 200 mediciones y rechaza 201', () => {
    expect(MAXIMO_MEDICIONES).toBe(200);
    expect(rechazos(conMediciones(MAXIMO_MEDICIONES))).toBeNull();
    const motivos = rechazos(conMediciones(MAXIMO_MEDICIONES + 1));
    expect(motivos?.some((m) => m.startsWith('atencion.eventos'))).toBe(true);
  });

  it('rechaza dos mediciones con el mismo identificador', () => {
    const cuerpo = conMediciones(2);
    eventos(cuerpo)[2]!['id'] = eventos(cuerpo)[1]!['id'];
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('el nivel de complejidad solo se compara entre eventos de inicio', () => {
    // Una medicion no tiene complejidad: no puede romper la regla del nivel del hospital.
    expect(rechazos(cuerpoConMedicion())).toBeNull();
  });
});

describe('los mensajes no repiten valores recibidos', () => {
  it('ni el volumen, ni la presion, ni la version de reglas aparecen en el mensaje', () => {
    const cuerpo = cuerpoConMedicion({
      sangradoMl: 98765,
      tas: 777,
      tad: 888,
      versionReglas: 'VERSION-SECRETA-123'.repeat(5),
    });
    const texto = (rechazos(cuerpo) ?? []).join('|');
    expect(texto.length).toBeGreaterThan(0);
    for (const valor of ['98765', '777', '888', 'VERSION-SECRETA-123']) {
      expect(texto).not.toContain(valor);
    }
  });
});
