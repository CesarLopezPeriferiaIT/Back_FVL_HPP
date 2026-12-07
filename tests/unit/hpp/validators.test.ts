/**
 * Ejemplos de la validacion del cuerpo del PUT de sincronizacion: lo que acepta y cada razon por la
 * que rechaza, sin repetir nunca el valor recibido en el mensaje.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import {
  atencionIdSchema,
  claveDeIdempotenciaSchema,
  fechaIsoValida,
  MAXIMO_EVENTOS,
  validarSincronizacionHpp,
} from '../../../src/http/validators/hpp.validators.js';
import { atencionDePrueba, uuidDePrueba } from '../../helpers/hpp-in-memory.js';

const cuerpoValido = (): { versionBase: string | null; atencion: Record<string, unknown> } => ({
  versionBase: null,
  atencion: structuredClone(atencionDePrueba()) as unknown as Record<string, unknown>,
});

/** Mensajes de la validacion de un cuerpo, o `null` si lo acepta. */
const rechazos = (cuerpo: unknown): string[] | null => {
  try {
    validarSincronizacionHpp(cuerpo);
    return null;
  } catch (error) {
    const { issues } = error as { issues: { path: (string | number)[]; message: string }[] };
    return issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  }
};

describe('fechaIsoValida', () => {
  it.each([
    '2026-12-03T15:42:10.123-05:00',
    '2026-12-03T15:42:10Z',
    '2024-02-29T00:00:00.5+14:00',
    '2026-12-03T23:59:59.999+00:00',
  ])('acepta %s', (valor: string) => {
    expect(fechaIsoValida(valor)).toBe(true);
  });

  it.each([
    '2026-02-30T10:00:00Z',
    '2025-02-29T10:00:00Z',
    '2026-13-01T10:00:00Z',
    '2026-12-03T24:00:00Z',
    '2026-12-03T10:60:00Z',
    '2026-12-03T10:00:60Z',
    '2026-12-03T10:00:00+14:30',
    '2026-12-03T10:00:00+15:00',
    '2026-12-03T10:00:00+05:99',
    '1999-12-31T23:59:59Z',
    '2101-01-01T00:00:00Z',
    '2026-12-03T10:00:00',
    '2026-12-03',
    '2026-12-03 10:00:00Z',
    '2026-12-03T10:00:00.1234Z',
    '',
  ])('rechaza %j', (valor: string) => {
    expect(fechaIsoValida(valor)).toBe(false);
  });
});

