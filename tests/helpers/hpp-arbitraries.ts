/**
 * Generadores de fast-check para el cuerpo de sincronizacion de la atencion HPP.
 *
 * @author Jorge Vidal Orozco
 * @version 1.3.0
 */
import fc, { type Arbitrary } from 'fast-check';
import type {
  AtencionDto,
  AuditoriaDto,
  CampoAuditoria,
  Complejidad,
  EstadoDto,
  EstadoVisita,
  EventoActivacionDto,
  EventoActuacionDto,
  EventoContactoDto,
  EventoInicioDto,
  EventoMedicionDto,
  MedicionDto,
} from '../../src/domain/hpp/types.js';
import {
  CAUSAS_4T,
  CODIGOS_ACTUACION,
  CODIGOS_ACTUACION_MEDICAMENTO,
  DOMINIO_DE_CODIGO_ACTUACION,
  ESTADOS_HEMOGLOBINA,
  LLENADOS_CAPILARES,
  METODOS_MEDICION,
  MOTIVOS_CONTACTO,
  PERFUSIONES,
  SENSORIOS,
  TIEMPOS_SANGRADO,
  VIAS_ACTUACION,
} from '../../src/domain/hpp/types.js';

const dos = (n: number): string => n.toString().padStart(2, '0');

/** UUID v4 en minuscula. */
export const uuidV4 = (): Arbitrary<string> => fc.uuid({ version: 4 });

/** Desplazamientos horarios que la app puede enviar (incluida la `Z`). */
const zonas = ['Z', '+00:00', '-05:00', '+02:00', '+05:30'] as const;

/**
 * Fecha ISO 8601 con desplazamiento y entre 0 y 3 decimales: distintas escrituras de un mismo
 * instante son validas y deben dar la misma huella.
 */
export const fechaIso = (): Arbitrary<string> =>
  fc
    .tuple(
      fc.integer({ min: 1, max: 12 }),
      fc.integer({ min: 1, max: 28 }),
      fc.integer({ min: 0, max: 23 }),
      fc.integer({ min: 0, max: 59 }),
      fc.integer({ min: 0, max: 59 }),
      fc.integer({ min: 0, max: 999 }),
      fc.integer({ min: 0, max: 3 }),
      fc.constantFrom(...zonas),
    )
    .map(([mes, dia, hora, minuto, segundo, milis, cifras, zona]) => {
      const fraccion = cifras === 0 ? '' : `.${milis.toString().padStart(3, '0').slice(0, cifras)}`;
      return `2026-${dos(mes)}-${dos(dia)}T${dos(hora)}:${dos(minuto)}:${dos(segundo)}${fraccion}${zona}`;
    });

const textoCorto = (): Arbitrary<string> => fc.string({ minLength: 1, maxLength: 40 });

const estadoVisita = (): Arbitrary<EstadoVisita> =>
  fc.constantFrom<EstadoVisita>('ABIERTA', 'PAUSADA', 'REANUDADA', 'CERRADA');

const complejidad = (): Arbitrary<Complejidad> =>
  fc.constantFrom<Complejidad>('BAJA', 'MEDIANA_ALTA');

/** Fecha de nacimiento valida para el servidor (`YYYY-MM-DD`, entre 1900 y 2100, dia existente). */
export const fechaNacimiento = (): Arbitrary<string> =>
  fc
    .tuple(
      fc.integer({ min: 1900, max: 2100 }),
      fc.integer({ min: 1, max: 12 }),
      fc.integer({ min: 1, max: 28 }),
    )
    .map(([anio, mes, dia]) => `${anio.toString()}-${dos(mes)}-${dos(dia)}`);

/** Peso en kg valido para el servidor: de 0,1 a 500,0 con un decimal. */
export const pesoKg = (): Arbitrary<number> =>
  fc.integer({ min: 1, max: 5000 }).map((decimas) => decimas / 10);

