/**
 * Ejemplos del `PUT /hpp/atenciones/{atencionId}` para la documentacion OpenAPI.
 *
 * Son los mismos del contrato compartido con la app (`tests/fixtures/hpp-sync-contract.json`): una
 * prueba verifica que no se separen y que el cuerpo de ejemplo cumpla el validador real.
 *
 * @author Jorge Vidal Orozco
 * @version 1.3.0
 */

/** Cuerpo de un primer envio (crea la atencion). */
export const EJEMPLO_CUERPO_SINCRONIZACION = {
  versionBase: null,
  atencion: {
    episodioId: 'a0000001-0000-4000-8000-000000000001',
    visitaId: 'b0000001-0000-4000-8000-000000000001',
    abiertoEn: '2026-12-03T15:42:10.123-05:00',
    cerradoEn: null,
    pasoActual: 'P01',
    estados: [
      {
        id: 'c0000001-0000-4000-8000-000000000001',
        orden: 1,
        estado: 'ABIERTA',
        ocurridoEn: '2026-12-03T15:42:10.123-05:00',
        motivo: null,
        continuaAtencion: null,
      },
    ],
    eventos: [
      {
        id: 'd0000001-0000-4000-8000-000000000001',
        clase: 'HPP_INICIO',
        sucedidoEn: '2026-12-03T15:42:10.123-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        inicio: {
          complejidad: 'BAJA',
          nacimientoFecha: null,
          pesoKg: null,
        },
      },
    ],
    auditoria: [],
  },
};

/**
 * Cuerpo de un envio que agrega una medicion confirmada (UoW-HU-03): un evento `HPP_MEDICION` con el
 * detalle `medicion` y la atencion en el paso P05. Parte de la version `AAAAAAAAAAE=` de la creacion.
 */
export const EJEMPLO_CUERPO_CON_MEDICION = {
  versionBase: 'AAAAAAAAAAE=',
  atencion: {
    episodioId: 'a0000001-0000-4000-8000-000000000001',
    visitaId: 'b0000001-0000-4000-8000-000000000001',
    abiertoEn: '2026-12-03T15:42:10.123-05:00',
    cerradoEn: '2026-12-03T16:10:00.000-05:00',
    pasoActual: 'P05',
    estados: [
      {
        id: 'c0000001-0000-4000-8000-000000000001',
        orden: 1,
        estado: 'ABIERTA',
        ocurridoEn: '2026-12-03T15:42:10.123-05:00',
        motivo: null,
        continuaAtencion: null,
      },
      {
        id: 'e0000001-0000-4000-8000-000000000001',
        orden: 2,
        estado: 'CERRADA',
        ocurridoEn: '2026-12-03T16:10:00.000-05:00',
        motivo: null,
        continuaAtencion: null,
      },
    ],
    eventos: [
      {
        id: 'd0000001-0000-4000-8000-000000000001',
        clase: 'HPP_INICIO',
        sucedidoEn: '2026-12-03T15:42:10.123-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        inicio: {
          complejidad: 'BAJA',
          nacimientoFecha: null,
          pesoKg: null,
        },
      },
      {
        id: 'd0000003-0000-4000-8000-000000000003',
        clase: 'HPP_MEDICION',
        sucedidoEn: '2026-12-03T15:50:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        medicion: {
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
        },
      },
    ],
    auditoria: [],
  },
};

/**
 * Cuerpo de un envio que agrega la activacion del equipo (UoW-HU-11, contrato v4): dos eventos
 * `HPP_ACTIVACION` con el detalle `activacion` (el primero escribe al lider; el segundo corrige al
 * primero y marca «Hecho») y el registro de auditoria del lider. Parte de la version `AAAAAAAAAAI=`.
 */
export const EJEMPLO_CUERPO_CON_ACTIVACION = {
  versionBase: 'AAAAAAAAAAI=',
  atencion: {
    ...EJEMPLO_CUERPO_CON_MEDICION.atencion,
    cerradoEn: null,
    estados: EJEMPLO_CUERPO_CON_MEDICION.atencion.estados.slice(0, 1),
    pasoActual: 'P07',
    eventos: [
      ...EJEMPLO_CUERPO_CON_MEDICION.atencion.eventos,
      {
        id: 'd0000004-0000-4000-8000-000000000004',
        clase: 'HPP_ACTIVACION',
        sucedidoEn: '2026-12-03T15:55:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        activacion: { equipoDefinido: false, lider: 'Dra. Perez (ginecologia)' },
      },
      {
        id: 'd0000005-0000-4000-8000-000000000005',
        clase: 'HPP_ACTIVACION',
        sucedidoEn: '2026-12-03T15:56:30.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: 'd0000004-0000-4000-8000-000000000004',
        motivoCorreccion: 'EQUIPO_DEFINIDO',
        activacion: { equipoDefinido: true, lider: 'Dra. Perez (ginecologia)' },
      },
    ],
    auditoria: [
      {
        id: 'f0000001-0000-4000-8000-000000000001',
        eventoId: 'd0000004-0000-4000-8000-000000000004',
        campo: 'LIDER',
        valorAnterior: null,
        valorNuevo: 'Dra. Perez (ginecologia)',
        ocurridoEn: '2026-12-03T15:55:00.000-05:00',
      },
    ],
  },
};

