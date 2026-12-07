/**
 * Unidad de trabajo del modulo hpp sobre SQL Server: una transaccion por envio.
 *
 * - Abre la transaccion con `XACT_ABORT ON` y `LOCK_TIMEOUT`, ejecuta el trabajo con repositorios
 *   ligados a ella y confirma; si el trabajo falla revierte todo.
 * - Repite hasta dos veces cuando SQL Server elige a la transaccion como victima de un interbloqueo
 *   (error 1205).
 * - Cada consulta tiene el tiempo limite del grupo de conexiones (5 s) y la transaccion completa un
 *   limite de 10 s: pasado ese limite no se emite otra consulta y la peticion responde 503.
 * - Traduce los errores del driver: clave duplicada (carrera de escritura), referencia inexistente
 *   (422) y base que no responde (503). Los errores de negocio (`AppError`) pasan sin cambio.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import sql from 'mssql';
import { AppError, esClaveDuplicada, esLlaveForaneaInvalida } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import {
  CarreraDeEscritura,
  errorBaseNoDisponible,
  errorReferenciaInvalida,
} from '../../domain/hpp/errors.js';
import type { RepositoriosHpp, UnitOfWork } from '../../domain/hpp/ports.js';
import { createHppAttentionRepository } from './hpp-attention.repository.js';
import { createHppAuditRepository } from './hpp-audit.repository.js';
import { createHppIdempotencyRepository } from './hpp-idempotency.repository.js';
import {
  esBaseNoDisponible,
  esInterbloqueo,
  type FabricaDeSolicitudes,
  type SolicitudSql,
} from './hpp-sql.js';
import type { Database } from './pool.js';

/** Reintentos permitidos ante un interbloqueo (ademas del primer intento). */
export const REINTENTOS_POR_INTERBLOQUEO = 2;

/** Una transaccion de SQL Server vista por la unidad de trabajo. */
export interface TransaccionSql {
  iniciar(): Promise<void>;
  confirmar(): Promise<void>;
  revertir(): Promise<void>;
  solicitud: FabricaDeSolicitudes;
}

/** Crea una transaccion nueva (todavia sin iniciar). */
export type FabricaDeTransacciones = () => TransaccionSql;

/** Fabrica de transacciones respaldada por el pool de `mssql`. */
export const transaccionesMssql =
  (pool: Database): FabricaDeTransacciones =>
  () => {
    const transaccion = new sql.Transaction(pool);
    const envolver = (request: sql.Request): SolicitudSql => {
      const solicitud: SolicitudSql = {
        input: (nombre, tipo, valor) => {
          request.input(nombre, tipo as sql.ISqlType, valor);
          return solicitud;
        },
        query: async <T>(texto: string) => {
          const resultado = await request.query<T>(texto);
          return { recordset: resultado.recordset ? [...resultado.recordset] : [] };
        },
      };
      return solicitud;
    };
    return {
      iniciar: async () => {
        await transaccion.begin();
      },
      confirmar: async () => {
        await transaccion.commit();
      },
      revertir: async () => {
        await transaccion.rollback();
      },
      solicitud: () => envolver(new sql.Request(transaccion)),
    };
  };

export interface HppUnitOfWorkDeps {
  transacciones: FabricaDeTransacciones;
  logger: Logger;
  /** Limite de toda la transaccion, en milisegundos. */
  transactionTimeoutMs: number;
  /** Espera maxima por un bloqueo, en milisegundos. */
  lockTimeoutMs: number;
  /** Se llama cada vez que se reintenta una transaccion por interbloqueo (para `runtime.stats`). */
  alReintentarPorInterbloqueo?: () => void;
  /** Reloj y espera inyectables para las pruebas. */
  ahora?: () => number;
  esperar?: (milisegundos: number) => Promise<void>;
}

const esperaReal = (milisegundos: number): Promise<void> =>
  new Promise((resolver) => {
    setTimeout(resolver, milisegundos);
  });

/** Error con el codigo del driver para un limite agotado: se clasifica como base no disponible. */
const errorDeLimite = (): Error =>
  Object.assign(new Error('Se agoto el tiempo de la transaccion.'), { code: 'ETIMEOUT' });

/** Exige un entero no negativo antes de interpolarlo en una sentencia SET. */
const enteroSeguro = (valor: number, nombre: string): number => {
  if (!Number.isInteger(valor) || valor < 0) {
    throw new RangeError(`${nombre} debe ser un entero no negativo.`);
  }
  return valor;
};

