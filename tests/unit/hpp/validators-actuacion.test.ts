/**
 * Validacion del evento de actuacion (UoW-HU-14, contrato v6; UoW-HU-15 y UoW-HU-16, contrato v7): el
 * codigo es del catalogo y de su dominio, las causas 4T solo las lleva la seleccion del diagnostico 4T
 * (y esa seleccion no se anula), solo el
 * misoprostol lleva via y solo un medicamento lleva el numero de la administracion, un registro es
 * `realizada: true` y la anulacion de uno equivocado es `realizada: false` con el motivo fijo y un
 * registro del mismo envio con el mismo codigo, via y numero que nadie mas anule; el detalle no admite
 * claves extra, no lleva versiones, el tope por atencion y que los mensajes no repitan lo recibido.
 *
 * @author Jorge Vidal Orozco
 * @version 1.1.0
 */
import { describe, expect, it } from 'vitest';
import {
  CAUSAS_4T,
  CODIGOS_ACTUACION,
  CODIGOS_ACTUACION_MEDICAMENTO,
  DOMINIO_DE_CODIGO_ACTUACION,
  VIAS_ACTUACION,
  type AtencionDto,
} from '../../../src/domain/hpp/types.js';
import {
  MAXIMO_ACTUACIONES,
  validarSincronizacionHpp,
} from '../../../src/http/validators/hpp.validators.js';
import {
  atencionDePrueba,
  conActuacion,
  eventoActuacionDePrueba,
} from '../../helpers/hpp-in-memory.js';

type Cuerpo = { versionBase: string | null; atencion: Record<string, unknown> };
type EventoCrudo = Record<string, unknown> & { actuacion: Record<string, unknown> };

const cuerpoCon = (atencion: unknown): Cuerpo => ({
  versionBase: null,
  atencion: structuredClone(atencion) as Record<string, unknown>,
});

const eventos = (cuerpo: Cuerpo): EventoCrudo[] => cuerpo.atencion['eventos'] as EventoCrudo[];
const actuacionDe = (cuerpo: Cuerpo): EventoCrudo => {
  const evento = eventos(cuerpo).find((e) => e['clase'] === 'ACTUACION');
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
  const cuerpo = cuerpoCon(conActuacion(atencionDePrueba()));
  cambio(actuacionDe(cuerpo));
  return rechazos(cuerpo);
};

const dosis = { codigo: 'OXITOCINA', dosisOrdinal: 1 } as const;

describe('evento de actuacion valido', () => {
  it('acepta el paso de ejemplo y conserva sus campos', () => {
    const entrada = cuerpoCon(conActuacion(atencionDePrueba()));
    const salida = validarSincronizacionHpp(entrada);
    expect(salida.atencion.eventos[1]).toEqual(eventos(entrada)[1]);
  });

  it.each(CODIGOS_ACTUACION)('acepta el codigo %s con su via y su numero', (codigo) => {
    const medicamento = (CODIGOS_ACTUACION_MEDICAMENTO as readonly string[]).includes(codigo);
    const atencion = conActuacion(atencionDePrueba(), 1, 52, {
      dominio: DOMINIO_DE_CODIGO_ACTUACION[codigo],
      codigo,
      via: codigo === 'MISOPROSTOL' ? 'SUBLINGUAL' : null,
      dosisOrdinal: medicamento ? 1 : null,
    });
    expect(rechazos(cuerpoCon(atencion))).toBeNull();
  });

  it.each(VIAS_ACTUACION)('acepta la via %s del misoprostol', (via) => {
    const atencion = conActuacion(atencionDePrueba(), 1, 52, {
      codigo: 'MISOPROSTOL',
      via,
      dosisOrdinal: 1,
    });
    expect(rechazos(cuerpoCon(atencion))).toBeNull();
  });

  it('el catalogo tiene los doce codigos de HPP_AB_CDE y los tres de HPP_SEGUNDA_LINEA', () => {
    expect(CODIGOS_ACTUACION).toHaveLength(15);
    expect(
      CODIGOS_ACTUACION.filter((c) => DOMINIO_DE_CODIGO_ACTUACION[c] === 'HPP_AB_CDE'),
    ).toHaveLength(12);
    expect(
      CODIGOS_ACTUACION.filter((c) => DOMINIO_DE_CODIGO_ACTUACION[c] === 'HPP_SEGUNDA_LINEA'),
    ).toEqual(['TANN', 'COMPRESION_EXTERNA_DE_LA_AORTA', 'BALON_HEMOSTATICO']);
    expect([...CAUSAS_4T]).toEqual(['TONO', 'TRAUMA', 'TEJIDO', 'TROMBINA']);
    expect([...CODIGOS_ACTUACION_MEDICAMENTO]).toEqual([
      'OXITOCINA',
      'METILERGONOVINA',
      'MISOPROSTOL',
      'ACIDO_TRANEXAMICO',
    ]);
    expect([...VIAS_ACTUACION]).toEqual(['SUBLINGUAL', 'INTRARRECTAL']);
  });

  it('admite varias dosis del mismo medicamento y el mismo paso despues de una anulacion', () => {
    let atencion: AtencionDto = conActuacion(atencionDePrueba(), 1, 52, dosis);
    atencion = conActuacion(atencion, 2, 56, { ...dosis, dosisOrdinal: 2 });
    atencion = conActuacion(atencion, 3, 53);
    const paso = eventoActuacionDePrueba(3, 53);
    atencion = conActuacion(atencion, 4, 54, {}, paso);
    atencion = conActuacion(atencion, 5, 55);
    expect(rechazos(cuerpoCon(atencion))).toBeNull();
  });
});

