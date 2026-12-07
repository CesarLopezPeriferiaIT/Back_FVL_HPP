/**
 * Dobles de la capa SQL del modulo hpp: una fabrica de solicitudes que registra cada consulta con
 * sus parametros y devuelve las filas programadas, y una fabrica de transacciones que registra el
 * ciclo de vida (iniciar, confirmar, revertir).
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { FabricaDeSolicitudes } from '../../src/infrastructure/database/hpp-sql.js';
import type {
  FabricaDeTransacciones,
  TransaccionSql,
} from '../../src/infrastructure/database/hpp-unit-of-work.js';

/** Consulta registrada: texto SQL y parametros enlazados por nombre. */
export interface ConsultaRegistrada {
  sql: string;
  parametros: Record<string, unknown>;
}

/** Respuesta programada: filas, o un error para lanzar. */
export type Respuesta = Record<string, unknown>[] | Error;

/**
 * Crea una fabrica de solicitudes. `responder` recibe el texto de cada consulta y devuelve sus filas
 * (o un error); por omision, un conjunto vacio.
 */
export const crearSolicitudesFalsas = (
  responder: (texto: string, indice: number) => Respuesta = () => [],
): { solicitud: FabricaDeSolicitudes; consultas: ConsultaRegistrada[] } => {
  const consultas: ConsultaRegistrada[] = [];
  const solicitud: FabricaDeSolicitudes = () => {
    const parametros: Record<string, unknown> = {};
    const encadenada = {
      input: (nombre: string, _tipo: unknown, valor: unknown) => {
        parametros[nombre] = valor;
        return encadenada;
      },
      query: async <T>(texto: string): Promise<{ recordset: T[] }> => {
        const indice = consultas.length;
        consultas.push({ sql: texto, parametros: { ...parametros } });
        const respuesta = responder(texto, indice);
        if (respuesta instanceof Error) {
          throw respuesta;
        }
        return { recordset: respuesta as T[] };
      },
    };
    return encadenada;
  };
  return { solicitud, consultas };
};

/** Error del driver con numero y/o codigo, como los que entrega mssql. */
export const errorDeDriver = (datos: { number?: number; code?: string }): Error =>
  Object.assign(new Error('Error del driver'), datos);

export interface TransaccionesFalsas {
  fabrica: FabricaDeTransacciones;
  /** Orden en que ocurrieron los eventos del ciclo de vida: `iniciar`, `confirmar`, `revertir`. */
  ciclo: string[];
  /** Todas las consultas de todas las transacciones, en orden. */
  consultas: ConsultaRegistrada[];
  /** Cantidad de transacciones creadas. */
  creadas: () => number;
}

export interface OpcionesTransaccionesFalsas {
  responder?: (texto: string, indice: number, transaccion: number) => Respuesta;
  fallarAlIniciar?: (transaccion: number) => Error | undefined;
  fallarAlConfirmar?: (transaccion: number) => Error | undefined;
  fallarAlRevertir?: Error;
}

/** Crea una fabrica de transacciones falsas con el comportamiento indicado. */
export const crearTransaccionesFalsas = (
  opciones: OpcionesTransaccionesFalsas = {},
): TransaccionesFalsas => {
  const ciclo: string[] = [];
  const consultas: ConsultaRegistrada[] = [];
  let creadas = 0;
  const fabrica: FabricaDeTransacciones = (): TransaccionSql => {
    creadas += 1;
    const numero = creadas;
    const { solicitud, consultas: propias } = crearSolicitudesFalsas((texto, indice) =>
      opciones.responder ? opciones.responder(texto, indice, numero) : [],
    );
    return {
      iniciar: async () => {
        ciclo.push('iniciar');
        const error = opciones.fallarAlIniciar?.(numero);
        if (error) {
          throw error;
        }
      },
      confirmar: async () => {
        const error = opciones.fallarAlConfirmar?.(numero);
        if (error) {
          throw error;
        }
        ciclo.push('confirmar');
      },
      revertir: async () => {
        ciclo.push('revertir');
        if (opciones.fallarAlRevertir) {
          throw opciones.fallarAlRevertir;
        }
      },
      solicitud: () => {
        const interna = solicitud();
        const registrada = {
          input: (nombre: string, tipo: unknown, valor: unknown) => {
            interna.input(nombre, tipo, valor);
            return registrada;
          },
          query: async <T>(texto: string): Promise<{ recordset: T[] }> => {
            const resultado = await interna.query<T>(texto);
            const ultima = propias[propias.length - 1];
            if (ultima) {
              consultas.push(ultima);
            }
            return resultado;
          },
        };
        return registrada;
      },
    };
  };
  return { fabrica, ciclo, consultas, creadas: () => creadas };
};
