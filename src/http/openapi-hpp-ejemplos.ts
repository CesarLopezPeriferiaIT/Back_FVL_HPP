/**
 * Ejemplos del `PUT /hpp/atenciones/{atencionId}` para la documentacion OpenAPI.
 *
 * Son los mismos del contrato compartido con la app (`tests/fixtures/hpp-sync-contract.json`): una
 * prueba verifica que no se separen y que el cuerpo de ejemplo cumpla el validador real.
 *
 * @author Jorge Vidal Orozco
 * @version 1.1.0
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
