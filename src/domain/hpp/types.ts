/**
 * Tipos del contrato de sincronizacion de la atencion HPP (cuerpo del PUT).
 *
 * Una atencion HPP es un episodio con una visita: no incluye datos de identidad de la paciente
 * (solo su fecha de nacimiento y su peso, que son datos clinicos de la atencion).
 * Los identificadores son UUID v4 en minuscula y las fechas son ISO 8601 con desplazamiento y tres
 * decimales. El usuario que registra cada fila no viaja en el cuerpo: se toma del token.
 *
 * @author Jorge Vidal Orozco
 * @version 1.1.0
 */

/** Estados de la visita registrados en mat_estado_visita. */
export const ESTADOS_VISITA = ['ABIERTA', 'PAUSADA', 'REANUDADA', 'CERRADA'] as const;
export type EstadoVisita = (typeof ESTADOS_VISITA)[number];

/** Clases de evento que el servicio sabe guardar; las demas llegan con sus unidades. */
export const CLASES_EVENTO = ['HPP_INICIO', 'HPP_MEDICION'] as const;
export type ClaseEvento = (typeof CLASES_EVENTO)[number];

/** Nivel de complejidad del hospital, como lo guarda mat_hpp_inicio. */
export const COMPLEJIDADES = ['BAJA', 'MEDIANA_ALTA'] as const;
export type Complejidad = (typeof COMPLEJIDADES)[number];

/** Datos criticos que se auditan: cada cambio de su valor deja un registro (E-07). */
export const CAMPOS_AUDITORIA = ['NACIMIENTO_FECHA', 'PESO_KG'] as const;
export type CampoAuditoria = (typeof CAMPOS_AUDITORIA)[number];

/**
 * Detalle del evento de inicio. La fecha de nacimiento (`YYYY-MM-DD`) y el peso (kg con un
 * decimal) son nulos mientras no se registren; el valor vigente es el del ultimo evento de la cadena.
 */
export interface InicioDto {
  complejidad: Complejidad;
  nacimientoFecha: string | null;
  pesoKg: number | null;
}

/** Cambio de estado de la visita. `orden` empieza en 1 y no se repite. */
export interface EstadoDto {
  id: string;
  orden: number;
  estado: EstadoVisita;
  ocurridoEn: string;
  motivo: string | null;
  continuaAtencion: boolean | null;
}

/** Metodo con el que se midio el sangrado (mat_hpp_medicion.metodo). */
export const METODOS_MEDICION = ['BOLSA_GRADUADA', 'PESO_COMPRESAS', 'ESTIMACION_VISUAL'] as const;
export type MetodoMedicion = (typeof METODOS_MEDICION)[number];

/** Tiempo que lleva el sangrado (mat_hpp_medicion.tiempo_sangrado). */
export const TIEMPOS_SANGRADO = ['MENOS_DE_2H', 'DOS_HORAS_O_MAS'] as const;
export type TiempoSangrado = (typeof TIEMPOS_SANGRADO)[number];

/** Estado de conciencia (mat_hpp_medicion.sensorio). */
export const SENSORIOS = ['NORMAL', 'AGITADA', 'CONFUSA', 'LETARGICA_SIN_RESPUESTA'] as const;
export type Sensorio = (typeof SENSORIOS)[number];

/** Color y estado de la piel (mat_hpp_medicion.perfusion). */
export const PERFUSIONES = ['NORMAL', 'PALIDA_SUDOROSA', 'CIANOTICA'] as const;
export type Perfusion = (typeof PERFUSIONES)[number];

/** Llenado capilar (mat_hpp_medicion.llenado_capilar). */
export const LLENADOS_CAPILARES = ['HASTA_3_SEG', 'MAS_DE_3_SEG'] as const;
export type LlenadoCapilar = (typeof LLENADOS_CAPILARES)[number];

/** Estado de la hemoglobina (mat_hpp_medicion.hemoglobina_estado). */
export const ESTADOS_HEMOGLOBINA = ['MENOR_DE_10', 'NO_DISPONIBLE'] as const;
export type EstadoHemoglobina = (typeof ESTADOS_HEMOGLOBINA)[number];