/** Impide emitir consultas pasado el limite de la transaccion. */
const conLimite = (
  solicitud: FabricaDeSolicitudes,
  limite: number,
  ahora: () => number,
): FabricaDeSolicitudes => {
  return () => {
    const interna = solicitud();
    const limitada: SolicitudSql = {
      input: (nombre, tipo, valor) => {
        interna.input(nombre, tipo, valor);
        return limitada;
      },
      query: <T>(texto: string) => {
        if (ahora() > limite) {
          return Promise.reject(errorDeLimite());
        }
        return interna.query<T>(texto);
      },
    };
    return limitada;
  };
};

/**
 * El grupo reutiliza las conexiones: lo que esta unidad cambia en la sesion se devuelve a su valor
 * antes de soltarla, para no alterar las consultas del resto del servicio.
 */
const RESTAURAR_SESION = 'SET XACT_ABORT OFF; SET LOCK_TIMEOUT -1;';

const repositoriosDe = (solicitud: FabricaDeSolicitudes): RepositoriosHpp => ({
  recibos: createHppIdempotencyRepository(solicitud),
  atenciones: createHppAttentionRepository(solicitud),
  auditorias: createHppAuditRepository(solicitud),
});

/** Crea la unidad de trabajo del modulo hpp. */
export const createHppUnitOfWork = (deps: HppUnitOfWorkDeps): UnitOfWork => {
  const ahora = deps.ahora ?? Date.now;
  const esperar = deps.esperar ?? esperaReal;
  const lockTimeoutMs = enteroSeguro(deps.lockTimeoutMs, 'lockTimeoutMs');
  const transactionTimeoutMs = enteroSeguro(deps.transactionTimeoutMs, 'transactionTimeoutMs');

  /** Lleva un error del driver al error que entiende el resto del servicio. */
  const traducir = (error: unknown): Error => {
    if (error instanceof AppError || error instanceof CarreraDeEscritura) {
      return error;
    }
    if (esClaveDuplicada(error)) {
      return new CarreraDeEscritura();
    }
    if (esLlaveForaneaInvalida(error)) {
      return errorReferenciaInvalida();
    }
    if (esBaseNoDisponible(error)) {
      deps.logger.warn('hpp.base_no_disponible', {
        causa: error instanceof Error ? error.name : 'desconocida',
      });
      return errorBaseNoDisponible();
    }
    return error instanceof Error ? error : new Error(String(error));
  };

  const revertirSinFallar = async (transaccion: TransaccionSql): Promise<void> => {
    try {
      await transaccion.solicitud().query(RESTAURAR_SESION);
    } catch {
      // Si la conexion esta perdida, la base descarta la sesion; no hay nada que restaurar.
    }
    try {
      await transaccion.revertir();
    } catch (error) {
      // La conexion puede haberse perdido: la base ya descarta la transaccion abierta.
      deps.logger.warn('hpp.reversa_fallida', {
        causa: error instanceof Error ? error.name : 'desconocida',
      });
    }
  };

  const unIntento = async <T>(
    trabajo: (repositorios: RepositoriosHpp) => Promise<T>,
  ): Promise<T> => {
    const transaccion = deps.transacciones();
    const limite = ahora() + transactionTimeoutMs;
    try {
      await transaccion.iniciar();
      await transaccion
        .solicitud()
        .query(`SET XACT_ABORT ON; SET LOCK_TIMEOUT ${lockTimeoutMs.toString()};`);
      const resultado = await trabajo(
        repositoriosDe(conLimite(transaccion.solicitud, limite, ahora)),
      );
      await transaccion.solicitud().query(RESTAURAR_SESION);
      await transaccion.confirmar();
      return resultado;
    } catch (error) {
      await revertirSinFallar(transaccion);
      throw error;
    }
  };

  return {
    ejecutar: async <T>(trabajo: (repositorios: RepositoriosHpp) => Promise<T>): Promise<T> => {
      for (let intento = 0; ; intento += 1) {
        try {
          return await unIntento(trabajo);
        } catch (error) {
          if (esInterbloqueo(error) && intento < REINTENTOS_POR_INTERBLOQUEO) {
            deps.alReintentarPorInterbloqueo?.();
            deps.logger.warn('hpp.interbloqueo_reintento', { intento: intento + 1 });
            await esperar(50 * (intento + 1));
            continue;
          }
          throw traducir(error);
        }
      }
    },
  };
};
