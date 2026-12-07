/**
 * Contexto de la peticion: identificador de correlacion que viaja en la cabecera `X-Request-Id`.
 *
 * Si el cliente envia uno con formato seguro se conserva; si no, el servidor genera un UUID. Se
 * devuelve siempre en la respuesta para que la app y el servidor hablen del mismo envio.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

export const CABECERA_ID_PETICION = 'X-Request-Id';

/** Solo caracteres seguros y largo acotado: el valor termina en los registros. */
const ID_SEGURO = /^[A-Za-z0-9._-]{8,64}$/;

/** Middleware que asigna `req.idPeticion` y lo devuelve en la respuesta. */
export const contextoDePeticion =
  (generar: () => string = randomUUID): RequestHandler =>
  (req, res, next) => {
    const recibido = req.get(CABECERA_ID_PETICION);
    const id = recibido !== undefined && ID_SEGURO.test(recibido) ? recibido : generar();
    req.idPeticion = id;
    res.setHeader(CABECERA_ID_PETICION, id);
    next();
  };
