/**
 * Pruebas del registro por peticion y de la clasificacion de eventos.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import {
  CODIGOS_DE_EVENTO,
  eventoDeRespuesta,
  plantillaDeRuta,
  registrarPeticiones,
} from '../../src/http/middlewares/request-log.js';
import { crearPeticionFalsa, crearRespuestaFalsa } from '../helpers/http-doubles.js';
import { loggerSilencioso } from '../helpers/limitador.js';

describe('clasificacion de eventos', () => {
  it('respeta el evento que dejo el controlador', () => {
    for (const evento of ['SYNC_PUT_APPLIED', 'SYNC_PUT_CONFLICT', 'SYNC_PUT_REPLAY']) {
      expect(
        eventoDeRespuesta({ eventoMarcado: evento, estado: 409, esSincronizacion: true }),
      ).toBe(evento);
    }
  });

  it('ignora un evento marcado que no pertenece al catalogo', () => {
    expect(
      eventoDeRespuesta({ eventoMarcado: 'INVENTADO', estado: 200, esSincronizacion: false }),
    ).toBeUndefined();
  });

  it.each([
    [401, undefined, false, 'AUTH_FAILED'],
    [403, undefined, false, 'FORBIDDEN'],
    [429, undefined, false, 'RATE_LIMITED'],
    [503, 'SERVIDOR_OCUPADO', true, 'OVERLOADED'],
    [503, 'BASE_NO_DISPONIBLE', true, 'DB_TIMEOUT'],
    [400, 'VALIDACION_FALLIDA', true, 'SYNC_PUT_REJECTED'],
    [413, 'CUERPO_DEMASIADO_GRANDE', true, 'SYNC_PUT_REJECTED'],
    [422, 'HPP_EVENTO_MODIFICADO', true, 'SYNC_PUT_REJECTED'],
  ])(
    'estado %i con codigo %s (sincronizacion: %s) es %s',
    (estado, codigoError, esSincronizacion, esperado) => {
      expect(eventoDeRespuesta({ estado, codigoError, esSincronizacion })).toBe(esperado);
    },
  );

  it('una respuesta corriente o un 4xx fuera de la sincronizacion no tiene evento', () => {
    expect(eventoDeRespuesta({ estado: 200, esSincronizacion: true })).toBeUndefined();
    expect(eventoDeRespuesta({ estado: 404, esSincronizacion: false })).toBeUndefined();
  });

  it('todo evento que se puede producir esta en el catalogo', () => {
    const producidos = [
      eventoDeRespuesta({ eventoMarcado: 'SYNC_PUT_APPLIED', estado: 200, esSincronizacion: true }),
      eventoDeRespuesta({ estado: 401, esSincronizacion: false }),
      eventoDeRespuesta({ estado: 403, esSincronizacion: false }),
      eventoDeRespuesta({ estado: 429, esSincronizacion: false }),
      eventoDeRespuesta({ estado: 503, codigoError: 'SERVIDOR_OCUPADO', esSincronizacion: true }),
      eventoDeRespuesta({ estado: 503, codigoError: 'BASE_NO_DISPONIBLE', esSincronizacion: true }),
      eventoDeRespuesta({ estado: 400, esSincronizacion: true }),
    ];
    for (const evento of producidos) {
      expect(CODIGOS_DE_EVENTO).toContain(evento);
    }
  });
});

describe('plantilla de ruta', () => {
  it('usa la plantilla de la ruta y nunca los valores reales', () => {
    const req = crearPeticionFalsa({
      ruta: '/backend/dev/v1/hpp/atenciones/9f0c0c0e-0000-4000-8000-000000000001',
      extra: { baseUrl: '/backend/dev/v1/hpp', route: { path: '/atenciones/:atencionId' } },
    });
    expect(plantillaDeRuta(req)).toBe('/backend/dev/v1/hpp/atenciones/:atencionId');
  });

  it('sin ruta resuelta no inventa una', () => {
    expect(plantillaDeRuta(crearPeticionFalsa({ extra: { baseUrl: '' } }))).toBe('(sin ruta)');
  });
});

interface Resultado {
  logger: ReturnType<typeof loggerSilencioso>;
  llamadas: () => { nivel: string; mensaje: string; contexto: Record<string, unknown> }[];
}

const ejecutar = (
  opciones: {
    ruta?: string;
    metodo?: string;
    cabeceras?: Record<string, string>;
    extra?: Record<string, unknown>;
    estado: number;
    locals?: Record<string, unknown>;
  },
  reloj: number[] = [1000, 1042],
): Resultado => {
  const logger = loggerSilencioso();
  const registro: { nivel: string; mensaje: string; contexto: Record<string, unknown> }[] = [];
  for (const nivel of ['info', 'warn', 'error'] as const) {
    logger[nivel] = (mensaje: string, contexto: Record<string, unknown>) => {
      registro.push({ nivel, mensaje, contexto });
    };
  }
  const lecturas = [...reloj];
  const middleware = registrarPeticiones(logger, () => lecturas.shift() ?? 0);
  const req = crearPeticionFalsa({
    metodo: opciones.metodo ?? 'PUT',
    ruta: opciones.ruta ?? '/backend/dev/v1/hpp/atenciones/9f0c0c0e-0000-4000-8000-000000000001',
    cabeceras: opciones.cabeceras ?? {},
    extra: {
      idPeticion: 'peticion-0001',
      baseUrl: '/backend/dev/v1/hpp',
      route: { path: '/atenciones/:atencionId' },
      ...(opciones.extra ?? {}),
    },
  });
  const res = crearRespuestaFalsa();
  Object.assign(res.locals(), opciones.locals ?? {});
  (res.respuesta as unknown as { status: (n: number) => void }).status(opciones.estado);
  middleware(req, res.respuesta, () => undefined);
  res.terminar();
  return { logger, llamadas: () => registro };
};

describe('registro por peticion', () => {
  it('escribe una linea con correlacion, metodo, plantilla, estado, duracion, instalacion, version y evento', () => {
    const { llamadas } = ejecutar({
      estado: 200,
      cabeceras: { 'X-App-Version': '1.4.2' },
      extra: { apiKey: { uuid: '11111111-1111-4111-8111-111111111111' } },
      locals: { evento: 'SYNC_PUT_APPLIED' },
    });

    expect(llamadas()).toEqual([
      {
        nivel: 'info',
        mensaje: 'http.peticion',
        contexto: {
          idPeticion: 'peticion-0001',
          metodo: 'PUT',
          ruta: '/backend/dev/v1/hpp/atenciones/:atencionId',
          estado: 200,
          duracionMs: 42,
          instalacionId: '11111111-1111-4111-8111-111111111111',
          versionApp: '1.4.2',
          evento: 'SYNC_PUT_APPLIED',
        },
      },
    ]);
  });

  it('no registra el identificador de la atencion, ni cabeceras de autenticacion, ni el cuerpo', () => {
    const { llamadas } = ejecutar({
      estado: 200,
      cabeceras: {
        Authorization: 'Bearer abc',
        'X-API-Key': 'clave-secreta',
        'Idempotency-Key': 'k',
      },
      extra: { body: { atencion: { episodioId: 'paciente' } } },
    });
    const texto = JSON.stringify(llamadas());
    for (const prohibido of ['9f0c0c0e', 'Bearer', 'clave-secreta', 'paciente', 'Idempotency']) {
      expect(texto).not.toContain(prohibido);
    }
  });

  it('descarta una version de app con caracteres raros', () => {
    const { llamadas } = ejecutar({ estado: 200, cabeceras: { 'X-App-Version': '1.0 <script>' } });
    expect(llamadas()[0]?.contexto['versionApp']).toBeUndefined();
  });

  it('el nivel depende del estado: info, warn para 4xx y 503, error para el resto de 5xx', () => {
    expect(ejecutar({ estado: 201 }).llamadas()[0]?.nivel).toBe('info');
    expect(ejecutar({ estado: 409 }).llamadas()[0]?.nivel).toBe('warn');
    expect(
      ejecutar({ estado: 503, locals: { codigoError: 'SERVIDOR_OCUPADO' } }).llamadas()[0]?.nivel,
    ).toBe('warn');
    expect(ejecutar({ estado: 500 }).llamadas()[0]?.nivel).toBe('error');
  });

  it('clasifica los rechazos con el codigo de error de la respuesta', () => {
    const { llamadas } = ejecutar({ estado: 503, locals: { codigoError: 'BASE_NO_DISPONIBLE' } });
    expect(llamadas()[0]?.contexto['evento']).toBe('DB_TIMEOUT');
  });

  it('las sondas no se registran', () => {
    expect(ejecutar({ estado: 200, metodo: 'GET', ruta: '/health' }).llamadas()).toHaveLength(0);
    expect(
      ejecutar({ estado: 200, metodo: 'GET', ruta: '/backend/dev/v1/health/ready' }).llamadas(),
    ).toHaveLength(0);
  });
});