/**
 * Detalle del evento de medicion: lo que la persona digito y la version de las reglas con que se
 * confirmo. El indice de shock, el resultado y el estadio no viajan: se recalculan con las reglas.
 * Todas las claves son obligatorias; las opcionales viajan como `null`. La temperatura y la
 * hemoglobina llevan un decimal como maximo.
 */
export interface MedicionDto {
  sangradoMl: number;
  metodo: MetodoMedicion | null;
  tiempoSangrado: TiempoSangrado;
  tonoAnormal: boolean | null;
  tas: number;
  tad: number;
  fc: number;
  temperaturaC: number | null;
  sensorio: Sensorio | null;
  perfusion: Perfusion | null;
  llenadoCapilar: LlenadoCapilar | null;
  hemoglobinaEstado: EstadoHemoglobina | null;
  hemoglobinaGdl: number | null;
  colapsoCoagulopatia: boolean | null;
  versionReglas: string;
}

/** Campos comunes de todo evento clinico inmutable. */
interface EventoBaseDto {
  id: string;
  sucedidoEn: string;
  parametroVersionId: string | null;
  contenidoVersionId: string | null;
  corrigeEventoId: string | null;
  motivoCorreccion: string | null;
}

/** Evento de inicio de la atencion (detalle `inicio`). */
export interface EventoInicioDto extends EventoBaseDto {
  clase: 'HPP_INICIO';
  inicio: InicioDto;
}

/** Evento de medicion confirmada (detalle `medicion`): nunca se corrige ni se borra. */
export interface EventoMedicionDto extends EventoBaseDto {
  clase: 'HPP_MEDICION';
  medicion: MedicionDto;
}

/** Evento clinico inmutable con el detalle de su clase (union discriminada por `clase`). */
export type EventoDto = EventoInicioDto | EventoMedicionDto;

/**
 * Registro de auditoria de un cambio de dato critico. Los valores viajan como texto (la fecha como
 * `YYYY-MM-DD` y el peso con un decimal); nulo es «sin valor». El actor sale del token y la hora de
 * recepcion la pone el servidor.
 */
export interface AuditoriaDto {
  id: string;
  eventoId: string;
  campo: CampoAuditoria;
  valorAnterior: string | null;
  valorNuevo: string | null;
  ocurridoEn: string;
}

/** Atencion completa tal como la envia la app. */
export interface AtencionDto {
  episodioId: string;
  visitaId: string;
  abiertoEn: string;
  cerradoEn: string | null;
  pasoActual: string | null;
  estados: EstadoDto[];
  eventos: EventoDto[];
  auditoria: AuditoriaDto[];
}

/** Version de la atencion en el servidor: la version de fila de la visita, en base64 (8 bytes). */
export type VersionAtencion = string;

/** Lo que se sabe de una atencion que ya existe en el servidor. */
export interface AtencionGuardada {
  episodioId: string;
  visitaId: string;
  usuarioId: string;
  version: VersionAtencion;
}

/** Conteos que acompanan a un conflicto para que la app muestre de que se trata. */
export interface ResumenAtencion {
  eventos: number;
  estados: number;
  cerrada: boolean;
}

/** Estado de un recibo de sincronizacion. */
export type EstadoRecibo = 'APLICADA' | 'CONFLICTO';

/** Recibo que deja cada PUT procesado: es lo que hace idempotente el envio. */
export interface Recibo {
  id: string;
  instalacionId: string;
  usuarioId: string;
  visitaId: string | null;
  atencionId: string;
  huella: string;
  versionBase: VersionAtencion | null;
  versionResultado: VersionAtencion | null;
  estado: EstadoRecibo;
}

/** Envio ya validado que recibe el servicio de sincronizacion. */
export interface SolicitudSincronizacion {
  idempotencyKey: string;
  usuarioId: string;
  instalacionId: string;
  versionBase: VersionAtencion | null;
  atencion: AtencionDto;
}

/** Resultado de un envio. Los errores se lanzan como AppError. */
export type ResultadoSincronizacion =
  | { tipo: 'creada'; version: VersionAtencion }
  | { tipo: 'aplicada'; version: VersionAtencion }
  /** El mismo envio ya se habia procesado (misma clave y mismo contenido): se responde igual, sin escribir. */
  | { tipo: 'repetida'; version: VersionAtencion }
  | { tipo: 'conflicto'; versionServidor: VersionAtencion | null; resumen: ResumenAtencion };
