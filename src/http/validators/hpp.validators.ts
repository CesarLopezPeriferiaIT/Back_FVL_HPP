/**
 * Validacion estricta del cuerpo del PUT de sincronizacion de la atencion HPP.
 *
 * - Ningun campo desconocido: `strictObject` rechaza cualquier dato extra, entre ellos cualquier
 *   dato de identidad de la paciente (nombre, documento, contacto): la atencion es seudonima.
 * - Los identificadores que genera la app son UUID v4 en minuscula; las referencias a filas del
 *   servidor (version de parametros y de contenido) aceptan cualquier UUID porque las crea la
 *   Fundacion.
 * - Las fechas son ISO 8601 con desplazamiento, validas en el calendario y entre 2000 y 2100.
 * - La fecha de nacimiento es un dia calendario real entre 1900 y 2100 y el peso es mayor que cero,
 *   hasta 500,0 kg con un decimal. Las reglas de captura (no futura, edad y peso plausibles) son
 *   de la pantalla y no se repiten aqui (D2-16).
 * - Un evento de medicion (UoW-HU-03) lleva enumeraciones cerradas, enteros para mL, TAS, TAD y FC
 *   y un decimal para temperatura y hemoglobina. Los techos absolutos (volumen 10.000 mL; TAS, TAD
 *   y FC 300; temperatura 25,0 a 45,0 °C; hemoglobina 1,0 a 30,0 g/dL) y TAS > TAD son los que la
 *   base rechazaria: un valor que la base rechace dejaria la atencion trabada, asi que se responde 400.
 *   Una medicion nunca se corrige ni lleva version de parametros o de contenido (el catalogo aun no
 *   se publica) y una atencion tiene a lo mas 200.
 * - Un evento de activacion (UoW-HU-11, contrato v4) lleva si el equipo ya definio al lider y las
 *   posiciones y el texto del lider: una linea de hasta 40 caracteres con letras, digitos, espacios
 *   y `. , ' ( ) / -`, sin espacios al principio, al final ni dobles. Puede corregir a otro evento
 *   de activacion (cada cambio es uno nuevo), no lleva version de parametros ni de contenido (el
 *   catalogo aun no se publica) y una atencion tiene a lo mas 100. La auditoria del lider cumple la
 *   misma regla de texto.
 * - Un evento de actuacion (UoW-HU-14, contrato v6) es un paso A-B-C o una administracion de un
 *   medicamento del dominio `HPP_AB_CDE`, o (contrato v7, UoW-HU-15 y UoW-HU-16) el paso D o E, o una
 *   medida de segunda linea del dominio `HPP_SEGUNDA_LINEA` (un codigo solo vale en su dominio): lleva
 *   el codigo del catalogo, `realizada`, la via (solo el misoprostol), el numero de la administracion
 *   (solo los medicamentos) y `causas` (solo la seleccion de causas del diagnostico 4T: sin repetir, y
 *   una seleccion no se anula). Un registro es `realizada:
 *   true` y no corrige a otro; la anulacion de uno equivocado es `realizada: false`, senala al registro
 *   (del mismo envio, con el mismo codigo, via y numero, y que nadie mas anule) y su unico motivo es
 *   `ERROR_DE_REGISTRO`. No lleva version de parametros ni de contenido y una atencion tiene a lo mas 200.
 * - Los mensajes de error no repiten el valor recibido: el cuerpo puede contener datos clinicos.
 *
 * @author Jorge Vidal Orozco
 * @version 1.6.0
 */
import { z } from 'zod';
import { fechaCanonica, instanteDe } from '../../domain/hpp/canonical.js';
import {
  CAMPOS_AUDITORIA,
  CAUSAS_4T,
  CODIGOS_ACTUACION,
  CODIGOS_ACTUACION_MEDICAMENTO,
  COMPLEJIDADES,
  DOMINIO_DE_CODIGO_ACTUACION,
  DOMINIOS_ACTUACION,
  ESTADOS_HEMOGLOBINA,
  ESTADOS_VISITA,
  LLENADOS_CAPILARES,
  MAXIMO_ACTUACIONES,
  MAXIMO_LIDER,
  METODOS_MEDICION,
  MOTIVO_ANULACION_ACTUACION,
  MOTIVOS_CONTACTO,
  PERFUSIONES,
  SENSORIOS,
  TIEMPOS_SANGRADO,
  VIAS_ACTUACION,
  type AtencionDto,
  type CodigoActuacion,
} from '../../domain/hpp/types.js';