/**
 * Cuerpo de un envio que agrega dos contactos con el Hospital Padrino (UoW-HU-13, contrato v5): dos
 * eventos `CONTACTO` con el detalle `contacto` (el aviso de la confirmacion en P-05 y el del estadio
 * en P-07). No llevan version ni correccion y no viaja ningun dato de la paciente. Parte de la version
 * `AAAAAAAAAAI=`.
 */
export const EJEMPLO_CUERPO_CON_CONTACTO = {
  versionBase: 'AAAAAAAAAAI=',
  atencion: {
    ...EJEMPLO_CUERPO_CON_MEDICION.atencion,
    cerradoEn: null,
    estados: EJEMPLO_CUERPO_CON_MEDICION.atencion.estados.slice(0, 1),
    pasoActual: 'P07',
    eventos: [
      ...EJEMPLO_CUERPO_CON_MEDICION.atencion.eventos,
      {
        id: '80000001-0000-4000-8000-000000000001',
        clase: 'CONTACTO',
        sucedidoEn: '2026-12-03T15:50:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        contacto: { motivo: 'CONFIRMACION_HPP' },
      },
      {
        id: '80000002-0000-4000-8000-000000000002',
        clase: 'CONTACTO',
        sucedidoEn: '2026-12-03T15:58:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        contacto: { motivo: 'ESTADIO' },
      },
    ],
  },
};

/**
 * Cuerpo de un envio con los pasos A-B-C de P-08 (UoW-HU-14, contrato v6): la via aerea, una dosis de
 * misoprostol sublingual registrada por error y anulada por un evento nuevo (`realizada: false`, con
 * `corrigeEventoId` y el motivo `ERROR_DE_REGISTRO`), la dosis intrarrectal siguiente (numero 2) y la
 * primera de oxitocina. Ningun evento lleva dosis, version ni dato de la paciente. Parte de la version
 * `AAAAAAAAAAE=`.
 */
export const EJEMPLO_CUERPO_CON_ACTUACION = {
  versionBase: 'AAAAAAAAAAE=',
  atencion: {
    ...EJEMPLO_CUERPO_SINCRONIZACION.atencion,
    pasoActual: 'P08',
    eventos: [
      ...EJEMPLO_CUERPO_SINCRONIZACION.atencion.eventos,
      {
        id: '50000001-0000-4000-8000-000000000001',
        clase: 'ACTUACION',
        sucedidoEn: '2026-12-03T15:52:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        actuacion: {
          dominio: 'HPP_AB_CDE',
          codigo: 'VIA_AEREA_PERMEABLE',
          realizada: true,
          via: null,
          dosisOrdinal: null,
          causas: null,
        },
      },
      {
        id: '50000002-0000-4000-8000-000000000002',
        clase: 'ACTUACION',
        sucedidoEn: '2026-12-03T15:53:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        actuacion: {
          dominio: 'HPP_AB_CDE',
          codigo: 'MISOPROSTOL',
          realizada: true,
          via: 'SUBLINGUAL',
          dosisOrdinal: 1,
          causas: null,
        },
      },
      {
        id: '50000003-0000-4000-8000-000000000003',
        clase: 'ACTUACION',
        sucedidoEn: '2026-12-03T15:54:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: '50000002-0000-4000-8000-000000000002',
        motivoCorreccion: 'ERROR_DE_REGISTRO',
        actuacion: {
          dominio: 'HPP_AB_CDE',
          codigo: 'MISOPROSTOL',
          realizada: false,
          via: 'SUBLINGUAL',
          dosisOrdinal: 1,
          causas: null,
        },
      },
      {
        id: '50000004-0000-4000-8000-000000000004',
        clase: 'ACTUACION',
        sucedidoEn: '2026-12-03T15:55:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        actuacion: {
          dominio: 'HPP_AB_CDE',
          codigo: 'MISOPROSTOL',
          realizada: true,
          via: 'INTRARRECTAL',
          dosisOrdinal: 2,
          causas: null,
        },
      },
      {
        id: '50000005-0000-4000-8000-000000000005',
        clase: 'ACTUACION',
        sucedidoEn: '2026-12-03T15:56:00.000-05:00',
        parametroVersionId: null,
        contenidoVersionId: null,
        corrigeEventoId: null,
        motivoCorreccion: null,
        actuacion: {
          dominio: 'HPP_AB_CDE',
          codigo: 'OXITOCINA',
          realizada: true,
          via: null,
          dosisOrdinal: 1,
          causas: null,
        },
      },
    ],
  },
};

