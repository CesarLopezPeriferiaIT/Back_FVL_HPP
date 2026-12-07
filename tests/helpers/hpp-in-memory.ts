/**
 * Dobles en memoria de la persistencia HPP con la semantica que importa del servidor real:
 * transacciones de todo o nada, una a la vez (como el bloqueo de la visita), version de fila que
 * avanza con cada escritura de la visita, y claves unicas que fallan como una carrera.
 *
 * Tambien trae constructores de atenciones y envios de prueba.
 *
 * @author Jorge Vidal Orozco
 * @version 1.2.0
 */
import { CarreraDeEscritura } from '../../src/domain/hpp/errors.js';
import type { RepositoriosHpp, UnitOfWork } from '../../src/domain/hpp/ports.js';
import type {
  ActivacionDto,
  AtencionDto,
  AuditoriaDto,
  ActuacionDto,
  ContactoDto,
  EstadoDto,
  EventoActivacionDto,
  EventoActuacionDto,
  EventoContactoDto,
  EventoDto,
  EventoInicioDto,
  EventoMedicionDto,
  InicioDto,
  MedicionDto,
  Recibo,
  SolicitudSincronizacion,
} from '../../src/domain/hpp/types.js';

interface FilaEpisodio {
  id: string;
  usuarioId: string;
  abiertoEn: string;
  cerradoEn: string | null;
}
interface FilaVisita {
  id: string;
  episodioId: string;
  usuarioId: string;
  inicioEn: string;
  finEn: string | null;
  pasoActual: string | null;
  version: number;
}
type FilaEstado = EstadoDto & { visitaId: string; usuarioId: string };
type FilaEvento = EventoDto & { visitaId: string; usuarioId: string };
type FilaAuditoria = AuditoriaDto & { visitaId: string; usuarioId: string };

interface Datos {
  episodios: Map<string, FilaEpisodio>;
  visitas: Map<string, FilaVisita>;
  estados: Map<string, FilaEstado>;
  eventos: Map<string, FilaEvento>;
  auditorias: Map<string, FilaAuditoria>;
  recibos: Map<string, Recibo>;
  version: number;
}

const vacios = (): Datos => ({
  episodios: new Map(),
  visitas: new Map(),
  estados: new Map(),
  eventos: new Map(),
  auditorias: new Map(),
  recibos: new Map(),
  version: 0,
});

const copiar = (datos: Datos): Datos => ({
  episodios: new Map([...datos.episodios].map(([k, v]) => [k, { ...v }])),
  visitas: new Map([...datos.visitas].map(([k, v]) => [k, { ...v }])),
  estados: new Map([...datos.estados].map(([k, v]) => [k, { ...v }])),
  eventos: new Map([...datos.eventos].map(([k, v]) => [k, structuredClone(v)])),
  auditorias: new Map([...datos.auditorias].map(([k, v]) => [k, { ...v }])),
  recibos: new Map([...datos.recibos].map(([k, v]) => [k, { ...v }])),
  version: datos.version,
});

/** Version de fila como la entrega SQL Server: 8 bytes en base64. */
export const versionDeNumero = (n: number): string => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(n));
  return bytes.toString('base64');
};

/** Numero que codifica una version en base64 (inverso de `versionDeNumero`). */
export const numeroDeVersion = (version: string): number =>
  Number(Buffer.from(version, 'base64').readBigUInt64BE());

/**
 * Fotografia comparable del estado confirmado: sin la version de fila (que depende del orden de
 * las escrituras) y con las listas ordenadas por identificador.
 */
export const fotografia = (banco: BancoHpp): unknown => {
  const datos = banco.datos();
  const ordenar = <T extends { id: string }>(filas: Iterable<T>): T[] =>
    [...filas].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    episodios: ordenar(datos.episodios.values()),
    visitas: ordenar(datos.visitas.values()).map((visita) => ({ ...visita, version: 0 })),
    estados: ordenar(datos.estados.values()),
    eventos: ordenar(datos.eventos.values()),
    auditorias: ordenar(datos.auditorias.values()),
    recibos: ordenar(datos.recibos.values()).map((recibo) => ({
      id: recibo.id,
      atencionId: recibo.atencionId,
      huella: recibo.huella,
      estado: recibo.estado,
    })),
  };
};

