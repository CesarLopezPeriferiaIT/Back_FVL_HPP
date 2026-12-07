/**
 * Servicio de sincronizacion de la atencion HPP: pasos 6 a 10 del PUT (estados, eventos y
 * auditoria de datos criticos).
 *
 * Una sola transaccion por envio. El recibo de la clave de idempotencia hace que reenviar el mismo
 * envio devuelva la misma respuesta; la version de fila de la visita detecta los envios hechos
 * sobre una version vieja (conflicto). Nada se borra: los eventos y los estados solo se agregan y
 * uno ya guardado no puede cambiar de contenido.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import {
  jsonOrdenado,
  huellaCanonica,
  normalizarAuditoria,
  normalizarEstado,
  normalizarEvento,
} from './canonical.js';
import {
  CarreraDeEscritura,
  errorAtencionInconsistente,
  errorConflictoDeEscritura,
  errorClaveReutilizada,
  errorContenidoModificado,
} from './errors.js';
import { exigirPropietario } from './ownership-policy.js';
import type { RepositoriosHpp, UnitOfWork } from './ports.js';
import type {
  AtencionDto,
  AtencionGuardada,
  AuditoriaDto,
  EstadoDto,
  EventoDto,
  Recibo,
  ResultadoSincronizacion,
  SolicitudSincronizacion,
} from './types.js';

/** Contrato del servicio de sincronizacion. */
export interface HppSyncService {
  sincronizar(solicitud: SolicitudSincronizacion): Promise<ResultadoSincronizacion>;
}

export interface HppSyncServiceDeps {
  unidad: UnitOfWork;
}

const RESUMEN_VACIO = { eventos: 0, estados: 0, cerrada: false } as const;

const mismoEstado = (a: EstadoDto, b: EstadoDto): boolean =>
  jsonOrdenado(normalizarEstado(a)) === jsonOrdenado(normalizarEstado(b));

const mismoEvento = (a: EventoDto, b: EventoDto): boolean =>
  jsonOrdenado(normalizarEvento(a)) === jsonOrdenado(normalizarEvento(b));

const mismaAuditoria = (a: AuditoriaDto, b: AuditoriaDto): boolean =>
  jsonOrdenado(normalizarAuditoria(a)) === jsonOrdenado(normalizarAuditoria(b));

const porId = <T extends { id: string }>(lista: readonly T[]): Map<string, T> =>
  new Map(lista.map((elemento) => [elemento.id, elemento]));

/** Respuesta de un envio ya procesado con la misma clave. */
const repetir = async (
  repositorios: RepositoriosHpp,
  solicitud: SolicitudSincronizacion,
  recibo: Recibo,
  huella: string,
): Promise<ResultadoSincronizacion> => {
  exigirPropietario(recibo.usuarioId, solicitud.usuarioId);
  if (recibo.huella !== huella) {
    throw errorClaveReutilizada();
  }
  if (recibo.estado === 'APLICADA' && recibo.versionResultado !== null) {
    return { tipo: 'repetida', version: recibo.versionResultado };
  }
  // Un conflicto se repite con el estado actual del servidor: el recibo no guarda el resumen.
  const actual = await repositorios.atenciones.cargarBloqueando(solicitud.atencion.episodioId);
  if (!actual) {
    return { tipo: 'conflicto', versionServidor: null, resumen: RESUMEN_VACIO };
  }
  exigirPropietario(actual.usuarioId, solicitud.usuarioId);
  return {
    tipo: 'conflicto',
    versionServidor: actual.version,
    resumen: await repositorios.atenciones.resumenDe(actual.visitaId),
  };
};

/** Registra un conflicto: se anota el recibo y no se escribe nada de la atencion. */
const registrarConflicto = async (
  repositorios: RepositoriosHpp,
  solicitud: SolicitudSincronizacion,
  huella: string,
  existente: AtencionGuardada | null,
): Promise<ResultadoSincronizacion> => {
  const resumen = existente
    ? await repositorios.atenciones.resumenDe(existente.visitaId)
    : RESUMEN_VACIO;
  await repositorios.recibos.insertar({
    id: solicitud.idempotencyKey,
    instalacionId: solicitud.instalacionId,
    usuarioId: solicitud.usuarioId,
    visitaId: existente?.visitaId ?? null,
    atencionId: solicitud.atencion.episodioId,
    huella,
    versionBase: solicitud.versionBase,
    versionResultado: null,
    estado: 'CONFLICTO',
  });
  return { tipo: 'conflicto', versionServidor: existente?.version ?? null, resumen };
};

/** Agrega los estados nuevos; uno existente con otro contenido, o con un orden ocupado, se rechaza. */
const agregarEstados = async (
  repositorios: RepositoriosHpp,
  atencion: AtencionDto,
  usuarioId: string,
  existentes: readonly EstadoDto[],
): Promise<void> => {
  const porIdExistente = porId(existentes);
  const ordenOcupado = new Map(existentes.map((estado) => [estado.orden, estado.id]));
  for (const estado of atencion.estados) {
    const previo = porIdExistente.get(estado.id);
    if (previo) {
      if (!mismoEstado(previo, estado)) {
        throw errorContenidoModificado('estado');
      }
      continue;
    }
    const duenoDelOrden = ordenOcupado.get(estado.orden);
    if (duenoDelOrden !== undefined && duenoDelOrden !== estado.id) {
      throw errorContenidoModificado('estado');
    }
    await repositorios.atenciones.insertarEstado(atencion.visitaId, estado, usuarioId);
    ordenOcupado.set(estado.orden, estado.id);
  }
};

/**
 * Agrega los eventos nuevos. Una correccion se inserta cuando el evento que corrige ya esta en la
 * base (porque exista o porque se inserto antes en este mismo envio); un ciclo entre correcciones
 * no tiene por donde empezar y se rechaza.
 */