/** Evento HPP_INICIO; las correcciones se generan aparte porque dependen de otro evento. */
export const evento = (): Arbitrary<EventoInicioDto> =>
  fc
    .record({
      id: uuidV4(),
      sucedidoEn: fechaIso(),
      parametroVersionId: fc.option(uuidV4(), { nil: null }),
      contenidoVersionId: fc.option(uuidV4(), { nil: null }),
      complejidad: complejidad(),
      nacimientoFecha: fc.option(fechaNacimiento(), { nil: null }),
      pesoKg: fc.option(pesoKg(), { nil: null }),
    })
    .map(
      (e): EventoInicioDto => ({
        id: e.id,
        clase: 'HPP_INICIO',
        sucedidoEn: e.sucedidoEn,
        parametroVersionId: e.parametroVersionId,
        contenidoVersionId: e.contenidoVersionId,
        corrigeEventoId: null,
        motivoCorreccion: null,
        inicio: {
          complejidad: e.complejidad,
          nacimientoFecha: e.nacimientoFecha,
          pesoKg: e.pesoKg,
        },
      }),
    );

/** Valor con un decimal entre `minimo` y `maximo` (ambos inclusive), como lo envia la app. */
const conUnDecimal = (minimo: number, maximo: number): Arbitrary<number> =>
  fc.integer({ min: Math.round(minimo * 10), max: Math.round(maximo * 10) }).map((d) => d / 10);

/**
 * Medicion valida para el servidor: enumeraciones cerradas, enteros dentro de los techos, un
 * decimal en temperatura y hemoglobina y TAS mayor que TAD.
 */
export const medicion = (): Arbitrary<MedicionDto> =>
  fc
    .record({
      sangradoMl: fc.integer({ min: 0, max: 10_000 }),
      metodo: fc.option(fc.constantFrom(...METODOS_MEDICION), { nil: null }),
      tiempoSangrado: fc.constantFrom(...TIEMPOS_SANGRADO),
      tonoAnormal: fc.option(fc.boolean(), { nil: null }),
      tas: fc.integer({ min: 2, max: 300 }),
      tad: fc.integer({ min: 1, max: 299 }),
      fc: fc.integer({ min: 1, max: 300 }),
      temperaturaC: fc.option(conUnDecimal(25, 45), { nil: null }),
      sensorio: fc.option(fc.constantFrom(...SENSORIOS), { nil: null }),
      perfusion: fc.option(fc.constantFrom(...PERFUSIONES), { nil: null }),
      llenadoCapilar: fc.option(fc.constantFrom(...LLENADOS_CAPILARES), { nil: null }),
      hemoglobinaEstado: fc.option(fc.constantFrom(...ESTADOS_HEMOGLOBINA), { nil: null }),
      hemoglobinaGdl: fc.option(conUnDecimal(1, 30), { nil: null }),
      colapsoCoagulopatia: fc.option(fc.boolean(), { nil: null }),
      versionReglas: fc.constantFrom('HPP-PARAM-2026-12-03-borrador', 'HPP-PARAM-2027-01-01'),
    })
    .map((m): MedicionDto => (m.tad >= m.tas ? { ...m, tad: m.tas - 1 } : m));

/** Evento HPP_MEDICION: nunca se corrige y no lleva version de parametros ni de contenido. */
export const eventoMedicion = (): Arbitrary<EventoMedicionDto> =>
  fc.record({ id: uuidV4(), sucedidoEn: fechaIso(), medicion: medicion() }).map(
    (e): EventoMedicionDto => ({
      id: e.id,
      clase: 'HPP_MEDICION',
      sucedidoEn: e.sucedidoEn,
      parametroVersionId: null,
      contenidoVersionId: null,
      corrigeEventoId: null,
      motivoCorreccion: null,
      medicion: e.medicion,
    }),
  );

/** Texto del lider que cumple la regla del contrato v4: una linea de 1 a 40 caracteres, sin espacios de mas. */
export const liderTexto = (): Arbitrary<string> =>
  fc
    .array(
      fc.constantFrom('Dra.', 'Perez', 'Jefe', 'ginecologia', 'Marta', 'Gómez', 'Ñandú', 'turno 2', 'Dr', 'López'),
      { minLength: 1, maxLength: 4 },
    )
    .map((palabras) => palabras.join(' '))
    .filter((texto) => texto.length <= 40);

/** Evento HPP_ACTIVACION original: no corrige a otro y no lleva version de parametros ni de contenido. */
export const eventoActivacion = (): Arbitrary<EventoActivacionDto> =>
  fc
    .record({
      id: uuidV4(),
      sucedidoEn: fechaIso(),
      equipoDefinido: fc.boolean(),
      lider: fc.option(liderTexto(), { nil: null }),
    })
    .map(
      (e): EventoActivacionDto => ({
        id: e.id,
        clase: 'HPP_ACTIVACION',
        sucedidoEn: e.sucedidoEn,
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        activacion: { equipoDefinido: e.equipoDefinido, lider: e.lider },
      }),
    );