/** Operaciones donde una prueba puede inyectar un fallo. */
export type OperacionHpp =
  | 'crear'
  | 'actualizar'
  | 'insertarEstado'
  | 'insertarEvento'
  | 'insertarAuditoria'
  | 'insertarRecibo';

export interface BancoHpp {
  unidad: UnitOfWork;
  /** Estado confirmado, solo para verificar. */
  datos: () => Readonly<Datos>;
  /** Hace fallar la proxima ejecucion de la operacion con el error indicado. */
  fallarEn: (operacion: OperacionHpp, error: Error) => void;
  /** Cantidad de transacciones confirmadas y revertidas. */
  contadores: () => { confirmadas: number; revertidas: number };
}

const base64DeVersion = (fila: FilaVisita): string => versionDeNumero(fila.version);

/** Devuelve una copia de la fila sin las columnas de pertenencia (visita y usuario). */
type SinPropiedad<T> = T extends unknown ? Omit<T, 'visitaId' | 'usuarioId'> : never;

const sinPropiedad = <T extends { visitaId: string; usuarioId: string }>(fila: T): SinPropiedad<T> => {
  const copia: Partial<T> = structuredClone(fila);
  delete copia.visitaId;
  delete copia.usuarioId;
  return copia as SinPropiedad<T>;
};

const crearRepositorios = (
  datos: Datos,
  tomarFallo: (operacion: OperacionHpp) => Error | undefined,
): RepositoriosHpp => {
  const fallar = (operacion: OperacionHpp): void => {
    const error = tomarFallo(operacion);
    if (error) {
      throw error;
    }
  };
  const visitaDe = (visitaId: string): FilaVisita => {
    const visita = datos.visitas.get(visitaId);
    if (!visita) {
      throw new Error(`Visita inexistente: ${visitaId}`);
    }
    return visita;
  };
  return {
    recibos: {
      buscar: async (id) => {
        const recibo = datos.recibos.get(id);
        return recibo ? { ...recibo } : null;
      },
      insertar: async (recibo) => {
        fallar('insertarRecibo');
        if (datos.recibos.has(recibo.id)) {
          throw new CarreraDeEscritura();
        }
        datos.recibos.set(recibo.id, { ...recibo });
      },
    },
    auditorias: {
      deLaVisita: async (visitaId) =>
        [...datos.auditorias.values()]
          .filter((a) => a.visitaId === visitaId)
          .map(sinPropiedad)
          .sort((a, b) => Date.parse(a.ocurridoEn) - Date.parse(b.ocurridoEn) || (a.id < b.id ? -1 : 1)),
      insertar: async (visitaId, auditoria, usuarioId) => {
        fallar('insertarAuditoria');
        if (datos.auditorias.has(auditoria.id)) {
          throw new CarreraDeEscritura();
        }
        const evento = datos.eventos.get(auditoria.eventoId);
        if (evento?.visitaId !== visitaId) {
          throw new Error('La auditoria apunta a un evento que no es de la visita');
        }
        datos.auditorias.set(auditoria.id, { ...auditoria, visitaId, usuarioId });
      },
    },
    atenciones: {
      cargarBloqueando: async (episodioId) => {
        const episodio = datos.episodios.get(episodioId);
        if (!episodio) {
          return null;
        }
        const visita = [...datos.visitas.values()].find((v) => v.episodioId === episodioId);
        if (!visita) {
          return null;
        }
        return {
          episodioId,
          visitaId: visita.id,
          usuarioId: episodio.usuarioId,
          version: base64DeVersion(visita),
        };
      },
      crear: async (atencion, usuarioId) => {
        fallar('crear');
        if (datos.episodios.has(atencion.episodioId) || datos.visitas.has(atencion.visitaId)) {
          throw new CarreraDeEscritura();
        }
        datos.episodios.set(atencion.episodioId, {
          id: atencion.episodioId,
          usuarioId,
          abiertoEn: atencion.abiertoEn,
          cerradoEn: atencion.cerradoEn,
        });
        datos.version += 1;
        datos.visitas.set(atencion.visitaId, {
          id: atencion.visitaId,
          episodioId: atencion.episodioId,
          usuarioId,
          inicioEn: atencion.abiertoEn,
          finEn: atencion.cerradoEn,
          pasoActual: atencion.pasoActual,
          version: datos.version,
        });
      },
      actualizar: async (atencion) => {
        fallar('actualizar');
        const episodio = datos.episodios.get(atencion.episodioId);
        if (!episodio) {
          throw new Error('Episodio inexistente');
        }
        episodio.cerradoEn = atencion.cerradoEn;
        const visita = visitaDe(atencion.visitaId);
        visita.finEn = atencion.cerradoEn;
        visita.pasoActual = atencion.pasoActual;
        datos.version += 1;
        visita.version = datos.version;
      },
      estadosDe: async (visitaId) =>
        [...datos.estados.values()].filter((e) => e.visitaId === visitaId).map(sinPropiedad),
      eventosDe: async (visitaId) =>
        [...datos.eventos.values()].filter((e) => e.visitaId === visitaId).map(sinPropiedad),
      insertarEstado: async (visitaId, estado, usuarioId) => {
        fallar('insertarEstado');
        const ordenTomado = [...datos.estados.values()].some(
          (e) => e.visitaId === visitaId && e.orden === estado.orden,
        );
        if (datos.estados.has(estado.id) || ordenTomado) {
          throw new CarreraDeEscritura();
        }
        datos.estados.set(estado.id, { ...estado, visitaId, usuarioId });
      },
      insertarEvento: async (visitaId, evento, usuarioId) => {
        fallar('insertarEvento');
        if (datos.eventos.has(evento.id)) {
          throw new CarreraDeEscritura();
        }
        datos.eventos.set(evento.id, { ...structuredClone(evento), visitaId, usuarioId });
      },
      versionDe: async (visitaId) => base64DeVersion(visitaDe(visitaId)),
      resumenDe: async (visitaId) => {
        const visita = visitaDe(visitaId);
        return {
          eventos: [...datos.eventos.values()].filter((e) => e.visitaId === visitaId).length,
          estados: [...datos.estados.values()].filter((e) => e.visitaId === visitaId).length,
          cerrada: visita.finEn !== null,
        };
      },
    },
  };
};