/** Maximo de estados y de eventos por atencion: con el limite de tamano del cuerpo sobra margen. */
export const MAXIMO_ESTADOS = 200;
export const MAXIMO_EVENTOS = 1000;
/** Maximo de registros de auditoria por atencion (E-07). */
export const MAXIMO_AUDITORIAS = 1000;
/** Maximo de mediciones por atencion (D3-08): deja espacio a los eventos de las historias siguientes. */
export const MAXIMO_MEDICIONES = 200;
/** Maximo de eventos de activacion por atencion (cada cambio del lider o el «Hecho» es uno). */
export const MAXIMO_ACTIVACIONES = 100;
/** Maximo de eventos de contacto con el Hospital Padrino por atencion (UoW-HU-13): el mismo tope que la app. */
export const MAXIMO_CONTACTOS = 50;
export { MAXIMO_ACTUACIONES };

const esMedicamento = (codigo: CodigoActuacion): boolean =>
  (CODIGOS_ACTUACION_MEDICAMENTO as readonly string[]).includes(codigo);

/**
 * Techos absolutos de una medicion (D3-12). Son los mismos que usa la app; el servidor los repite
 * porque es quien responde por lo que acepta la base.
 */
export const TECHOS_MEDICION = {
  sangradoMlMaximo: 10_000,
  presionMaxima: 300,
  frecuenciaCardiacaMaxima: 300,
  temperaturaMinimaC: 25,
  temperaturaMaximaC: 45,
  hemoglobinaMinimaGdl: 1,
  hemoglobinaMaximaGdl: 30,
  versionReglasMaximo: 60,
} as const;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UUID_CUALQUIERA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Version de fila: 8 bytes en base64 estandar (12 caracteres con relleno). */
const VERSION_BASE64 = /^[A-Za-z0-9+/]{11}=$/;
/** Codigo del paso del flujo: solo caracteres seguros, sin espacios. */
const CODIGO_DE_PASO = /^[A-Za-z0-9_.-]{1,40}$/;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-](\d{2}):(\d{2}))$/;

const ANIO_MINIMO = 2000;
const ANIO_MAXIMO = 2100;

/** Fecha de nacimiento: dia calendario `YYYY-MM-DD` entre 1900-01-01 y 2100-12-31 (D2-16). */
const FECHA_NACIMIENTO = /^(\d{4})-(\d{2})-(\d{2})$/;
const ANIO_NACIMIENTO_MINIMO = 1900;
const PESO_MAXIMO_KG = 500;
/** Texto de un valor auditado: hasta 40 caracteres, igual que la columna. */
const MAXIMO_VALOR_AUDITADO = 40;

/**
 * Texto del lider (V-36): una linea de 1 a 40 caracteres que empieza con letra o digito y solo
 * lleva letras, digitos, espacios y `. , ' ( ) / -`, sin espacios de mas. No admite saltos de
 * linea, signos de marcado ni caracteres de control.
 */
