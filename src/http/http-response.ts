/**
 * Present consistent JSON responses to API clients.
 *
 * @author Andrés Mora <nelsonmora@periferia-it.com>
 * @version 1.2.0
 */
import type { Response } from 'express';

export const responderOk = (res: Response, message: string, data: unknown, status = 200): void => {
  res.status(status).json({ message, error: null, code: 0, data });
};

export const responderError = (
  res: Response,
  status: number,
  codigo: string,
  message: string,
  detalles: string[] = [],
): void => {
  // El registro por peticion lee el codigo de aqui para clasificar el evento sin tocar el cuerpo.
  res.locals['codigoError'] = codigo;
  res.status(status).json({ message, error: { codigo, detalles }, code: status, data: null });
};

/**
 * Error que acompana datos utiles para el cliente en `data` (por ejemplo, la version del servidor
 * en un conflicto de sincronizacion).
 */
export const responderErrorConDatos = (
  res: Response,
  status: number,
  codigo: string,
  message: string,
  data: unknown,
  detalles: string[] = [],
): void => {
  res.locals['codigoError'] = codigo;
  res.status(status).json({ message, error: { codigo, detalles }, code: status, data });
};