/** Crea un banco vacio y su unidad de trabajo. */
export const crearBancoHpp = (): BancoHpp => {
  let confirmados = vacios();
  let confirmadas = 0;
  let revertidas = 0;
  const fallos = new Map<OperacionHpp, Error>();
  let cola: Promise<unknown> = Promise.resolve();

  const tomarFallo = (operacion: OperacionHpp): Error | undefined => {
    const error = fallos.get(operacion);
    fallos.delete(operacion);
    return error;
  };

  const unidad: UnitOfWork = {
    ejecutar: <T>(trabajo: (repositorios: RepositoriosHpp) => Promise<T>): Promise<T> => {
      // Una transaccion a la vez: equivale al bloqueo de la visita en SQL Server.
      const ejecucion = cola.then(async () => {
        const copia = copiar(confirmados);
        try {
          const resultado = await trabajo(crearRepositorios(copia, tomarFallo));
          confirmados = copia;
          confirmadas += 1;
          return resultado;
        } catch (error) {
          revertidas += 1;
          throw error;
        }
      });
      cola = ejecucion.catch(() => undefined);
      return ejecucion;
    },
  };

  return {
    unidad,
    datos: () => confirmados,
    fallarEn: (operacion, error) => {
      fallos.set(operacion, error);
    },
    contadores: () => ({ confirmadas, revertidas }),
  };
};