describe('evento de actuacion invalido', () => {
  it.each([
    ['un codigo desconocido', 'OTRO'],
    ['un codigo en minuscula', 'oxitocina'],
    ['un codigo vacio', ''],
    ['un codigo de otro dominio', 'PARTO'],
  ])('rechaza %s', (_, codigo) => {
    expect(conDetalle((e) => (e.actuacion['codigo'] = codigo))).not.toBeNull();
  });

  it('rechaza un dominio que no es de actuacion', () => {
    expect(conDetalle((e) => (e.actuacion['dominio'] = 'HPP_AVANZADO'))).not.toBeNull();
  });

  it.each([
    ['una via desconocida', { codigo: 'MISOPROSTOL', via: 'ORAL', dosisOrdinal: 1 }],
    ['el misoprostol sin via', { codigo: 'MISOPROSTOL', via: null, dosisOrdinal: 1 }],
    [
      'una via en un medicamento que no es misoprostol',
      { codigo: 'OXITOCINA', via: 'SUBLINGUAL', dosisOrdinal: 1 },
    ],
    ['una via en un paso', { codigo: 'VIA_AEREA_PERMEABLE', via: 'SUBLINGUAL' }],
    ['un medicamento sin numero', { codigo: 'OXITOCINA', dosisOrdinal: null }],
    ['un numero en un paso', { codigo: 'ACCESOS_VENOSOS', dosisOrdinal: 1 }],
    ['el numero cero', { codigo: 'OXITOCINA', dosisOrdinal: 0 }],
    ['un numero mayor al tope', { codigo: 'OXITOCINA', dosisOrdinal: MAXIMO_ACTUACIONES + 1 }],
    ['un numero con decimales', { codigo: 'OXITOCINA', dosisOrdinal: 1.5 }],
    ['un numero en texto', { codigo: 'OXITOCINA', dosisOrdinal: '1' }],
  ])('rechaza %s', (_, cambio) => {
    expect(conDetalle((e) => Object.assign(e.actuacion, cambio))).not.toBeNull();
  });

  it.each([
    ['dosis', 5],
    ['unidad', 'mg'],
    ['detalle', 'texto'],
    ['paciente', 'x'],
  ])(
    'rechaza la clave extra `%s` (no viaja la dosis ni ningun dato de la paciente)',
    (clave, valor) => {
      expect(conDetalle((e) => (e.actuacion[clave] = valor))).not.toBeNull();
    },
  );

  it.each(['dominio', 'codigo', 'realizada', 'via', 'dosisOrdinal', 'causas'])(
    'exige la clave `%s`',
    (clave) => {
      expect(conDetalle((e) => delete e.actuacion[clave])).not.toBeNull();
    },
  );

  it('rechaza un registro con `realizada` falso que no corrige a nadie', () => {
    expect(conDetalle((e) => (e.actuacion['realizada'] = false))).not.toBeNull();
  });

  it('no lleva version de parametros ni de contenido', () => {
    expect(
      conDetalle((e) => (e['parametroVersionId'] = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')),
    ).not.toBeNull();
    expect(
      conDetalle((e) => (e['contenidoVersionId'] = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')),
    ).not.toBeNull();
  });

  it('no repite el valor recibido en los mensajes', () => {
    const secreto = 'VALOR-SECRETO-DE-PRUEBA';
    const mensajes = conDetalle((e) => (e.actuacion['codigo'] = secreto));
    expect(JSON.stringify(mensajes)).not.toContain(secreto);
  });
});

describe('anulacion de una actuacion', () => {
  const registro = eventoActuacionDePrueba(1, 52, {
    codigo: 'MISOPROSTOL',
    via: 'SUBLINGUAL',
    dosisOrdinal: 1,
  });
  const base = (): AtencionDto =>
    conActuacion(atencionDePrueba(), 1, 52, {
      codigo: 'MISOPROSTOL',
      via: 'SUBLINGUAL',
      dosisOrdinal: 1,
    });
  const anula = (
    atencion: AtencionDto,
    n: number,
    extra: Parameters<typeof conActuacion>[3] = {},
  ): AtencionDto =>
    conActuacion(
      atencion,
      n,
      54,
      { codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1, ...extra },
      registro,
    );

  it('acepta la anulacion de un registro del mismo envio con el mismo codigo, via y numero', () => {
    expect(rechazos(cuerpoCon(anula(base(), 2)))).toBeNull();
  });

  it('lleva el motivo fijo ERROR_DE_REGISTRO y ningun otro', () => {
    const cuerpo = cuerpoCon(anula(base(), 2));
    eventos(cuerpo)[2]!['motivoCorreccion'] = 'Otro motivo';
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('rechaza una anulacion con `realizada` verdadero', () => {
    expect(rechazos(cuerpoCon(anula(base(), 2, { realizada: true })))).not.toBeNull();
  });

  it('rechaza una anulacion que senala un evento que no esta en el envio', () => {
    const sinRegistro = conActuacion(
      atencionDePrueba(),
      2,
      54,
      { codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1 },
      registro,
    );
    expect(rechazos(cuerpoCon(sinRegistro))).not.toBeNull();
  });

  it.each([
    ['otro codigo', { codigo: 'OXITOCINA', via: null }],
    ['otra via', { via: 'INTRARRECTAL' }],
    ['otro numero', { dosisOrdinal: 2 }],
  ] as const)('rechaza una anulacion con %s', (_, extra) => {
    expect(rechazos(cuerpoCon(anula(base(), 2, extra)))).not.toBeNull();
  });

  it('rechaza una segunda anulacion del mismo registro', () => {
    expect(rechazos(cuerpoCon(anula(anula(base(), 2), 3)))).not.toBeNull();
  });

  it('rechaza una anulacion de otra anulacion y una que senala a otra clase de evento', () => {
    const anulacion = eventoActuacionDePrueba(
      2,
      54,
      { codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1 },
      registro,
    );
    const deAnulacion = conActuacion(
      anula(base(), 2),
      3,
      55,
      { codigo: 'MISOPROSTOL', via: 'SUBLINGUAL', dosisOrdinal: 1 },
      anulacion,
    );
    expect(rechazos(cuerpoCon(deAnulacion))).not.toBeNull();
    const aInicio = cuerpoCon(base());
    const inicio = eventos(aInicio)[0]!;
    const evento = eventos(aInicio)[1]!;
    evento['corrigeEventoId'] = inicio['id'];
    evento['motivoCorreccion'] = 'ERROR_DE_REGISTRO';
    evento['actuacion']['realizada'] = false;
    expect(rechazos(aInicio)).not.toBeNull();
  });
});

describe('tope de actuaciones por atencion', () => {
  const conMuchas = (cantidad: number): AtencionDto => {
    let atencion: AtencionDto = atencionDePrueba();
    for (let n = 1; n <= cantidad; n += 1) {
      atencion = conActuacion(atencion, n, 52, { codigo: 'OXITOCINA', dosisOrdinal: n });
    }
    return atencion;
  };

  it(`admite ${MAXIMO_ACTUACIONES.toString()} y rechaza una mas`, () => {
    expect(rechazos(cuerpoCon(conMuchas(MAXIMO_ACTUACIONES)))).toBeNull();
    expect(rechazos(cuerpoCon(conMuchas(MAXIMO_ACTUACIONES + 1)))).not.toBeNull();
  });
});

describe('causas 4T y medidas de segunda linea (contrato v7)', () => {
  const seleccion = (causas: unknown): string[] | null =>
    conDetalle((e) => Object.assign(e.actuacion, { codigo: 'DIAGNOSTICO_4T', causas }));

  it.each([
    ['una causa', ['TONO']],
    ['varias causas en cualquier orden', ['TROMBINA', 'TONO', 'TEJIDO']],
    ['las cuatro causas', ['TONO', 'TRAUMA', 'TEJIDO', 'TROMBINA']],
    ['ninguna causa (se desmarcaron todas)', []],
  ])('acepta la seleccion con %s', (_, causas) => {
    expect(seleccion(causas)).toBeNull();
  });

  it('acepta el «Hecho» del paso D sin causas y evitar la hipotermia', () => {
    expect(seleccion(null)).toBeNull();
    expect(
      conDetalle((e) => Object.assign(e.actuacion, { codigo: 'EVITAR_HIPOTERMIA' })),
    ).toBeNull();
  });

  it.each([
    ['una causa repetida', ['TONO', 'TONO']],
    ['una causa desconocida', ['OTRA']],
    ['una causa en minuscula', ['tono']],
    ['mas de cuatro causas', ['TONO', 'TRAUMA', 'TEJIDO', 'TROMBINA', 'TONO']],
    ['un texto en lugar de la lista', 'TONO'],
  ])('rechaza la seleccion con %s', (_, causas) => {
    expect(seleccion(causas)).not.toBeNull();
  });

  it.each([
    ['una dosis de oxitocina', { codigo: 'OXITOCINA', dosisOrdinal: 1 }],
    ['un paso de la via aerea', { codigo: 'VIA_AEREA_PERMEABLE' }],
    ['una medida de segunda linea', { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'TANN' }],
  ])('rechaza causas en %s', (_, cambio) => {
    const rechazo = conDetalle((e) => Object.assign(e.actuacion, cambio, { causas: ['TONO'] }));
    expect(rechazo).not.toBeNull();
    expect(rechazo?.join(' ')).toContain('actuacion.causas');
  });

  it.each([
    ['el TANN', 'TANN'],
    ['la compresion externa de la aorta', 'COMPRESION_EXTERNA_DE_LA_AORTA'],
    ['el balon hemostatico', 'BALON_HEMOSTATICO'],
  ])('acepta %s en HPP_SEGUNDA_LINEA y lo rechaza en HPP_AB_CDE', (_, codigo) => {
    expect(
      conDetalle((e) => Object.assign(e.actuacion, { dominio: 'HPP_SEGUNDA_LINEA', codigo })),
    ).toBeNull();
    const rechazo = conDetalle((e) =>
      Object.assign(e.actuacion, { dominio: 'HPP_AB_CDE', codigo }),
    );
    expect(rechazo?.join(' ')).toContain('actuacion.dominio');
  });

  it('rechaza un codigo de HPP_AB_CDE en HPP_SEGUNDA_LINEA', () => {
    const rechazo = conDetalle((e) =>
      Object.assign(e.actuacion, {
        dominio: 'HPP_SEGUNDA_LINEA',
        codigo: 'OXITOCINA',
        dosisOrdinal: 1,
      }),
    );
    expect(rechazo?.join(' ')).toContain('actuacion.dominio');
  });

  it('rechaza una anulacion con causas', () => {
    const registro = eventoActuacionDePrueba(1, 52, { codigo: 'DIAGNOSTICO_4T', causas: ['TONO'] });
    const anulacion = eventoActuacionDePrueba(
      2,
      54,
      { codigo: 'DIAGNOSTICO_4T', causas: ['TONO'] },
      registro,
    );
    const atencion = atencionDePrueba();
    const rechazo = rechazos(
      cuerpoCon({ ...atencion, eventos: [...atencion.eventos, registro, anulacion] }),
    );
    expect(rechazo?.join(' ')).toContain('actuacion.causas');
  });

  it('no se anula una seleccion de causas: la ultima vale; el «Hecho» del paso D si', () => {
    const atencion = atencionDePrueba();
    const seleccionDeCausas = eventoActuacionDePrueba(1, 52, {
      codigo: 'DIAGNOSTICO_4T',
      causas: ['TONO'],
    });
    const anulaSeleccion = eventoActuacionDePrueba(
      2,
      54,
      { codigo: 'DIAGNOSTICO_4T' },
      seleccionDeCausas,
    );
    expect(
      rechazos(
        cuerpoCon({
          ...atencion,
          eventos: [...atencion.eventos, seleccionDeCausas, anulaSeleccion],
        }),
      ),
    ).not.toBeNull();
    const hecho = eventoActuacionDePrueba(3, 55, { codigo: 'DIAGNOSTICO_4T' });
    const anulaHecho = eventoActuacionDePrueba(4, 56, { codigo: 'DIAGNOSTICO_4T' }, hecho);
    expect(
      rechazos(cuerpoCon({ ...atencion, eventos: [...atencion.eventos, hecho, anulaHecho] })),
    ).toBeNull();
  });

  it('una anulacion de un paso de segunda linea senala un registro del mismo codigo', () => {
    const atencion = atencionDePrueba();
    const tann = eventoActuacionDePrueba(1, 52, { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'TANN' });
    const anulaTann = eventoActuacionDePrueba(
      2,
      54,
      { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'TANN' },
      tann,
    );
    expect(
      rechazos(cuerpoCon({ ...atencion, eventos: [...atencion.eventos, tann, anulaTann] })),
    ).toBeNull();
    const otraMedida = eventoActuacionDePrueba(
      3,
      55,
      { dominio: 'HPP_SEGUNDA_LINEA', codigo: 'BALON_HEMOSTATICO' },
      tann,
    );
    expect(
      rechazos(cuerpoCon({ ...atencion, eventos: [...atencion.eventos, tann, otraMedida] })),
    ).not.toBeNull();
  });
});