const LIDER = /^[\p{L}\p{N}][\p{L}\p{N} .,'()/-]*$/u;

/** Verdadero si el texto cumple la regla del lider: longitud, caracteres y espacios normalizados. */
export const liderValido = (valor: string): boolean =>
  valor.length >= 1 &&
  valor.length <= MAXIMO_LIDER &&
  LIDER.test(valor) &&
  valor === valor.trim() &&
  !valor.includes('  ');

/** Dia calendario `YYYY-MM-DD` real entre 1900-01-01 y 2100-12-31. */
export const fechaNacimientoValida = (valor: string): boolean => {
  const partes = FECHA_NACIMIENTO.exec(valor);
  if (!partes) {
    return false;
  }
  const [anio, mes, dia] = partes.slice(1, 4).map(Number) as [number, number, number];
  if (anio < ANIO_NACIMIENTO_MINIMO || anio > ANIO_MAXIMO || mes < 1 || mes > 12 || dia < 1) {
    return false;
  }
  const calendario = new Date(Date.UTC(anio, mes - 1, dia));
  return calendario.getUTCMonth() === mes - 1 && calendario.getUTCDate() === dia;
};

/** Peso en kg: mayor que cero, hasta 500,0 y con un decimal como maximo. */
export const pesoKgValido = (valor: number): boolean =>
  Number.isFinite(valor) &&
  valor > 0 &&
  valor <= PESO_MAXIMO_KG &&
  Math.abs(valor * 10 - Math.round(valor * 10)) < 1e-9;

/** Fecha ISO 8601 con desplazamiento, valida en el calendario y dentro del rango admitido. */
export const fechaIsoValida = (valor: string): boolean => {
  const partes = FECHA.exec(valor);
  if (!partes) {
    return false;
  }
  const [anio, mes, dia, hora, minuto, segundo] = partes.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (anio < ANIO_MINIMO || anio > ANIO_MAXIMO || mes < 1 || mes > 12 || dia < 1) {
    return false;
  }
  if (hora > 23 || minuto > 59 || segundo > 59) {
    return false;
  }
  // El dia debe existir en el mes: Date.UTC corrige los dias de mas y el viaje de ida y vuelta lo delata.
  const calendario = new Date(Date.UTC(anio, mes - 1, dia));
  if (calendario.getUTCMonth() !== mes - 1 || calendario.getUTCDate() !== dia) {
    return false;
  }
  if (partes[8] !== undefined && partes[9] !== undefined) {
    const horasDeDesplazamiento = Number(partes[8]);
    const minutosDeDesplazamiento = Number(partes[9]);
    if (
      minutosDeDesplazamiento > 59 ||
      horasDeDesplazamiento > 14 ||
      (horasDeDesplazamiento === 14 && minutosDeDesplazamiento > 0)
    ) {
      return false;
    }
  }
  return Number.isFinite(instanteDe(fechaCanonica(valor)));
};

const identificador = z.string().regex(UUID_V4, { message: 'Debe ser un UUID v4 en minuscula.' });

const referencia = z
  .string()
  .regex(UUID_CUALQUIERA, { message: 'Debe ser un UUID en minuscula.' });

const fecha = z
  .string()
  .refine(fechaIsoValida, { message: 'Debe ser una fecha ISO 8601 con desplazamiento valida.' });

const fechaNacimiento = z
  .string()
  .refine(fechaNacimientoValida, { message: 'Debe ser una fecha YYYY-MM-DD valida.' });

const pesoKg = z.number().refine(pesoKgValido, {
  message: 'Debe ser mayor que cero, hasta 500,0 y con un decimal como maximo.',
});

const sinCaracteresNulos = (valor: string): boolean => !valor.includes('\u0000');

const texto = (maximo: number): z.ZodType<string> =>
  z
    .string()
    .min(1, { message: 'No puede estar vacio.' })
    .max(maximo, { message: `Supera los ${maximo.toString()} caracteres.` })
    .refine(sinCaracteresNulos, { message: 'Contiene caracteres no permitidos.' });

const estadoSchema = z.strictObject({
  id: identificador,
  orden: z.number().int().min(1).max(100_000),
  estado: z.enum(ESTADOS_VISITA),
  ocurridoEn: fecha,
  motivo: texto(350).nullable(),
  continuaAtencion: z.boolean().nullable(),
});

/** Un decimal como maximo: el valor por diez es un entero (con tolerancia de coma flotante). */
const conUnDecimal = (valor: number): boolean =>
  Number.isFinite(valor) && Math.abs(valor * 10 - Math.round(valor * 10)) < 1e-9;

const enteroEntre = (minimo: number, maximo: number): z.ZodType<number> =>
  z.number().int().min(minimo).max(maximo);

const decimalEntre = (minimo: number, maximo: number): z.ZodType<number> =>
  z
    .number()
    .min(minimo)
    .max(maximo)
    .refine(conUnDecimal, { message: 'Debe tener un decimal como maximo.' });

const medicionSchema = z
  .strictObject({
    sangradoMl: enteroEntre(0, TECHOS_MEDICION.sangradoMlMaximo),
    metodo: z.enum(METODOS_MEDICION).nullable(),
    tiempoSangrado: z.enum(TIEMPOS_SANGRADO),
    tonoAnormal: z.boolean().nullable(),
    tas: enteroEntre(1, TECHOS_MEDICION.presionMaxima),
    tad: enteroEntre(1, TECHOS_MEDICION.presionMaxima),
    fc: enteroEntre(1, TECHOS_MEDICION.frecuenciaCardiacaMaxima),
    temperaturaC: decimalEntre(
      TECHOS_MEDICION.temperaturaMinimaC,
      TECHOS_MEDICION.temperaturaMaximaC,
    ).nullable(),
    sensorio: z.enum(SENSORIOS).nullable(),
    perfusion: z.enum(PERFUSIONES).nullable(),
    llenadoCapilar: z.enum(LLENADOS_CAPILARES).nullable(),
    hemoglobinaEstado: z.enum(ESTADOS_HEMOGLOBINA).nullable(),
    hemoglobinaGdl: decimalEntre(
      TECHOS_MEDICION.hemoglobinaMinimaGdl,
      TECHOS_MEDICION.hemoglobinaMaximaGdl,
    ).nullable(),
    colapsoCoagulopatia: z.boolean().nullable(),
    versionReglas: texto(TECHOS_MEDICION.versionReglasMaximo),
  })
  // La base lo exige (CK_mat_hpp_medicion_13): la sistolica es mayor que la diastolica.
  .refine((m) => m.tas > m.tad, {
    path: ['tad'],
    message: 'La presion diastolica debe ser menor que la sistolica.',
  });

const lider = z.string().refine(liderValido, {
  message: `Debe ser una linea de 1 a ${MAXIMO_LIDER.toString()} caracteres con letras, digitos, espacios y . , ' ( ) / -.`,
});

/** Campos comunes de todo evento. */
const camposComunes = {
  id: identificador,
  sucedidoEn: fecha,
  parametroVersionId: referencia.nullable(),
  contenidoVersionId: referencia.nullable(),
  corrigeEventoId: identificador.nullable(),
  motivoCorreccion: texto(250).nullable(),
};

const eventoInicioSchema = z.strictObject({
  ...camposComunes,
  clase: z.literal('HPP_INICIO'),
  inicio: z.strictObject({
    complejidad: z.enum(COMPLEJIDADES),
    nacimientoFecha: fechaNacimiento.nullable(),
    pesoKg: pesoKg.nullable(),
  }),
});

const eventoMedicionSchema = z.strictObject({
  ...camposComunes,
  clase: z.literal('HPP_MEDICION'),
  medicion: medicionSchema,
});

const eventoActivacionSchema = z.strictObject({
  ...camposComunes,
  clase: z.literal('HPP_ACTIVACION'),
  activacion: z.strictObject({
    equipoDefinido: z.boolean(),
    lider: lider.nullable(),
  }),
});

const eventoContactoSchema = z.strictObject({
  ...camposComunes,
  clase: z.literal('CONTACTO'),
  contacto: z.strictObject({
    motivo: z.enum(MOTIVOS_CONTACTO),
  }),
});

const eventoActuacionSchema = z.strictObject({
  ...camposComunes,
  clase: z.literal('ACTUACION'),
  actuacion: z.strictObject({
    dominio: z.enum(DOMINIOS_ACTUACION),
    codigo: z.enum(CODIGOS_ACTUACION),
    realizada: z.boolean(),
    via: z.enum(VIAS_ACTUACION).nullable(),
    dosisOrdinal: z.number().int().min(1).max(MAXIMO_ACTUACIONES).nullable(),
    // Solo la seleccion de causas del diagnostico 4T (v7): sin repetir; vacia si no marco ninguna.
    causas: z.array(z.enum(CAUSAS_4T)).max(CAUSAS_4T.length).nullable(),
  }),
});

const eventoSchema = z
  .discriminatedUnion('clase', [
    eventoInicioSchema,
    eventoMedicionSchema,
    eventoActivacionSchema,
    eventoContactoSchema,
    eventoActuacionSchema,
  ])
  // La base lo exige: una correccion lleva motivo y apunta a otro evento; un original no lleva ni lo uno ni lo otro.
  .refine((e) => (e.corrigeEventoId === null) === (e.motivoCorreccion === null), {
    path: ['motivoCorreccion'],
    message: 'El motivo y el evento corregido van juntos.',
  })
  .refine((e) => e.corrigeEventoId !== e.id, {
    path: ['corrigeEventoId'],
    message: 'Un evento no puede corregirse a si mismo.',
  })
  // Una medicion es un hecho que no se corrige (D3-08).
  .refine((e) => e.clase !== 'HPP_MEDICION' || e.corrigeEventoId === null, {
    path: ['corrigeEventoId'],
    message: 'Una medicion no se corrige.',
  })
  // El catalogo de versiones aun no existe en la base: su clave foranea rechazaria cualquier valor.
  .refine(
    (e) =>
      e.clase !== 'HPP_MEDICION' ||
      (e.parametroVersionId === null && e.contenidoVersionId === null),
    {
      path: ['parametroVersionId'],
      message: 'Una medicion no lleva version de parametros ni de contenido.',
    },
  )
  // Igual para la activacion: la base no tiene aun el catalogo que respalde esa referencia.
  .refine(
    (e) =>
      e.clase !== 'HPP_ACTIVACION' ||
      (e.parametroVersionId === null && e.contenidoVersionId === null),
    {
      path: ['parametroVersionId'],
      message: 'Una activacion no lleva version de parametros ni de contenido.',
    },
  )
  // Un contacto es un hecho que no se corrige (cada «Hecho» es un contacto nuevo)...
  .refine((e) => e.clase !== 'CONTACTO' || e.corrigeEventoId === null, {
    path: ['corrigeEventoId'],
    message: 'Un contacto no se corrige.',
  })
  // ...y no lleva versiones: la base no tiene aun el catalogo que respalde esas referencias.
  .refine(
    (e) =>
      e.clase !== 'CONTACTO' || (e.parametroVersionId === null && e.contenidoVersionId === null),
    {
      path: ['parametroVersionId'],
      message: 'Un contacto no lleva version de parametros ni de contenido.',
    },
  )
  // Una actuacion tampoco lleva versiones (UoW-HU-14): la base no tiene aun el catalogo que las respalde.
  .refine(
    (e) =>
      e.clase !== 'ACTUACION' || (e.parametroVersionId === null && e.contenidoVersionId === null),
    {
      path: ['parametroVersionId'],
      message: 'Una actuacion no lleva version de parametros ni de contenido.',
    },
  )
  // Un registro (`realizada`) no corrige a otro; la anulacion de uno equivocado (`realizada: false`) lo senala.
  .refine((e) => e.clase !== 'ACTUACION' || e.actuacion.realizada === (e.corrigeEventoId === null), {
    path: ['actuacion', 'realizada'],
    message: 'Un registro es `realizada: true` y no corrige; una anulacion es `realizada: false` y senala el registro.',
  })
  // El unico motivo de una anulacion es el error de registro: sin texto libre.
  .refine(
    (e) =>
      e.clase !== 'ACTUACION' ||
      e.corrigeEventoId === null ||
      e.motivoCorreccion === MOTIVO_ANULACION_ACTUACION,
    {
      path: ['motivoCorreccion'],
      message: `El motivo de la anulacion de una actuacion es ${MOTIVO_ANULACION_ACTUACION}.`,
    },
  )
  // Un codigo solo vale en su dominio del catalogo (v7): el paso D y E y los A-C en `HPP_AB_CDE`, las medidas
  // de segunda linea en `HPP_SEGUNDA_LINEA`.
  .refine(
    (e) =>
      e.clase !== 'ACTUACION' || DOMINIO_DE_CODIGO_ACTUACION[e.actuacion.codigo] === e.actuacion.dominio,
    { path: ['actuacion', 'dominio'], message: 'El codigo no pertenece al dominio indicado.' },
  )
  // Las causas 4T (v7) son de una seleccion del diagnostico 4T: es un registro (nunca una anulacion), sin
  // repetidas. Un registro de otro codigo y la anulacion no las llevan.
  .refine(
    (e) =>
      e.clase !== 'ACTUACION' ||
      e.actuacion.causas === null ||
      (e.actuacion.codigo === 'DIAGNOSTICO_4T' &&
        e.actuacion.realizada &&
        new Set(e.actuacion.causas).size === e.actuacion.causas.length),
    {
      path: ['actuacion', 'causas'],
      message:
        'Solo la seleccion de causas del diagnostico 4T lleva causas, sin repetir, y no puede ser una anulacion.',
    },
  )
  // Solo el misoprostol lleva via (V-38)...
  .refine(
    (e) =>
      e.clase !== 'ACTUACION' || (e.actuacion.via !== null) === (e.actuacion.codigo === 'MISOPROSTOL'),
    { path: ['actuacion', 'via'], message: 'Solo el misoprostol lleva via, y la lleva siempre.' },
  )
  // ...y solo un medicamento lleva el numero de la administracion.
  .refine(
    (e) =>
      e.clase !== 'ACTUACION' ||
      (e.actuacion.dosisOrdinal !== null) === esMedicamento(e.actuacion.codigo),
    {
      path: ['actuacion', 'dosisOrdinal'],
      message: 'Solo un medicamento lleva el numero de la administracion, y lo lleva siempre.',
    },
  );

const valorAuditado = z
  .string()
  .min(1, { message: 'No puede estar vacio.' })
  .max(MAXIMO_VALOR_AUDITADO, { message: `Supera los ${MAXIMO_VALOR_AUDITADO.toString()} caracteres.` })
  .refine(sinCaracteresNulos, { message: 'Contiene caracteres no permitidos.' });

const auditoriaSchema = z
  .strictObject({
    id: identificador,
    eventoId: identificador,
    campo: z.enum(CAMPOS_AUDITORIA),
    valorAnterior: valorAuditado.nullable(),
    valorNuevo: valorAuditado.nullable(),
    ocurridoEn: fecha,
  })
  // La base lo exige: un cambio cambia algo (no puede ir de vacio a vacio ni de un valor a si mismo).
  .refine((a) => a.valorAnterior !== a.valorNuevo, {
    path: ['valorNuevo'],
    message: 'El valor nuevo debe ser distinto del anterior.',
  })
  // Los valores del lider cumplen la misma regla de texto que el campo (CA-11.6).
  .refine(
    (a) =>
      a.campo !== 'LIDER' ||
      [a.valorAnterior, a.valorNuevo].every((valor) => valor === null || liderValido(valor)),
    { path: ['valorNuevo'], message: 'El texto del lider no es valido.' },
  );

const sinRepetidos = (valores: readonly (string | number)[]): boolean =>
  new Set(valores).size === valores.length;

const atencionSchema = z
  .strictObject({
    episodioId: identificador,
    visitaId: identificador,
    abiertoEn: fecha,
    cerradoEn: fecha.nullable(),
    pasoActual: z
      .string()
      .regex(CODIGO_DE_PASO, { message: 'Codigo de paso invalido.' })
      .nullable(),
    estados: z.array(estadoSchema).max(MAXIMO_ESTADOS),
    eventos: z.array(eventoSchema).max(MAXIMO_EVENTOS),
    auditoria: z.array(auditoriaSchema).max(MAXIMO_AUDITORIAS),
  })
  .refine((a) => sinRepetidos(a.estados.map((e) => e.id)), {
    path: ['estados'],
    message: 'Hay estados con el mismo identificador.',
  })
  .refine((a) => sinRepetidos(a.estados.map((e) => e.orden)), {
    path: ['estados'],
    message: 'Hay estados con el mismo orden.',
  })
  .refine((a) => sinRepetidos(a.eventos.map((e) => e.id)), {
    path: ['eventos'],
    message: 'Hay eventos con el mismo identificador.',
  })
  .refine((a) => sinRepetidos(a.auditoria.map((r) => r.id)), {
    path: ['auditoria'],
    message: 'Hay registros de auditoria con el mismo identificador.',
  })
  // El nivel del hospital no cambia durante la atencion: todos los eventos de inicio lo comparten.
  .refine(
    (a) =>
      new Set(a.eventos.flatMap((e) => (e.clase === 'HPP_INICIO' ? [e.inicio.complejidad] : [])))
        .size <= 1,
    {
      path: ['eventos'],
      message: 'Los eventos de inicio deben tener el mismo nivel de complejidad.',
    },
  )
  // Tope de mediciones por atencion (D3-08).
  .refine((a) => a.eventos.filter((e) => e.clase === 'HPP_MEDICION').length <= MAXIMO_MEDICIONES, {
    path: ['eventos'],
    message: `Una atencion admite como maximo ${MAXIMO_MEDICIONES.toString()} mediciones.`,
  })
  // Tope de eventos de activacion por atencion.
  .refine(
    (a) => a.eventos.filter((e) => e.clase === 'HPP_ACTIVACION').length <= MAXIMO_ACTIVACIONES,
    {
      path: ['eventos'],
      message: `Una atencion admite como maximo ${MAXIMO_ACTIVACIONES.toString()} eventos de activacion.`,
    },
  )
  // Tope de eventos de contacto con el Hospital Padrino por atencion.
  .refine((a) => a.eventos.filter((e) => e.clase === 'CONTACTO').length <= MAXIMO_CONTACTOS, {
    path: ['eventos'],
    message: `Una atencion admite como maximo ${MAXIMO_CONTACTOS.toString()} contactos con el Hospital Padrino.`,
  })
  // Tope de eventos de actuacion (pasos A-B-C y medicamentos) por atencion.
  .refine((a) => a.eventos.filter((e) => e.clase === 'ACTUACION').length <= MAXIMO_ACTUACIONES, {
    path: ['eventos'],
    message: `Una atencion admite como maximo ${MAXIMO_ACTUACIONES.toString()} eventos de actuacion.`,
  })
  // Una anulacion senala un registro del mismo envio con el mismo codigo, via y numero, y nadie mas lo anula.
  .refine(
    (a) => {
      const registros = new Map(
        a.eventos.flatMap((e) =>
          e.clase === 'ACTUACION' && e.corrigeEventoId === null ? [[e.id, e.actuacion] as const] : [],
        ),
      );
      const anulados = new Set<string>();
      for (const e of a.eventos) {
        if (e.clase !== 'ACTUACION' || e.corrigeEventoId === null) {
          continue;
        }
        const objetivo = registros.get(e.corrigeEventoId);
        if (
          objetivo === undefined ||
          anulados.has(e.corrigeEventoId) ||
          objetivo.codigo !== e.actuacion.codigo ||
          // Una seleccion de causas no se anula (la ultima vale): solo se anula el «Hecho» de un paso.
          objetivo.causas !== null ||
          objetivo.via !== e.actuacion.via ||
          objetivo.dosisOrdinal !== e.actuacion.dosisOrdinal
        ) {
          return false;
        }
        anulados.add(e.corrigeEventoId);
      }
      return true;
    },
    {
      path: ['eventos'],
      message:
        'Una anulacion debe senalar un registro del envio con el mismo codigo, via y numero, que nadie mas anule.',
    },
  )
  // Cada registro de auditoria cuelga de un evento del mismo envio (el evento que lleva el cambio).
  .refine(
    (a) => {
      const ids = new Set(a.eventos.map((e) => e.id));
      return a.auditoria.every((r) => ids.has(r.eventoId));
    },
    { path: ['auditoria'], message: 'Cada registro de auditoria debe apuntar a un evento del envio.' },
  )
  .refine((a) => a.cerradoEn === null || instanteDe(a.cerradoEn) >= instanteDe(a.abiertoEn), {
    path: ['cerradoEn'],
    message: 'El cierre no puede ser anterior a la apertura.',
  });

/** Cuerpo completo del PUT: la version sobre la que se apoya el envio y la atencion. */
export const sincronizacionHppSchema = z.strictObject({
  versionBase: z
    .string()
    .regex(VERSION_BASE64, { message: 'Version invalida.' })
    .nullable(),
  atencion: atencionSchema,
});

/** Identificador de la atencion en la ruta: el del episodio. */
export const atencionIdSchema = identificador;

/** Cabecera `Idempotency-Key`: el identificador de la operacion de la app. */
export const claveDeIdempotenciaSchema = identificador;

const rutaYCabeceraSchema = z.object({
  'Idempotency-Key': claveDeIdempotenciaSchema,
  atencionId: atencionIdSchema,
});

/**
 * Valida la cabecera `Idempotency-Key` y el identificador de la ruta. Los errores nombran el campo
 * (`Idempotency-Key`, `atencionId`) para que el cliente sepa cual corregir.
 *
 * @throws ZodError
 */
export const validarRutaYCabecera = (
  claveDeIdempotencia: unknown,
  atencionId: unknown,
): { claveDeIdempotencia: string; atencionId: string } => {
  const valido = rutaYCabeceraSchema.parse({
    'Idempotency-Key': claveDeIdempotencia,
    atencionId,
  });
  return { claveDeIdempotencia: valido['Idempotency-Key'], atencionId: valido.atencionId };
};

/** Cuerpo ya validado. */
export interface SincronizacionHppEntrada {
  versionBase: string | null;
  atencion: AtencionDto;
}

/**
 * Valida el cuerpo del PUT.
 *
 * @throws ZodError con mensajes que no repiten valores recibidos.
 */
export const validarSincronizacionHpp = (cuerpo: unknown): SincronizacionHppEntrada =>
  sincronizacionHppSchema.parse(cuerpo);