describe('cuerpo del PUT', () => {
  it('acepta un cuerpo valido, con y sin version base', () => {
    expect(rechazos(cuerpoValido())).toBeNull();
    expect(rechazos({ ...cuerpoValido(), versionBase: 'AAAAAAAAAAE=' })).toBeNull();
  });

  it.each(['AAAAAAAAAAE', 'AAAAAAAAAAEA', 'AAAAAAAA-AE=', '', 'versionbase', 7])(
    'rechaza la version base %j',
    (versionBase: unknown) => {
      expect(rechazos({ ...cuerpoValido(), versionBase })).not.toBeNull();
    },
  );

  it('rechaza cualquier campo desconocido en cualquier nivel, sin repetir su valor', () => {
    const valor = 'Maria Perez 1234567890';
    const conExtra = (modificar: (c: ReturnType<typeof cuerpoValido>) => void): string[] | null => {
      const cuerpo = cuerpoValido();
      modificar(cuerpo);
      return rechazos(cuerpo);
    };
    const casos = [
      conExtra((c) => Object.assign(c, { nombre: valor })),
      conExtra((c) => Object.assign(c.atencion, { documento: valor })),
      conExtra((c) => Object.assign(c.atencion, { pacienteId: uuidDePrueba(1, 'a') })),
      conExtra((c) => Object.assign((c.atencion['eventos'] as object[])[0] ?? {}, { telefono: valor })),
      conExtra((c) => Object.assign((c.atencion['estados'] as object[])[0] ?? {}, { email: valor })),
      conExtra((c) =>
        Object.assign((c.atencion['eventos'] as { inicio: object }[])[0]?.inicio ?? {}, { nacimiento: valor }),
      ),
    ];
    for (const caso of casos) {
      expect(caso).not.toBeNull();
      expect(JSON.stringify(caso)).not.toContain('Maria');
      expect(JSON.stringify(caso)).not.toContain('1234567890');
    }
  });

  it('exige identificadores UUID v4 en minuscula para lo que genera la app', () => {
    for (const invalido of [
      uuidDePrueba(1, 'a').toUpperCase(),
      'a0000001-0000-1000-8000-000000000001',
      'a0000001-0000-4000-c000-000000000001',
      'no-es-un-uuid',
      '',
    ]) {
      const cuerpo = cuerpoValido();
      cuerpo.atencion['episodioId'] = invalido;
      expect(rechazos(cuerpo)).not.toBeNull();
    }
  });

  it('las referencias a parametros y contenido aceptan cualquier UUID, no solo v4', () => {
    const cuerpo = cuerpoValido();
    const [evento] = cuerpo.atencion['eventos'] as Record<string, unknown>[];
    if (!evento) {
      throw new Error('Datos de prueba incompletos');
    }
    evento['parametroVersionId'] = '0f8fad5b-d9cb-169f-a4e5-0c9a9bc1d0aa';
    evento['contenidoVersionId'] = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
    expect(rechazos(cuerpo)).toBeNull();
    evento['parametroVersionId'] = 'A0F8FAD5B-D9CB-169F';
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('solo admite las clases de evento y los estados definidos', () => {
    const conClase = cuerpoValido();
    (conClase.atencion['eventos'] as Record<string, unknown>[])[0]!['clase'] = 'HPP_MEDICION';
    expect(rechazos(conClase)).not.toBeNull();
    const conEstado = cuerpoValido();
    (conEstado.atencion['estados'] as Record<string, unknown>[])[0]!['estado'] = 'ELIMINADA';
    expect(rechazos(conEstado)).not.toBeNull();
    const conComplejidad = cuerpoValido();
    ((conComplejidad.atencion['eventos'] as { inicio: Record<string, unknown> }[])[0]!).inicio['complejidad'] =
      'ALTA';
    expect(rechazos(conComplejidad)).not.toBeNull();
  });

  it('exige que correccion y motivo vayan juntos y que un evento no se corrija a si mismo', () => {
    const soloMotivo = cuerpoValido();
    (soloMotivo.atencion['eventos'] as Record<string, unknown>[])[0]!['motivoCorreccion'] = 'Error';
    expect(rechazos(soloMotivo)).not.toBeNull();

    const soloEvento = cuerpoValido();
    (soloEvento.atencion['eventos'] as Record<string, unknown>[])[0]!['corrigeEventoId'] = uuidDePrueba(9, 'd');
    expect(rechazos(soloEvento)).not.toBeNull();

    const autoCorreccion = cuerpoValido();
    const [evento] = autoCorreccion.atencion['eventos'] as Record<string, unknown>[];
    evento!['corrigeEventoId'] = evento!['id'];
    evento!['motivoCorreccion'] = 'Error';
    expect(rechazos(autoCorreccion)).not.toBeNull();
  });

  it('rechaza identificadores u ordenes de estado repetidos y eventos repetidos', () => {
    const estados = cuerpoValido();
    const lista = estados.atencion['estados'] as Record<string, unknown>[];
    lista.push({ ...lista[0]!, orden: 2 });
    expect(rechazos(estados)).not.toBeNull();

    const ordenes = cuerpoValido();
    const otros = ordenes.atencion['estados'] as Record<string, unknown>[];
    otros.push({ ...otros[0]!, id: uuidDePrueba(5, 'c') });
    expect(rechazos(ordenes)).not.toBeNull();

    const eventos = cuerpoValido();
    const repetidos = eventos.atencion['eventos'] as Record<string, unknown>[];
    repetidos.push({ ...repetidos[0]! });
    expect(rechazos(eventos)).not.toBeNull();
  });

  it('rechaza un cierre anterior a la apertura y acepta uno igual', () => {
    const anterior = cuerpoValido();
    anterior.atencion['cerradoEn'] = '2026-12-03T14:00:00.000-05:00';
    expect(rechazos(anterior)).toEqual(['atencion.cerradoEn: El cierre no puede ser anterior a la apertura.']);

    const igual = cuerpoValido();
    igual.atencion['cerradoEn'] = igual.atencion['abiertoEn'];
    expect(rechazos(igual)).toBeNull();
  });

  it('el codigo de paso solo admite caracteres seguros', () => {
    for (const invalido of ["P01'; DROP TABLE x;--", 'P 01', '', 'a'.repeat(41), 'Ñ']) {
      const cuerpo = cuerpoValido();
      cuerpo.atencion['pasoActual'] = invalido;
      expect(rechazos(cuerpo), invalido).not.toBeNull();
    }
    const cuerpo = cuerpoValido();
    cuerpo.atencion['pasoActual'] = null;
    expect(rechazos(cuerpo)).toBeNull();
  });

  it('limita el largo de los textos y rechaza caracteres nulos', () => {
    const largo = cuerpoValido();
    (largo.atencion['estados'] as Record<string, unknown>[])[0]!['motivo'] = 'x'.repeat(351);
    expect(rechazos(largo)).not.toBeNull();
    const nulo = cuerpoValido();
    (nulo.atencion['estados'] as Record<string, unknown>[])[0]!['motivo'] = 'a\u0000b';
    expect(rechazos(nulo)).not.toBeNull();
    const vacio = cuerpoValido();
    (vacio.atencion['estados'] as Record<string, unknown>[])[0]!['motivo'] = '';
    expect(rechazos(vacio)).not.toBeNull();
    const bien = cuerpoValido();
    (bien.atencion['estados'] as Record<string, unknown>[])[0]!['motivo'] = 'x'.repeat(350);
    expect(rechazos(bien)).toBeNull();
  });

  it('limita la cantidad de eventos', () => {
    const cuerpo = cuerpoValido();
    const [evento] = cuerpo.atencion['eventos'] as Record<string, unknown>[];
    cuerpo.atencion['eventos'] = Array.from({ length: MAXIMO_EVENTOS + 1 }, (_, i) => ({
      ...evento,
      id: uuidDePrueba(i + 1, 'd'),
    }));
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it.each([null, undefined, 'texto', 12, [], {}])('rechaza un cuerpo que no es un objeto valido: %j', (cuerpo: unknown) => {
    expect(rechazos(cuerpo)).not.toBeNull();
  });

  it('exige todos los campos aunque su valor pueda ser null', () => {
    for (const campo of ['cerradoEn', 'pasoActual', 'estados', 'eventos']) {
      const cuerpo = cuerpoValido();
      delete cuerpo.atencion[campo];
      expect(rechazos(cuerpo), campo).not.toBeNull();
    }
    const sinVersion = cuerpoValido() as Partial<ReturnType<typeof cuerpoValido>>;
    delete sinVersion.versionBase;
    expect(rechazos(sinVersion)).not.toBeNull();
  });
});

describe('ruta y cabecera', () => {
  it('el identificador de la atencion y la clave de idempotencia son UUID v4', () => {
    expect(atencionIdSchema.safeParse(uuidDePrueba(1, 'a')).success).toBe(true);
    expect(claveDeIdempotenciaSchema.safeParse(uuidDePrueba(1, 'f')).success).toBe(true);
    for (const invalido of ['', 'abc', uuidDePrueba(1, 'a').toUpperCase(), undefined]) {
      expect(atencionIdSchema.safeParse(invalido).success).toBe(false);
      expect(claveDeIdempotenciaSchema.safeParse(invalido).success).toBe(false);
    }
  });
});
