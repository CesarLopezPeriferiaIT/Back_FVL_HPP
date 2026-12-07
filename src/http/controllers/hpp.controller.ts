/**
 * Controlador del PUT de sincronizacion de la atencion HPP.
 *
 * Valida la cabecera `Idempotency-Key`, el identificador de la ruta y el cuerpo, entrega el envio
 * al servicio y traduce su resultado al sobre de respuesta: 201 creada, 200 aplicada o repetida y
 * 409 con la version y el resumen del servidor cuando hubo conflicto de version. Los errores de
 * negocio los lanza el servicio como `AppError` y los traduce el manejador de errores.
 *
 * No escribe registros propios: deja el codigo de evento del catalogo en `res.locals.evento` y el
 * registro por peticion lo incluye en su unica linea.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import type { RequestHandler } from 'express';
import { errorIdentificadorDeRuta } from '../../domain/hpp/errors.js';
import type { HppSyncService } from '../../domain/hpp/sync-service.js';
import { AppError } from '../../shared/errors.js';
import { responderErrorConDatos, responderOk } from '../http-response.js';
import { validarRutaYCabecera, validarSincronizacionHpp } from '../validators/hpp.validators.js';

export interface HppControllerDeps {
  servicio: HppSyncService;
}

/** Crea el controlador. */
export const crearHppController = ({
  servicio,
}: HppControllerDeps): { sincronizar: RequestHandler } => ({
  sincronizar: async (req, res) => {
    const { claveDeIdempotencia, atencionId } = validarRutaYCabecera(
      req.get('Idempotency-Key'),
      req.params['atencionId'],
    );
    const entrada = validarSincronizacionHpp(req.body);
    if (entrada.atencion.episodioId !== atencionId) {
      throw errorIdentificadorDeRuta();
    }
    // Las dos credenciales las deja la cadena de autenticacion; si faltaran, la cadena esta mal armada.
    if (!req.sesion || !req.apiKey) {
      throw new AppError('NO_AUTENTICADO', 'La peticion no esta autenticada.', 401);
    }

    const resultado = await servicio.sincronizar({
      idempotencyKey: claveDeIdempotencia,
      usuarioId: req.sesion.uuidUsuario,
      instalacionId: req.apiKey.uuid,
      versionBase: entrada.versionBase,
      atencion: entrada.atencion,
    });

    switch (resultado.tipo) {
      case 'creada':
        res.locals['evento'] = 'SYNC_PUT_APPLIED';
        responderOk(res, 'Atencion creada.', { version: resultado.version, estado: 'APLICADA' }, 201);
        return;
      case 'aplicada':
        res.locals['evento'] = 'SYNC_PUT_APPLIED';
        responderOk(res, 'Atencion sincronizada.', { version: resultado.version, estado: 'APLICADA' });
        return;
      case 'repetida':
        res.locals['evento'] = 'SYNC_PUT_REPLAY';
        responderOk(res, 'Atencion sincronizada.', { version: resultado.version, estado: 'APLICADA' });
        return;
      case 'conflicto':
        res.locals['evento'] = 'SYNC_PUT_CONFLICT';
        responderErrorConDatos(
          res,
          409,
          'HPP_VERSION_CONFLICTO',
          'La atencion cambio en el servidor. Sincronice de nuevo.',
          { versionServidor: resultado.versionServidor, resumen: resultado.resumen },
        );
    }
  },
});