/** Respuesta 201: la atencion se creo. */
export const EJEMPLO_RESPUESTA_CREADA = {
  message: 'Atencion creada.',
  error: null,
  code: 0,
  data: {
    version: 'AAAAAAAAAAE=',
    estado: 'APLICADA',
  },
};

/** Respuesta 200: la atencion se actualizo (o se repitio un envio ya aplicado). */
export const EJEMPLO_RESPUESTA_APLICADA = {
  message: 'Atencion sincronizada.',
  error: null,
  code: 0,
  data: {
    version: 'AAAAAAAAAAI=',
    estado: 'APLICADA',
  },
};

/** Respuesta 409: la atencion cambio en el servidor desde la version que la app conocia. */
export const EJEMPLO_RESPUESTA_CONFLICTO = {
  message: 'La atencion cambio en el servidor. Sincronice de nuevo.',
  error: {
    codigo: 'HPP_VERSION_CONFLICTO',
    detalles: [],
  },
  code: 409,
  data: {
    versionServidor: 'AAAAAAAAAAI=',
    resumen: {
      eventos: 1,
      estados: 2,
      cerrada: true,
    },
  },
};

/** Respuesta 422: un evento ya registrado llego con otro contenido. */
export const EJEMPLO_RESPUESTA_EVENTO_MODIFICADO = {
  message: 'Un evento ya registrado no puede cambiar su contenido.',
  error: {
    codigo: 'HPP_EVENTO_MODIFICADO',
    detalles: [],
  },
  code: 422,
  data: null,
};

/** Respuesta 503: la base de datos no responde (acompanada de `Retry-After`). */
export const EJEMPLO_RESPUESTA_NO_DISPONIBLE = {
  message: 'El servicio no puede atender la solicitud en este momento.',
  error: {
    codigo: 'BASE_NO_DISPONIBLE',
    detalles: [],
  },
  code: 503,
  data: null,
};

/**
 * Cuerpo de un envio con los pasos D y E y las medidas de segunda linea (UoW-HU-15 y UoW-HU-16,
 * contrato v7): una seleccion de causas 4T enviada en otro orden (Trombina, Tono; el servidor las ordena
 * como el catalogo), un cambio de la seleccion (solo Tono), el «Hecho» del paso D (sin causas), evitar la
 * hipotermia y, con el dominio `HPP_SEGUNDA_LINEA`, el TANN, la compresion externa de la aorta y el balon
 * hemostatico. Ningun evento lleva dosis, version ni dato de la paciente. Parte de la version
 * `AAAAAAAAAAE=`.
 */
const eventoDeSegundaFase = (
  n: number,
  minuto: number,
  dominio: 'HPP_AB_CDE' | 'HPP_SEGUNDA_LINEA',
  codigo: string,
  causas: string[] | null,
) => ({
  id: `5000001${n.toString()}-0000-4000-8000-00000000001${n.toString()}`,
  clase: 'ACTUACION',
  sucedidoEn: `2026-12-03T15:${minuto.toString()}:00.000-05:00`,
  parametroVersionId: null,
  contenidoVersionId: null,
  corrigeEventoId: null,
  motivoCorreccion: null,
  actuacion: { dominio, codigo, realizada: true, via: null, dosisOrdinal: null, causas },
});

export const EJEMPLO_CUERPO_CON_CAUSAS_Y_SEGUNDA_LINEA = {
  versionBase: 'AAAAAAAAAAE=',
  atencion: {
    ...EJEMPLO_CUERPO_SINCRONIZACION.atencion,
    pasoActual: 'P09',
    eventos: [
      ...EJEMPLO_CUERPO_SINCRONIZACION.atencion.eventos,
      eventoDeSegundaFase(1, 52, 'HPP_AB_CDE', 'DIAGNOSTICO_4T', ['TROMBINA', 'TONO']),
      eventoDeSegundaFase(2, 53, 'HPP_AB_CDE', 'DIAGNOSTICO_4T', ['TONO']),
      eventoDeSegundaFase(3, 54, 'HPP_AB_CDE', 'DIAGNOSTICO_4T', null),
      eventoDeSegundaFase(4, 55, 'HPP_AB_CDE', 'EVITAR_HIPOTERMIA', null),
      eventoDeSegundaFase(5, 56, 'HPP_SEGUNDA_LINEA', 'TANN', null),
      eventoDeSegundaFase(6, 57, 'HPP_SEGUNDA_LINEA', 'COMPRESION_EXTERNA_DE_LA_AORTA', null),
      eventoDeSegundaFase(7, 58, 'HPP_SEGUNDA_LINEA', 'BALON_HEMOSTATICO', null),
    ],
  },
};
