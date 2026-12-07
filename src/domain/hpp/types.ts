/**
 * Tipos del contrato de sincronizacion de la atencion HPP (cuerpo del PUT).
 *
 * Una atencion HPP es un episodio con una visita: no incluye datos de identidad de la paciente
 * (solo su fecha de nacimiento y su peso, que son datos clinicos de la atencion).
 * Los identificadores son UUID v4 en minuscula y las fechas son ISO 8601 con desplazamiento y tres
 * decimales. El usuario que registra cada fila no viaja en el cuerpo: se toma del token.
 *
 * @author Jorge Vidal Orozco
 * @version 1.5.0
 */

/** Estados de la visita registrados en mat_estado_visita. */
export const ESTADOS_VISITA = ['ABIERTA', 'PAUSADA', 'REANUDADA', 'CERRADA'] as const;
export type EstadoVisita = (typeof ESTADOS_VISITA)[number];

/** Clases de evento que el servicio sabe guardar; las demas llegan con sus unidades. */
export const CLASES_EVENTO = [
  'HPP_INICIO',
  'HPP_MEDICION',
  'HPP_ACTIVACION',
  'CONTACTO',
  'ACTUACION',
] as const;
export type ClaseEvento = (typeof CLASES_EVENTO)[number];

/** Nivel de complejidad del hospital, como lo guarda mat_hpp_inicio. */
export const COMPLEJIDADES = ['BAJA', 'MEDIANA_ALTA'] as const;
export type Complejidad = (typeof COMPLEJIDADES)[number];

/** Datos criticos que se auditan: cada cambio de su valor deja un registro (E-07). */
export const CAMPOS_AUDITORIA = ['NACIMIENTO_FECHA', 'PESO_KG', 'LIDER'] as const;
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

/** Longitud maxima del texto del lider (V-36): la misma que admite el valor auditado. */
export const MAXIMO_LIDER = 40;

/**
 * Detalle del evento de activacion del equipo (UoW-HU-11, contrato v4): si el equipo ya definio al
 * lider y las posiciones («Hecho» de P-07) y el texto libre con el nombre o el rol del lider. La
 * hora de «Hecho» es la del evento; el texto viaja ya normalizado (sin espacios de mas) o `null`.
 * Las dos claves son obligatorias.
 */
export interface ActivacionDto {
  equipoDefinido: boolean;
  lider: string | null;
}

/** Motivos por los que se registra un contacto con el Hospital Padrino (UoW-HU-13, contrato v5). */
export const MOTIVOS_CONTACTO = ['CONFIRMACION_HPP', 'ESTADIO'] as const;
export type MotivoContacto = (typeof MOTIVOS_CONTACTO)[number];

/**
 * Detalle del evento de contacto con el Hospital Padrino (UoW-HU-13, contrato v5): la hora del
 * contacto es la del evento y el motivo dice a que aviso responde («Hecho» de P-05 o de P-07). No
 * viaja ningun dato de la paciente: la app solo marca el numero y deja constancia de la hora. La clave
 * es obligatoria.
 */
export interface ContactoDto {
  motivo: MotivoContacto;
}

/**
 * Dominios del catalogo compartido (`mat_opcion`) de una actuacion: los pasos A-E y sus medicamentos
 * (`HPP_AB_CDE`, contrato v6 y v7) y las medidas ante «NO hay control del sangrado»
 * (`HPP_SEGUNDA_LINEA`, contrato v7).
 */
export const DOMINIOS_ACTUACION = ['HPP_AB_CDE', 'HPP_SEGUNDA_LINEA'] as const;
export type DominioActuacion = (typeof DOMINIOS_ACTUACION)[number];

/**
 * Codigos de una actuacion que la app puede enviar. Son los del catalogo compartido: los doce de
 * `HPP_AB_CDE` (UoW-HU-14 y UoW-HU-15; el diagnostico 4T y evitar la hipotermia son de HU-15) y los tres
 * de `HPP_SEGUNDA_LINEA` que usa UoW-HU-16 (contrato v7).
 */
export const CODIGOS_ACTUACION = [
  'VIA_AEREA_PERMEABLE',
  'OXIMETRIA_Y_VENTILACION',
  'ACCESOS_VENOSOS',
  'BOLO_DE_CRISTALOIDES',
  'OXITOCINA',
  'METILERGONOVINA',
  'MISOPROSTOL',
  'ACIDO_TRANEXAMICO',
  'SOLICITUD_DE_PARACLINICOS',
  'MASAJE_UTERINO',
  'DIAGNOSTICO_4T',
  'EVITAR_HIPOTERMIA',
  'TANN',
  'COMPRESION_EXTERNA_DE_LA_AORTA',
  'BALON_HEMOSTATICO',
] as const;
export type CodigoActuacion = (typeof CODIGOS_ACTUACION)[number];