const agregarEventos = async (
  repositorios: RepositoriosHpp,
  atencion: AtencionDto,
  usuarioId: string,
  existentes: readonly EventoDto[],
): Promise<void> => {
  const porIdExistente = porId(existentes);
  const conocidos = new Set([...porIdExistente.keys(), ...atencion.eventos.map((e) => e.id)]);
  const nuevos: EventoDto[] = [];
  for (const evento of atencion.eventos) {
    if (evento.corrigeEventoId !== null && !conocidos.has(evento.corrigeEventoId)) {
      throw errorAtencionInconsistente();
    }
    const previo = porIdExistente.get(evento.id);
    if (previo) {
      if (!mismoEvento(previo, evento)) {
        throw errorContenidoModificado('evento');
      }
      continue;
    }
    nuevos.push(evento);
  }

  const guardados = new Set(porIdExistente.keys());
  let pendientes = nuevos;
  while (pendientes.length > 0) {
    const listos = pendientes.filter(
      (evento) => evento.corrigeEventoId === null || guardados.has(evento.corrigeEventoId),
    );
    if (listos.length === 0) {
      throw errorAtencionInconsistente();
    }
    for (const evento of listos) {
      await repositorios.atenciones.insertarEvento(atencion.visitaId, evento, usuarioId);
      guardados.add(evento.id);
    }
    pendientes = pendientes.filter((evento) => !listos.includes(evento));
  }
};

/**
 * Agrega los registros de auditoria nuevos, despues de los eventos (cada registro apunta a un
 * evento). Uno ya guardado se ignora si es igual y se rechaza si cambio de contenido: la auditoria
 * es historia y no se corrige. El resultado no depende del orden de la lista.
 */
const agregarAuditoria = async (
  repositorios: RepositoriosHpp,
  atencion: AtencionDto,
  usuarioId: string,
  existentes: readonly AuditoriaDto[],
): Promise<void> => {
  const porIdExistente = porId(existentes);
  const ordenadas = [...atencion.auditoria].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const auditoria of ordenadas) {
    const previa = porIdExistente.get(auditoria.id);
    if (previa) {
      if (!mismaAuditoria(previa, auditoria)) {
        throw errorContenidoModificado('auditoria');
      }
      continue;
    }
    await repositorios.auditorias.insertar(atencion.visitaId, auditoria, usuarioId);
  }
};

const procesar = async (
  repositorios: RepositoriosHpp,
  solicitud: SolicitudSincronizacion,
  huella: string,
): Promise<ResultadoSincronizacion> => {
  const { atencion } = solicitud;

  // 6. Recibo de la clave de idempotencia.
  const recibo = await repositorios.recibos.buscar(solicitud.idempotencyKey);
  if (recibo) {
    return repetir(repositorios, solicitud, recibo, huella);
  }

  // 7. Propiedad de la atencion que ya existe.
  const existente = await repositorios.atenciones.cargarBloqueando(atencion.episodioId);
  if (existente) {
    exigirPropietario(existente.usuarioId, solicitud.usuarioId);
    if (existente.visitaId !== atencion.visitaId) {
      throw errorAtencionInconsistente();
    }
  }

  // 8. Version: la app debe haber partido de la version que el servidor tiene hoy.
  const versionEsperada = existente ? existente.version : null;
  if (solicitud.versionBase !== versionEsperada) {
    return registrarConflicto(repositorios, solicitud, huella, existente);
  }

  // 9. Escritura.
  if (existente) {
    await repositorios.atenciones.actualizar(atencion);
  } else {
    await repositorios.atenciones.crear(atencion, solicitud.usuarioId);
  }
  const estadosActuales = existente ? await repositorios.atenciones.estadosDe(atencion.visitaId) : [];
  const eventosActuales = existente ? await repositorios.atenciones.eventosDe(atencion.visitaId) : [];
  await agregarEstados(repositorios, atencion, solicitud.usuarioId, estadosActuales);
  await agregarEventos(repositorios, atencion, solicitud.usuarioId, eventosActuales);
  const auditoriasActuales = existente
    ? await repositorios.auditorias.deLaVisita(atencion.visitaId)
    : [];
  await agregarAuditoria(repositorios, atencion, solicitud.usuarioId, auditoriasActuales);
  const version = await repositorios.atenciones.versionDe(atencion.visitaId);
  await repositorios.recibos.insertar({
    id: solicitud.idempotencyKey,
    instalacionId: solicitud.instalacionId,
    usuarioId: solicitud.usuarioId,
    visitaId: atencion.visitaId,
    atencionId: atencion.episodioId,
    huella,
    versionBase: solicitud.versionBase,
    versionResultado: version,
    estado: 'APLICADA',
  });

  // 10. 201 si se creo, 200 si se actualizo.
  return { tipo: existente ? 'aplicada' : 'creada', version };
};

/**
 * Crea el servicio de sincronizacion. La huella se calcula aqui, sobre el cuerpo ya validado.
 */
export const createHppSyncService = ({ unidad }: HppSyncServiceDeps): HppSyncService => ({
  sincronizar: async (solicitud) => {
    const huella = huellaCanonica(solicitud.atencion);
    const intentar = (): Promise<ResultadoSincronizacion> =>
      unidad.ejecutar((repositorios) => procesar(repositorios, solicitud, huella));
    try {
      return await intentar();
    } catch (error) {
      if (!(error instanceof CarreraDeEscritura)) {
        throw error;
      }
    }
    // Dos envios simultaneos que crean lo mismo: el perdedor repite y encuentra lo del ganador.
    try {
      return await intentar();
    } catch (error) {
      throw error instanceof CarreraDeEscritura ? errorConflictoDeEscritura() : error;
    }
  },
});
