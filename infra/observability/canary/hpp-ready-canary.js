/**
 * Canario externo de CloudWatch Synthetics: consulta `/health/ready` del ambiente y falla si la
 * respuesta no es 200. No lleva credenciales ni datos: solo viaja el estado del servicio.
 *
 * Los valores salen de las variables de entorno del canario (HPP_HOST, HPP_PATH):
 *   HPP_HOST  nombre del servicio, p. ej. el de produccion (lo entrega la Fundacion)
 *   HPP_PATH  /backend/prd/v1/health/ready
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
const synthetics = require('Synthetics');
const log = require('SyntheticsLogger');

const verificarDisponibilidad = async () => {
  const host = process.env.HPP_HOST;
  const ruta = process.env.HPP_PATH || '/backend/prd/v1/health/ready';
  if (!host) {
    throw new Error('Falta la variable HPP_HOST del canario.');
  }

  const opciones = {
    hostname: host,
    method: 'GET',
    path: ruta,
    port: 443,
    protocol: 'https:',
    headers: { 'User-Agent': 'hpp-canary/1.0' },
  };

  const validar = async (respuesta) =>
    new Promise((resolver, rechazar) => {
      if (respuesta.statusCode !== 200) {
        rechazar(new Error(`La sonda respondio ${respuesta.statusCode}.`));
        return;
      }
      // Se consume el cuerpo sin guardarlo ni registrarlo.
      respuesta.on('data', () => undefined);
      respuesta.on('end', () => resolver());
    });

  const configuracion = {
    includeRequestHeaders: false,
    includeResponseHeaders: false,
    includeRequestBody: false,
    includeResponseBody: false,
    restrictedHeaders: [],
    restrictedUrlParameters: [],
  };

  await synthetics.executeHttpStep('hpp-ready', opciones, validar, configuracion);
  log.info('La sonda de disponibilidad respondio 200.');
};

exports.handler = async () => verificarDisponibilidad();
