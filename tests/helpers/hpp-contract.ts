/**
 * Contrato compartido del PUT de sincronizacion: tipos del archivo `hpp-sync-contract.json`, su
 * lectura y la comparacion de respuestas. El mismo archivo lo usa la app movil para probar su
 * cliente (cuerpos canonicos, huellas y respuestas esperadas).
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Un envio del contrato. Si falta `atencionId` se usa el episodio del cuerpo. */
export interface PeticionDeContrato {
  atencionId?: string;
  cabeceras?: Record<string, string>;
  /** Tipo de contenido; por omision `application/json`. */
  contentType?: string;
  cuerpo?: unknown;
  /** Si se indica, el cuerpo es un JSON de ese tamano en bytes (para el limite de tamano). */
  cuerpoDeBytes?: number;
}

export type AutenticacionDeContrato = 'completa' | 'sin_api_key' | 'sin_token' | 'sin_permiso';

export interface RespuestaDeContrato {
  estado: number;
  /** Cabeceras que debe traer la respuesta (nombres en minusculas). */
  cabeceras?: Record<string, string>;
  cuerpo: unknown;
}

export interface CasoDeContrato {
  id: string;
  descripcion: string;
  auth: AutenticacionDeContrato;
  /** Usuario del token: `A` por omision. */
  usuario?: 'A' | 'B';
  /** Envios previos del usuario A que dejan el estado del servidor. Todos deben responder 2xx. */
  antes: PeticionDeContrato[];
  /** Falla que se provoca en el servidor antes del envio principal. */
  falla?: 'base_no_disponible';
  /** Cuantos envios seguidos hay que hacer para provocar el caso (limite de frecuencia). */
  repeticiones?: number;
  /** Casos que dependen del servidor HTTP real y no se pueden probar con dobles. */
  soloConServidor?: boolean;
  peticion: PeticionDeContrato;
  respuesta: RespuestaDeContrato;
}

export interface EjemploCanonico {
  /** Identificador del caso cuyo cuerpo se serializa. */
  caso: string;
  /** JSON canonico de la atencion del cuerpo (claves ordenadas, sin espacios). */
  canonico: string;
  /** SHA-256 en hexadecimal del JSON canonico. */
  huella: string;
}

export interface ContratoDeSincronizacion {
  version: number;
  descripcion: string;
  ruta: string;
  casos: CasoDeContrato[];
  canonicos: EjemploCanonico[];
}

const RUTA_DEL_CONTRATO = fileURLToPath(new URL('../fixtures/hpp-sync-contract.json', import.meta.url));

export const cargarContrato = (): ContratoDeSincronizacion =>
  JSON.parse(readFileSync(RUTA_DEL_CONTRATO, 'utf-8')) as ContratoDeSincronizacion;

/** En una respuesta esperada, este texto acepta cualquier valor (por ejemplo, el detalle de zod). */
export const CUALQUIERA = '<cualquiera>';

/** Compara un valor observado con el esperado; `CUALQUIERA` acepta cualquier valor. */
export const coincide = (esperado: unknown, observado: unknown): boolean => {
  if (esperado === CUALQUIERA) {
    return true;
  }
  if (Array.isArray(esperado)) {
    return (
      Array.isArray(observado) &&
      observado.length === esperado.length &&
      esperado.every((valor, indice) => coincide(valor, observado[indice]))
    );
  }
  if (typeof esperado === 'object' && esperado !== null) {
    if (typeof observado !== 'object' || observado === null || Array.isArray(observado)) {
      return false;
    }
    const clavesEsperadas = Object.keys(esperado);
    const clavesObservadas = Object.keys(observado);
    return (
      clavesEsperadas.length === clavesObservadas.length &&
      clavesEsperadas.every(
        (clave) =>
          clave in observado &&
          coincide(
            (esperado as Record<string, unknown>)[clave],
            (observado as Record<string, unknown>)[clave],
          ),
      )
    );
  }
  return esperado === observado;
};

/** Cuerpo JSON del tamano pedido (un relleno dentro de un objeto valido). */
export const cuerpoDeBytes = (bytes: number): string => {
  const marco = JSON.stringify({ relleno: '' });
  return JSON.stringify({ relleno: 'x'.repeat(Math.max(0, bytes - Buffer.byteLength(marco))) });
};
