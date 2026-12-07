/**
 * Contratos que la sincronizacion de la atencion HPP exige a la infraestructura.
 *
 * Los repositorios se entregan ya ligados a una transaccion: `UnitOfWork.ejecutar` abre la
 * transaccion, ejecuta el trabajo con esos repositorios y confirma, o revierte todo si el trabajo
 * lanza un error. Asi el dominio no conoce SQL Server y se prueba con dobles en memoria.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type {
  AtencionDto,
  AtencionGuardada,
  AuditoriaDto,
  EstadoDto,
  EventoDto,
  Recibo,
  ResumenAtencion,
  VersionAtencion,
} from './types.js';

/** Recibos de sincronizacion (mat_sync_operacion). */
export interface RecibosHpp {
  buscar(id: string): Promise<Recibo | null>;
  insertar(recibo: Recibo): Promise<void>;
}

/** Atencion HPP: episodio, visita, estados y eventos con su detalle. */
export interface AtencionesHpp {
  /** Lee la atencion y la bloquea hasta el final de la transaccion; null si no existe. */
  cargarBloqueando(episodioId: string): Promise<AtencionGuardada | null>;
  /** Crea el episodio y la visita. */
  crear(atencion: AtencionDto, usuarioId: string): Promise<void>;
  /** Actualiza paso actual y fin de visita, y cierre del episodio: la version avanza. */
  actualizar(atencion: AtencionDto): Promise<void>;
  estadosDe(visitaId: string): Promise<EstadoDto[]>;
  eventosDe(visitaId: string): Promise<EventoDto[]>;
  insertarEstado(visitaId: string, estado: EstadoDto, usuarioId: string): Promise<void>;
  insertarEvento(visitaId: string, evento: EventoDto, usuarioId: string): Promise<void>;
  /** Version actual de la visita (base64). */
  versionDe(visitaId: string): Promise<VersionAtencion>;
  resumenDe(visitaId: string): Promise<ResumenAtencion>;
}

/** Auditoria de cambios de datos criticos (mat_hpp_auditoria_dato): solo se lee y se agrega. */
export interface AuditoriasHpp {
  /** Registros de la visita, ordenados por instante y luego por identificador. */
  deLaVisita(visitaId: string): Promise<AuditoriaDto[]>;
  /** Agrega un registro; la hora de recepcion la pone la base. Nunca actualiza ni borra. */
  insertar(visitaId: string, auditoria: AuditoriaDto, usuarioId: string): Promise<void>;
}

/** Repositorios ligados a la transaccion en curso. */
export interface RepositoriosHpp {
  recibos: RecibosHpp;
  atenciones: AtencionesHpp;
  auditorias: AuditoriasHpp;
}

/** Ejecuta un trabajo en una sola transaccion: todo o nada. */
export interface UnitOfWork {
  ejecutar<T>(trabajo: (repositorios: RepositoriosHpp) => Promise<T>): Promise<T>;
}