/** UUID v4 determinista y valido a partir de un numero. */
export const uuidDePrueba = (n: number, prefijo = 'a'): string =>
  `${prefijo}${n.toString(16).padStart(7, '0')}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export const USUARIO_A = '11111111-1111-4111-8111-111111111111';
export const USUARIO_B = '22222222-2222-4222-8222-222222222222';
export const INSTALACION = '33333333-3333-4333-8333-333333333333';

export interface OpcionesAtencion {
  n?: number;
  complejidad?: 'BAJA' | 'MEDIANA_ALTA';
  cerrada?: boolean;
  pasoActual?: string | null;
}

/** Atencion de prueba: sus eventos son todos de inicio, asi que se puede leer `inicio` sin comprobar. */
export type AtencionConInicio = AtencionDto & { eventos: EventoInicioDto[] };

/** Atencion valida con un estado ABIERTA y un evento HPP_INICIO (y un cierre si se pide). */
export const atencionDePrueba = ({
  n = 1,
  complejidad = 'BAJA',
  cerrada = false,
  pasoActual = 'P01',
}: OpcionesAtencion = {}): AtencionConInicio => {
  const abiertoEn = '2026-12-03T15:42:10.123-05:00';
  const estados: EstadoDto[] = [
    {
      id: uuidDePrueba(n, 'c'),
      orden: 1,
      estado: 'ABIERTA',
      ocurridoEn: abiertoEn,
      motivo: null,
      continuaAtencion: null,
    },
  ];
  if (cerrada) {
    estados.push({
      id: uuidDePrueba(n, 'e'),
      orden: 2,
      estado: 'CERRADA',
      ocurridoEn: '2026-12-03T16:10:00.000-05:00',
      motivo: null,
      continuaAtencion: null,
    });
  }
  return {
    episodioId: uuidDePrueba(n, 'a'),
    visitaId: uuidDePrueba(n, 'b'),
    abiertoEn,
    cerradoEn: cerrada ? '2026-12-03T16:10:00.000-05:00' : null,
    pasoActual,
    estados,
    auditoria: [],
    eventos: [
      {
        id: uuidDePrueba(n, 'd'),
        clase: 'HPP_INICIO',
        sucedidoEn: abiertoEn,
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        inicio: { complejidad, nacimientoFecha: null, pesoKg: null },
      },
    ],
  };
};

/** Datos basicos de la paciente tal como los guarda el evento de inicio. */
export interface DatosBasicosDePrueba {
  nacimientoFecha: string | null;
  pesoKg: number | null;
}

/** Valor vigente de los datos basicos: el del evento de inicio que ninguna correccion reemplaza. */
export const datosVigentes = (atencion: AtencionDto): DatosBasicosDePrueba => {
  const corregidos = new Set(atencion.eventos.map((e) => e.corrigeEventoId));
  const vigente = atencion.eventos.find(
    (e): e is EventoInicioDto => e.clase === 'HPP_INICIO' && !corregidos.has(e.id),
  );
  return {
    nacimientoFecha: vigente?.inicio.nacimientoFecha ?? null,
    pesoKg: vigente?.inicio.pesoKg ?? null,
  };
};

/**
 * Agrega un evento de correccion con los datos basicos y un registro de auditoria por cada dato que
 * cambia (como lo arma la app). `n` distingue los identificadores y `minuto` la hora del cambio.
 */
export const conDatosBasicos = (
  atencion: AtencionDto,
  datos: DatosBasicosDePrueba,
  n = 2,
  minuto = 43,
): AtencionDto => {
  const corregidos = new Set(atencion.eventos.map((e) => e.corrigeEventoId));
  const anterior = atencion.eventos.find(
    (e): e is EventoInicioDto => e.clase === 'HPP_INICIO' && !corregidos.has(e.id),
  );
  if (!anterior) {
    throw new Error('La atencion no tiene evento de inicio vigente');
  }
  const cuando = `2026-12-03T15:${minuto.toString().padStart(2, '0')}:30.456-05:00`;
  const primero = anterior.inicio.nacimientoFecha === null && anterior.inicio.pesoKg === null;
  const evento: EventoInicioDto = {
    id: uuidDePrueba(n, 'd'),
    clase: 'HPP_INICIO',
    sucedidoEn: cuando,
    parametroVersionId: null,
    contenidoVersionId: null,
    corrigeEventoId: anterior.id,
    motivoCorreccion: primero ? 'DATOS_INICIALES' : 'CAMBIO_DE_DATOS',
    inicio: {
      complejidad: anterior.inicio.complejidad,
      nacimientoFecha: datos.nacimientoFecha,
      pesoKg: datos.pesoKg,
    },
  };
  const auditoria: AuditoriaDto[] = [];
  const texto = (peso: number | null): string | null => (peso === null ? null : peso.toFixed(1));
  if (datos.nacimientoFecha !== anterior.inicio.nacimientoFecha) {
    auditoria.push({
      id: uuidDePrueba(n * 2, '9'),
      eventoId: evento.id,
      campo: 'NACIMIENTO_FECHA',
      valorAnterior: anterior.inicio.nacimientoFecha,
      valorNuevo: datos.nacimientoFecha,
      ocurridoEn: cuando,
    });
  }
  if (datos.pesoKg !== anterior.inicio.pesoKg) {
    auditoria.push({
      id: uuidDePrueba(n * 2 + 1, '9'),
      eventoId: evento.id,
      campo: 'PESO_KG',
      valorAnterior: texto(anterior.inicio.pesoKg),
      valorNuevo: texto(datos.pesoKg),
      ocurridoEn: cuando,
    });
  }
  return {
    ...atencion,
    pasoActual: atencion.pasoActual === 'P01' ? 'P03' : atencion.pasoActual,
    eventos: [...atencion.eventos, evento],
    auditoria: [...atencion.auditoria, ...auditoria],
  };
};

/** Detalle de inicio de un evento que se sabe de inicio; falla si es otra clase o no existe. */
export const inicioDe = (evento: EventoDto | undefined): InicioDto => {
  if (evento?.clase !== 'HPP_INICIO') {
    throw new Error('El evento no es de inicio');
  }
  return evento.inicio;
};

/** Medicion valida de prueba (la de la historia de ejemplo: 600 mL, TAS 100, TAD 60, FC 110). */
export const medicionDePrueba = (extra: Partial<MedicionDto> = {}): MedicionDto => ({
  sangradoMl: 600,
  metodo: 'BOLSA_GRADUADA',
  tiempoSangrado: 'MENOS_DE_2H',
  tonoAnormal: false,
  tas: 100,
  tad: 60,
  fc: 110,
  temperaturaC: 36.5,
  sensorio: 'NORMAL',
  perfusion: 'NORMAL',
  llenadoCapilar: 'HASTA_3_SEG',
  hemoglobinaEstado: 'MENOR_DE_10',
  hemoglobinaGdl: 9.5,
  colapsoCoagulopatia: false,
  versionReglas: 'HPP-PARAM-2026-12-03-borrador',
  ...extra,
});

/** Evento de medicion de prueba; `n` distingue el identificador y `minuto` la hora. */
export const eventoMedicionDePrueba = (
  n = 1,
  minuto = 50,
  extra: Partial<MedicionDto> = {},
): EventoMedicionDto => ({
  id: uuidDePrueba(n, '8'),
  clase: 'HPP_MEDICION',
  sucedidoEn: `2026-12-03T15:${minuto.toString().padStart(2, '0')}:00.000-05:00`,
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: null,
  motivoCorreccion: null,
  medicion: medicionDePrueba(extra),
});

/** Agrega una medicion a la atencion y avanza el paso a P05 (la medicion confirmada en P-04). */
export const conMedicion = (
  atencion: AtencionDto,
  n = 1,
  minuto = 50,
  extra: Partial<MedicionDto> = {},
): AtencionDto => ({
  ...atencion,
  pasoActual: 'P05',
  eventos: [...atencion.eventos, eventoMedicionDePrueba(n, minuto, extra)],
});

/** Detalle de activacion de prueba: lider escrito y «Hecho» aun sin marcar. */
export const activacionDePrueba = (extra: Partial<ActivacionDto> = {}): ActivacionDto => ({
  equipoDefinido: false,
  lider: 'Dra. Perez (ginecologia)',
  ...extra,
});

/** Evento de activacion de prueba (contrato v4); `n` distingue el identificador y `minuto` la hora. */
export const eventoActivacionDePrueba = (
  n = 1,
  minuto = 55,
  extra: Partial<ActivacionDto> = {},
  corrige: { id: string; motivo: string } | null = null,
): EventoActivacionDto => ({
  id: uuidDePrueba(n, '7'),
  clase: 'HPP_ACTIVACION',
  sucedidoEn: `2026-12-03T15:${minuto.toString().padStart(2, '0')}:00.000-05:00`,
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: corrige === null ? null : corrige.id,
  motivoCorreccion: corrige === null ? null : corrige.motivo,
  activacion: activacionDePrueba(extra),
});

/** Agrega un evento de activacion a la atencion (el manejo de P-07). */
export const conActivacion = (
  atencion: AtencionDto,
  n = 1,
  minuto = 55,
  extra: Partial<ActivacionDto> = {},
  corrige: { id: string; motivo: string } | null = null,
): AtencionDto => ({
  ...atencion,
  eventos: [...atencion.eventos, eventoActivacionDePrueba(n, minuto, extra, corrige)],
});

/** Detalle de contacto de prueba: el aviso de la confirmacion de P-05. */
export const contactoDePrueba = (extra: Partial<ContactoDto> = {}): ContactoDto => ({
  motivo: 'CONFIRMACION_HPP',
  ...extra,
});

/** Evento de contacto con el Hospital Padrino de prueba (contrato v5; su prefijo '6' no choca con el de la medicion); `n` distingue el identificador y `minuto` la hora. */
export const eventoContactoDePrueba = (
  n = 1,
  minuto = 50,
  extra: Partial<ContactoDto> = {},
): EventoContactoDto => ({
  id: uuidDePrueba(n, '6'),
  clase: 'CONTACTO',
  sucedidoEn: `2026-12-03T15:${minuto.toString().padStart(2, '0')}:00.000-05:00`,
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: null,
  motivoCorreccion: null,
  contacto: contactoDePrueba(extra),
});

/** Agrega un evento de contacto con el Hospital Padrino a la atencion (el «Hecho» de P-05 o P-07). */
export const conContacto = (
  atencion: AtencionDto,
  n = 1,
  minuto = 50,
  extra: Partial<ContactoDto> = {},
): AtencionDto => ({
  ...atencion,
  eventos: [...atencion.eventos, eventoContactoDePrueba(n, minuto, extra)],
});

/** Detalle de actuacion de prueba: el paso de la via aerea (sin via, numero de administracion ni causas). */
export const actuacionDePrueba = (extra: Partial<ActuacionDto> = {}): ActuacionDto => ({
  dominio: 'HPP_AB_CDE',
  codigo: 'VIA_AEREA_PERMEABLE',
  realizada: true,
  via: null,
  dosisOrdinal: null,
  causas: null,
  ...extra,
});

/**
 * Evento de actuacion de prueba (contrato v6; su prefijo '5' no choca con los de las otras clases);
 * `n` distingue el identificador y `minuto` la hora. Con `corrige` es la anulacion de ese registro
 * (`realizada: false`, con el motivo fijo).
 */
export const eventoActuacionDePrueba = (
  n = 1,
  minuto = 52,
  extra: Partial<ActuacionDto> = {},
  corrige: { id: string } | null = null,
): EventoActuacionDto => ({
  id: uuidDePrueba(n, '5'),
  clase: 'ACTUACION',
  sucedidoEn: `2026-12-03T15:${minuto.toString().padStart(2, '0')}:00.000-05:00`,
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: corrige?.id ?? null,
  motivoCorreccion: corrige === null ? null : 'ERROR_DE_REGISTRO',
  actuacion: actuacionDePrueba({ realizada: corrige === null, ...extra }),
});

/** Agrega un evento de actuacion (un paso A-B-C, una dosis o la anulacion de un registro) a la atencion. */
export const conActuacion = (
  atencion: AtencionDto,
  n = 1,
  minuto = 52,
  extra: Partial<ActuacionDto> = {},
  corrige: { id: string } | null = null,
): AtencionDto => ({
  ...atencion,
  eventos: [...atencion.eventos, eventoActuacionDePrueba(n, minuto, extra, corrige)],
});

/** Envio de prueba con clave, usuario e instalacion fijos salvo que se indique otra cosa. */
export const solicitudDePrueba = (
  atencion: AtencionDto,
  extra: Partial<SolicitudSincronizacion> & { clave?: number } = {},
): SolicitudSincronizacion => {
  const { clave = 1, ...resto } = extra;
  return {
    idempotencyKey: uuidDePrueba(clave, 'f'),
    usuarioId: USUARIO_A,
    instalacionId: INSTALACION,
    versionBase: null,
    atencion,
    ...resto,
  };
};