/** Evento CONTACTO con el Hospital Padrino: nunca corrige a otro y no lleva version de parametros ni de contenido. */
export const eventoContacto = (): Arbitrary<EventoContactoDto> =>
  fc
    .record({
      id: uuidV4(),
      sucedidoEn: fechaIso(),
      motivo: fc.constantFrom(...MOTIVOS_CONTACTO),
    })
    .map(
      (e): EventoContactoDto => ({
        id: e.id,
        clase: 'CONTACTO',
        sucedidoEn: e.sucedidoEn,
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        contacto: { motivo: e.motivo },
      }),
    );

/**
 * Evento ACTUACION (un registro): el codigo del catalogo, la via solo para el misoprostol y el numero de
 * la administracion solo para los medicamentos; no corrige a otro ni lleva versiones.
 */
export const eventoActuacion = (): Arbitrary<EventoActuacionDto> =>
  fc
    .record({
      id: uuidV4(),
      sucedidoEn: fechaIso(),
      codigo: fc.constantFrom(...CODIGOS_ACTUACION),
      via: fc.constantFrom(...VIAS_ACTUACION),
      dosisOrdinal: fc.integer({ min: 1, max: 200 }),
      // Las causas 4T, en cualquier orden: la huella canonica las ordena (v7).
      causas: fc.shuffledSubarray([...CAUSAS_4T]),
    })
    .map((e): EventoActuacionDto => {
      const medicamento = (CODIGOS_ACTUACION_MEDICAMENTO as readonly string[]).includes(e.codigo);
      return {
        id: e.id,
        clase: 'ACTUACION',
        sucedidoEn: e.sucedidoEn,
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        actuacion: {
          dominio: DOMINIO_DE_CODIGO_ACTUACION[e.codigo],
          codigo: e.codigo,
          realizada: true,
          via: e.codigo === 'MISOPROSTOL' ? e.via : null,
          dosisOrdinal: medicamento ? e.dosisOrdinal : null,
          causas: e.codigo === 'DIAGNOSTICO_4T' ? e.causas : null,
        },
      };
    });

/** Lista de estados con `orden` 1..n y sin identificadores repetidos. */
const estados = (): Arbitrary<EstadoDto[]> =>
  fc
    .array(
      fc.record({
        id: uuidV4(),
        estado: estadoVisita(),
        ocurridoEn: fechaIso(),
        motivo: fc.option(textoCorto(), { nil: null }),
        continuaAtencion: fc.option(fc.boolean(), { nil: null }),
      }),
      { minLength: 1, maxLength: 6 },
    )
    .map((lista) =>
      lista.map((e, indice): EstadoDto => ({ ...e, orden: indice + 1 })),
    )
    .filter((lista) => new Set(lista.map((e) => e.id)).size === lista.length);

const campoAuditoria = (): Arbitrary<CampoAuditoria> =>
  fc.constantFrom<CampoAuditoria>('NACIMIENTO_FECHA', 'PESO_KG');

/** Valor auditado: un texto corto o nulo; el par anterior/nuevo se filtra para que sean distintos. */
const valorAuditado = (): Arbitrary<string | null> =>
  fc.option(fc.string({ minLength: 1, maxLength: 12 }), { nil: null });

/** Registros de auditoria que cuelgan de los eventos dados (los identificadores son unicos). */
export const auditoriaDe = (eventos: readonly { id: string }[]): Arbitrary<AuditoriaDto[]> =>
  fc
    .array(
      fc.record({
        id: uuidV4(),
        indiceEvento: fc.nat({ max: 1000 }),
        campo: campoAuditoria(),
        valorAnterior: valorAuditado(),
        valorNuevo: valorAuditado(),
        ocurridoEn: fechaIso(),
      }),
      { maxLength: 5 },
    )
    .map((lista) =>
      lista
        .filter((r) => r.valorAnterior !== r.valorNuevo)
        .map(
          (r): AuditoriaDto => ({
            id: r.id,
            eventoId: (eventos[r.indiceEvento % eventos.length] as { id: string }).id,
            campo: r.campo,
            valorAnterior: r.valorAnterior,
            valorNuevo: r.valorNuevo,
            ocurridoEn: r.ocurridoEn,
          }),
        ),
    )
    .filter((lista) => new Set(lista.map((r) => r.id)).size === lista.length);