/** A que dominio del catalogo pertenece cada codigo: un codigo solo vale en su dominio. */
export const DOMINIO_DE_CODIGO_ACTUACION: Readonly<Record<CodigoActuacion, DominioActuacion>> = {
  VIA_AEREA_PERMEABLE: 'HPP_AB_CDE',
  OXIMETRIA_Y_VENTILACION: 'HPP_AB_CDE',
  ACCESOS_VENOSOS: 'HPP_AB_CDE',
  BOLO_DE_CRISTALOIDES: 'HPP_AB_CDE',
  OXITOCINA: 'HPP_AB_CDE',
  METILERGONOVINA: 'HPP_AB_CDE',
  MISOPROSTOL: 'HPP_AB_CDE',
  ACIDO_TRANEXAMICO: 'HPP_AB_CDE',
  SOLICITUD_DE_PARACLINICOS: 'HPP_AB_CDE',
  MASAJE_UTERINO: 'HPP_AB_CDE',
  DIAGNOSTICO_4T: 'HPP_AB_CDE',
  EVITAR_HIPOTERMIA: 'HPP_AB_CDE',
  TANN: 'HPP_SEGUNDA_LINEA',
  COMPRESION_EXTERNA_DE_LA_AORTA: 'HPP_SEGUNDA_LINEA',
  BALON_HEMOSTATICO: 'HPP_SEGUNDA_LINEA',
};

/**
 * Causas del diagnostico diferencial 4T (dominio `HPP_4T` del catalogo compartido, UoW-HU-15, contrato
 * v7), en el orden del catalogo: es tambien el orden canonico de `causas`.
 */
export const CAUSAS_4T = ['TONO', 'TRAUMA', 'TEJIDO', 'TROMBINA'] as const;
export type Causa4T = (typeof CAUSAS_4T)[number];

/** Dominio del catalogo compartido de las causas 4T y clase con la que se guardan en `mat_seleccion`. */
export const DOMINIO_CAUSAS_4T = 'HPP_4T';

/** Medicamentos: cada administracion es un evento con su numero de dosis (`dosisOrdinal`). */
export const CODIGOS_ACTUACION_MEDICAMENTO = [
  'OXITOCINA',
  'METILERGONOVINA',
  'MISOPROSTOL',
  'ACIDO_TRANEXAMICO',
] as const satisfies readonly CodigoActuacion[];

/** Vias del misoprostol: la unica que viaja (V-38, supuesto). */
export const VIAS_ACTUACION = ['SUBLINGUAL', 'INTRARRECTAL'] as const;
export type ViaActuacion = (typeof VIAS_ACTUACION)[number];

/** Motivo fijo con el que se anula un registro equivocado de un paso o de un medicamento. */
export const MOTIVO_ANULACION_ACTUACION = 'ERROR_DE_REGISTRO';

/** Tope de eventos de actuacion por atencion (UoW-HU-14): el mismo que la app. */
export const MAXIMO_ACTUACIONES = 200;

/**
 * Detalle del evento de actuacion (UoW-HU-14, contrato v6; v7 en UoW-HU-15 y UoW-HU-16): un paso A-E,
 * una administracion de un medicamento o una medida de segunda linea del protocolo. `realizada` es
 * verdadero en un registro y falso en la anulacion de uno equivocado (que lleva `corrigeEventoId`). La
 * dosis es la del protocolo y no viaja: solo la via del misoprostol y el numero de la administracion.
 * `causas` solo la lleva el diagnostico 4T cuando es una seleccion de causas (un registro que nunca se
 * anula: la ultima seleccion vale) y es nula en el «Hecho» del paso D y en las demas actuaciones. Las
 * seis claves son obligatorias.
 */
export interface ActuacionDto {
  dominio: DominioActuacion;
  codigo: CodigoActuacion;
  realizada: boolean;
  via: ViaActuacion | null;
  dosisOrdinal: number | null;
  causas: Causa4T[] | null;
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

/**
 * Evento de activacion del equipo (detalle `activacion`). El primero no corrige a otro; cada cambio
 * posterior del lider o el «Hecho» es un evento nuevo que corrige al anterior de la cadena.
 */
export interface EventoActivacionDto extends EventoBaseDto {
  clase: 'HPP_ACTIVACION';
  activacion: ActivacionDto;
}

/**
 * Evento de contacto con el Hospital Padrino (detalle `contacto`): nunca corrige a otro evento ni se
 * corrige, y no lleva version de reglas ni de contenido. Una atencion admite varios.
 */
export interface EventoContactoDto extends EventoBaseDto {
  clase: 'CONTACTO';
  contacto: ContactoDto;
}

/**
 * Evento de actuacion (detalle `actuacion`): un registro no corrige a otro; la anulacion de uno
 * equivocado es un evento nuevo con `realizada: false` que lo senala en `corrigeEventoId`.
 */
export interface EventoActuacionDto extends EventoBaseDto {
  clase: 'ACTUACION';
  actuacion: ActuacionDto;
}

/** Evento clinico inmutable con el detalle de su clase (union discriminada por `clase`). */
export type EventoDto =
  | EventoInicioDto
  | EventoMedicionDto
  | EventoActivacionDto
  | EventoContactoDto
  | EventoActuacionDto;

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
