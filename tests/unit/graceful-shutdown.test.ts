/**
 * Pruebas del apagado ordenado.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { describe, expect, it } from 'vitest';
import { crearApagadoOrdenado, type ServidorApagable } from '../../src/shared/graceful-shutdown.js';
import { loggerSilencioso } from '../helpers/limitador.js';

interface Escenario {
  apagar: (senal: string) => Promise<void>;
  eventos: string[];
  codigos: number[];
  terminarServidor: (error?: Error) => void;
}

const preparar = (
  extra: { esperaMaximaMs?: number; cerrarRecursos?: () => Promise<void>; conIdle?: boolean } = {},
): Escenario => {
  const eventos: string[] = [];
  const codigos: number[] = [];
  let alCerrar: ((error?: Error) => void) | undefined;
  const servidor: ServidorApagable = {
    close: (alTerminar) => {
      eventos.push('close');
      alCerrar = alTerminar;
    },
    closeAllConnections: () => {
      eventos.push('closeAll');
    },
    ...(extra.conIdle === false
      ? {}
      : {
          closeIdleConnections: () => {
            eventos.push('closeIdle');
          },
        }),
  };
  const apagar = crearApagadoOrdenado({
    servidor,
    marcarApagado: () => {
      eventos.push('marcarApagado');
    },
    cerrarRecursos:
      extra.cerrarRecursos ??
      (async () => {
        eventos.push('cerrarRecursos');
      }),
    logger: loggerSilencioso(),
    esperaMaximaMs: extra.esperaMaximaMs ?? 1000,
    salir: (codigo) => {
      codigos.push(codigo);
    },
  });
  return { apagar, eventos, codigos, terminarServidor: (error) => alCerrar?.(error) };
};

describe('apagado ordenado', () => {
  it('marca la sonda, deja de aceptar, espera, cierra los recursos y sale con 0', async () => {
    const e = preparar();
    const apagado = e.apagar('SIGTERM');
    // La sonda falla antes de cerrar el servidor.
    expect(e.eventos.slice(0, 3)).toEqual(['marcarApagado', 'close', 'closeIdle']);
    e.terminarServidor();
    await apagado;
    expect(e.eventos).toEqual(['marcarApagado', 'close', 'closeIdle', 'cerrarRecursos']);
    expect(e.codigos).toEqual([0]);
  });

  it('una senal repetida no repite el apagado', async () => {
    const e = preparar();
    const primero = e.apagar('SIGTERM');
    await e.apagar('SIGINT');
    e.terminarServidor();
    await primero;
    expect(e.eventos.filter((x) => x === 'close')).toHaveLength(1);
    expect(e.codigos).toEqual([0]);
  });

  it('si las peticiones no terminan a tiempo cierra las conexiones, libera recursos y sale con 1', async () => {
    const e = preparar({ esperaMaximaMs: 15 });
    await e.apagar('SIGTERM');
    expect(e.eventos).toEqual(['marcarApagado', 'close', 'closeIdle', 'closeAll', 'cerrarRecursos']);
    expect(e.codigos).toEqual([1]);
  });

  it('si cerrar los recursos falla igual sale, con 1', async () => {
    const e = preparar({
      cerrarRecursos: async () => {
        throw new Error('no cierra');
      },
    });
    const apagado = e.apagar('SIGTERM');
    e.terminarServidor();
    await apagado;
    expect(e.codigos).toEqual([1]);
  });

  it('un error al cerrar el servidor sale con 1 pero igual libera los recursos', async () => {
    const e = preparar();
    const apagado = e.apagar('SIGTERM');
    e.terminarServidor(new Error('ya estaba cerrado'));
    await apagado;
    expect(e.eventos).toContain('cerrarRecursos');
    expect(e.codigos).toEqual([1]);
  });

  it('funciona con servidores sin closeIdleConnections', async () => {
    const e = preparar({ conIdle: false });
    const apagado = e.apagar('SIGTERM');
    e.terminarServidor();
    await apagado;
    expect(e.eventos).toEqual(['marcarApagado', 'close', 'cerrarRecursos']);
  });
});