/**
 * Atencion valida: identificadores unicos, estados ordenados, entre 1 y 6 eventos de inicio con su
 * auditoria, de 0 a 4 mediciones, de 0 a 3 eventos de activacion y de 0 a 3 contactos con el Hospital Padrino
 * y de 0 a 4 actuaciones (pasos A-B-C y dosis).
 */
export const atencion = (): Arbitrary<AtencionDto> =>
  fc
    .record({
      episodioId: uuidV4(),
      visitaId: uuidV4(),
      abiertoEn: fechaIso(),
      // El cierre siempre es posterior a cualquier apertura generada (todas caen en 2026).
      cerradoEn: fc.constantFrom<string | null>(null, '2027-01-01T00:00:00Z', '2027-03-01T10:00:00.5+02:00'),
      pasoActual: fc.constantFrom<string | null>(null, 'P01', 'P02', 'P05', 'P10.a'),
      estados: estados(),
      eventos: fc.array(evento(), { minLength: 1, maxLength: 6 }),
    })
    .filter((a) => new Set(a.eventos.map((e) => e.id)).size === a.eventos.length)
    // Todos los eventos de inicio comparten el nivel del hospital (regla del validador).
    .map((a): typeof a => ({
      ...a,
      eventos: a.eventos.map((e) => ({
        ...e,
        inicio: { ...e.inicio, complejidad: a.eventos[0]?.inicio.complejidad ?? e.inicio.complejidad },
      })),
    }))
    .chain((a) => auditoriaDe(a.eventos).map((auditoria): AtencionDto => ({ ...a, auditoria })))
    .chain((a) =>
      fc
        .array(eventoMedicion(), { maxLength: 4 })
        .map((mediciones): AtencionDto => ({ ...a, eventos: [...a.eventos, ...mediciones] }))
        .filter((c) => new Set(c.eventos.map((e) => e.id)).size === c.eventos.length),
    )
    .chain((a) =>
      fc
        .array(eventoActivacion(), { maxLength: 3 })
        .map((activaciones): AtencionDto => ({ ...a, eventos: [...a.eventos, ...activaciones] }))
        .filter((c) => new Set(c.eventos.map((e) => e.id)).size === c.eventos.length),
    )
    .chain((a) =>
      fc
        .array(eventoContacto(), { maxLength: 3 })
        .map((contactos): AtencionDto => ({ ...a, eventos: [...a.eventos, ...contactos] }))
        .filter((c) => new Set(c.eventos.map((e) => e.id)).size === c.eventos.length),
    )
    .chain((a) =>
      fc
        .array(eventoActuacion(), { maxLength: 4 })
        .map((actuaciones): AtencionDto => ({ ...a, eventos: [...a.eventos, ...actuaciones] }))
        .filter((c) => new Set(c.eventos.map((e) => e.id)).size === c.eventos.length),
    );

/** Generador congruente (mulberry32) para barajar de forma reproducible a partir de una semilla. */
const aleatorioDe = (semilla: number): (() => number) => {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Baraja una lista sin modificarla. */
export const barajar = <T>(lista: readonly T[], semilla: number): T[] => {
  const copia = [...lista];
  const azar = aleatorioDe(semilla);
  for (let i = copia.length - 1; i > 0; i -= 1) {
    const j = Math.floor(azar() * (i + 1));
    const a = copia[i] as T;
    copia[i] = copia[j] as T;
    copia[j] = a;
  }
  return copia;
};

/** Copia profunda con las claves de cada objeto en un orden distinto (segun la semilla). */
export const conClavesBarajadas = (valor: unknown, semilla: number): unknown => {
  if (Array.isArray(valor)) {
    return valor.map((elemento, indice) => conClavesBarajadas(elemento, semilla + indice + 1));
  }
  if (typeof valor === 'object' && valor !== null) {
    const entradas = barajar(Object.entries(valor), semilla);
    return Object.fromEntries(
      entradas.map(([clave, contenido], indice) => [
        clave,
        conClavesBarajadas(contenido, semilla + indice + 7),
      ]),
    );
  }
  return valor;
};
