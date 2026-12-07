/**
 * Logger estructurado que emite una linea JSON por evento.
 *
 * Los eventos se escriben en la salida estandar para que los pueda recolectar el orquestador de
 * infraestructura sin depender de un formato propietario.
 *
 * El contexto de cada evento pasa por una lista de campos permitidos: un campo que no esta en la
 * lista no llega al registro, y los textos se depuran para que no lleven correos ni tokens. Asi un
 * campo nuevo nunca filtra datos por descuido (cuerpos, tokens, correos, contenido clinico).
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.1.0
 */

/** Niveles de detalle soportados por el logger. */
export type NivelLog = 'debug' | 'info' | 'warn' | 'error';

const ORDEN_NIVELES: Record<NivelLog, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/** Contrato de logging utilizado por el resto de la aplicacion. */
export interface Logger {
  debug(mensaje: string, contexto?: Record<string, unknown>): void;
  info(mensaje: string, contexto?: Record<string, unknown>): void;
  warn(mensaje: string, contexto?: Record<string, unknown>): void;
  error(mensaje: string, contexto?: Record<string, unknown>): void;
}

/** Campos que pueden llegar al registro. Todo lo demas se descarta. */
export const CAMPOS_PERMITIDOS: readonly string[] = [
  // Correlacion y peticion
  'idPeticion',
  'metodo',
  'ruta',
  'estado',
  'duracionMs',
  'instalacionId',
  'versionApp',
  'evento',
  // Contexto del servicio y del apagado
  'ambiente',
  'puerto',
  'prefijo',
  'senal',
  'esperaMaximaMs',
  // Errores: nombre y codigo del error; la traza solo se emite fuera de produccion
  'errorNombre',
  'errorCodigo',
  'error',
  'causa',
  'traza',
  // Sincronizacion HPP
  'resultado',
  'motivo',
  'intento',
  // Cuentas (identificadores seudonimos, nunca el correo)
  'uuidUsuario',
  'intentosFallidos',
  // Saturacion y reporte de ejecucion
  'enCurso',
  'enCola',
  'grupoTamano',
  'grupoEnUso',
  'grupoDisponibles',
  'grupoEnEspera',
  'peticionesEnCurso',
  'peticionesEnCola',
  'retrasoCicloP99Ms',
  'retrasoCicloMaxMs',
  'reintentosInterbloqueo',
  'memoriaRssMb',
  'memoriaHeapMb',
  'uptimeSegundos',
];

/**
 * Campos que solo se permiten en desarrollo: el transporte de correo por consola (que la
 * configuracion solo admite en `dev`) escribe el mensaje para poder leer los codigos de acceso.
 */
export const CAMPOS_SOLO_DESARROLLO: readonly string[] = ['destinatario', 'asunto', 'cuerpo'];

/** Campo que cuenta cuantos campos del contexto se descartaron. */
export const CAMPO_DESCARTADOS = 'camposDescartados';

const LONGITUD_MAXIMA = 500;
const LONGITUD_MAXIMA_POR_CAMPO: Readonly<Record<string, number>> = { traza: 2000, cuerpo: 2000 };

const PATRON_CORREO = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PATRON_JWT = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const PATRON_BEARER = /Bearer\s+\S+/gi;

/** Quita correos y tokens de un texto y lo recorta. */
export const depurarTexto = (texto: string, longitudMaxima = LONGITUD_MAXIMA): string => {
  const limpio = texto
    .replace(PATRON_JWT, '[token]')
    .replace(PATRON_BEARER, 'Bearer [token]')
    .replace(PATRON_CORREO, '[correo]');
  return limpio.length > longitudMaxima ? `${limpio.slice(0, longitudMaxima)}...` : limpio;
};

/**
 * Deja solo los campos permitidos con valores simples (texto, numero, booleano o nulo). Los textos
 * se depuran. Si se descarto algo, agrega `camposDescartados` con la cantidad.
 */
export const filtrarContexto = (
  contexto: Record<string, unknown>,
  permitidos: ReadonlySet<string>,
): Record<string, unknown> => {
  const salida: Record<string, unknown> = {};
  let descartados = 0;
  for (const [campo, valor] of Object.entries(contexto)) {
    if (!permitidos.has(campo)) {
      descartados += 1;
      continue;
    }
    if (typeof valor === 'string') {
      salida[campo] = depurarTexto(valor, LONGITUD_MAXIMA_POR_CAMPO[campo] ?? LONGITUD_MAXIMA);
    } else if (typeof valor === 'number' || typeof valor === 'boolean' || valor === null) {
      salida[campo] = valor;
    } else {
      descartados += 1;
    }
  }
  if (descartados > 0) {
    salida[CAMPO_DESCARTADOS] = descartados;
  }
  return salida;
};

const serializar = (nivel: NivelLog, mensaje: string, contexto: Record<string, unknown>): string =>
  JSON.stringify({
    timestamp: new Date().toISOString(),
    nivel,
    mensaje: depurarTexto(mensaje),
    ...contexto,
  });

const escribir = (
  nivel: NivelLog,
  mensaje: string,
  contexto: Record<string, unknown>,
): void => {
  const linea = serializar(nivel, mensaje, contexto);
  if (nivel === 'error' || nivel === 'warn') {
    process.stderr.write(`${linea}\n`);
    return;
  }
  process.stdout.write(`${linea}\n`);
};

export interface OpcionesDeLogger {
  /** Campos permitidos ademas de los de la lista base (por ejemplo, los de solo desarrollo). */
  camposAdicionales?: readonly string[];
}

/**
 * Crea un logger que descarta los eventos de menor severidad que el nivel configurado y filtra el
 * contexto de cada evento con la lista de campos permitidos.
 */
export const createLogger = (nivelMinimo: NivelLog, opciones: OpcionesDeLogger = {}): Logger => {
  const permitidos = new Set([...CAMPOS_PERMITIDOS, ...(opciones.camposAdicionales ?? [])]);
  const emitir = (nivel: NivelLog) => (mensaje: string, contexto?: Record<string, unknown>) => {
    if (ORDEN_NIVELES[nivel] < ORDEN_NIVELES[nivelMinimo]) {
      return;
    }
    escribir(nivel, mensaje, filtrarContexto(contexto ?? {}, permitidos));
  };

  return {
    debug: emitir('debug'),
    info: emitir('info'),
    warn: emitir('warn'),
    error: emitir('error'),
  };
};
