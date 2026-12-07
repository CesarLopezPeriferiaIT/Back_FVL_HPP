/**
 * Cuerpo canonico de la atencion y su huella.
 *
 * El cliente y el servidor calculan la misma huella SHA-256 sobre el mismo texto: claves en orden
 * alfabetico, listas ordenadas (estados por `orden`; eventos y auditoria por instante y luego por
 * `id`), fechas
 * en ISO 8601 con desplazamiento y tres decimales, sin espacios. La huella se recalcula siempre en
 * el servidor: la que pudiera mandar el cliente no se usa. `versionBase` queda fuera.
 *
 * Esta capa no depende de Express ni de mssql.
 *
 * @author Jorge Vidal Orozco
 * @version 1.4.0
 */
import { sha256 } from '../../shared/crypto.js';
import { CAUSAS_4T } from './types.js';
import type {
  AtencionDto,
  AuditoriaDto,
  Causa4T,
  EstadoDto,
  EventoDto,
  MedicionDto,
} from './types.js';

const FECHA_ISO = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Lleva una fecha ISO 8601 con desplazamiento a su forma canonica: tres decimales y `+00:00` en
 * lugar de `Z`. Conserva el desplazamiento original porque forma parte de lo que se guarda.
 *
 * @throws TypeError si el texto no es una fecha ISO 8601 con desplazamiento.
 */
export const fechaCanonica = (valor: string): string => {
  const partes = FECHA_ISO.exec(valor);
  if (!partes) {
    throw new TypeError('Fecha ISO 8601 con desplazamiento invalida.');
  }
  const dia = partes[1] ?? '';
  const hora = partes[2] ?? '';
  const decimales = partes[3] ?? '';
  const zona = partes[4] ?? '';
  return `${dia}T${hora}.${decimales.padEnd(3, '0')}${zona === 'Z' ? '+00:00' : zona}`;
};

/** Instante en milisegundos de una fecha ISO 8601 con desplazamiento. */
export const instanteDe = (valor: string): number => Date.parse(fechaCanonica(valor));

const comparar = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const normalizarEstado = (estado: EstadoDto): EstadoDto => ({
  id: estado.id,
  orden: estado.orden,
  estado: estado.estado,
  ocurridoEn: fechaCanonica(estado.ocurridoEn),
  motivo: estado.motivo,
  continuaAtencion: estado.continuaAtencion,
});

const normalizarMedicion = (medicion: MedicionDto): MedicionDto => ({
  sangradoMl: medicion.sangradoMl,
  metodo: medicion.metodo,
  tiempoSangrado: medicion.tiempoSangrado,
  tonoAnormal: medicion.tonoAnormal,
  tas: medicion.tas,
  tad: medicion.tad,
  fc: medicion.fc,
  temperaturaC: medicion.temperaturaC,
  sensorio: medicion.sensorio,
  perfusion: medicion.perfusion,
  llenadoCapilar: medicion.llenadoCapilar,
  hemoglobinaEstado: medicion.hemoglobinaEstado,
  hemoglobinaGdl: medicion.hemoglobinaGdl,
  colapsoCoagulopatia: medicion.colapsoCoagulopatia,
  versionReglas: medicion.versionReglas,
});

/** Las causas 4T en el orden del catalogo y sin repetir: dos envios con las mismas causas dan la misma huella. */
const causasCanonicas = (causas: readonly Causa4T[] | null): Causa4T[] | null =>
  causas === null ? null : CAUSAS_4T.filter((causa) => causas.includes(causa));

/**
 * Forma normalizada de un evento: fecha canonica y solo las claves del contrato de su clase. Un
 * evento de inicio y uno de medicion siguen teniendo exactamente la forma de las versiones 2 y 3 del
 * contrato, de modo que su huella no cambia; el de activacion es de la version 4, el de contacto con
 * el Hospital Padrino, de la version 5, el de actuacion (pasos A-B-C), de la version 6, y las causas 4T y
 * las medidas de segunda linea de ese mismo evento, de la version 7.
 */
export const normalizarEvento = (evento: EventoDto): EventoDto => {
  const comunes = {
    id: evento.id,
    sucedidoEn: fechaCanonica(evento.sucedidoEn),
    parametroVersionId: evento.parametroVersionId,
    contenidoVersionId: evento.contenidoVersionId,
    corrigeEventoId: evento.corrigeEventoId,
    motivoCorreccion: evento.motivoCorreccion,
  };
  if (evento.clase === 'HPP_MEDICION') {
    return { ...comunes, clase: 'HPP_MEDICION', medicion: normalizarMedicion(evento.medicion) };
  }
  if (evento.clase === 'HPP_ACTIVACION') {
    return {
      ...comunes,
      clase: 'HPP_ACTIVACION',
      activacion: {
        equipoDefinido: evento.activacion.equipoDefinido,
        lider: evento.activacion.lider,
      },
    };
  }
  if (evento.clase === 'CONTACTO') {
    return { ...comunes, clase: 'CONTACTO', contacto: { motivo: evento.contacto.motivo } };
  }
  if (evento.clase === 'ACTUACION') {
    return {
      ...comunes,
      clase: 'ACTUACION',
      actuacion: {
        dominio: evento.actuacion.dominio,
        codigo: evento.actuacion.codigo,
        realizada: evento.actuacion.realizada,
        via: evento.actuacion.via,
        dosisOrdinal: evento.actuacion.dosisOrdinal,
        causas: causasCanonicas(evento.actuacion.causas),
      },
    };
  }
  return {
    ...comunes,
    clase: 'HPP_INICIO',
    inicio: {
      complejidad: evento.inicio.complejidad,
      nacimientoFecha: evento.inicio.nacimientoFecha,
      pesoKg: evento.inicio.pesoKg,
    },
  };
};

export const normalizarAuditoria = (auditoria: AuditoriaDto): AuditoriaDto => ({
  id: auditoria.id,
  eventoId: auditoria.eventoId,
  campo: auditoria.campo,
  valorAnterior: auditoria.valorAnterior,
  valorNuevo: auditoria.valorNuevo,
  ocurridoEn: fechaCanonica(auditoria.ocurridoEn),
});

/**
 * Forma normalizada de la atencion: fechas canonicas y listas ordenadas (la auditoria por instante
 * y luego por `id`). Es idempotente:
 * normalizar dos veces da lo mismo que normalizar una.
 */
export const normalizarAtencion = (atencion: AtencionDto): AtencionDto => ({
  episodioId: atencion.episodioId,
  visitaId: atencion.visitaId,
  abiertoEn: fechaCanonica(atencion.abiertoEn),
  cerradoEn: atencion.cerradoEn === null ? null : fechaCanonica(atencion.cerradoEn),
  pasoActual: atencion.pasoActual,
  estados: atencion.estados
    .map(normalizarEstado)
    .sort((a, b) => a.orden - b.orden || comparar(a.id, b.id)),
  eventos: atencion.eventos
    .map(normalizarEvento)
    .sort((a, b) => instanteDe(a.sucedidoEn) - instanteDe(b.sucedidoEn) || comparar(a.id, b.id)),
  auditoria: atencion.auditoria
    .map(normalizarAuditoria)
    .sort((a, b) => instanteDe(a.ocurridoEn) - instanteDe(b.ocurridoEn) || comparar(a.id, b.id)),
});

/** JSON con las claves de todos los objetos en orden alfabetico y sin espacios. */
export const jsonOrdenado = (valor: unknown): string => {
  if (Array.isArray(valor)) {
    return `[${valor.map(jsonOrdenado).join(',')}]`;
  }
  if (typeof valor === 'object' && valor !== null) {
    const entradas = Object.entries(valor)
      .filter(([, contenido]) => contenido !== undefined)
      .sort(([a], [b]) => comparar(a, b))
      .map(([clave, contenido]) => `${JSON.stringify(clave)}:${jsonOrdenado(contenido)}`);
    return `{${entradas.join(',')}}`;
  }
  return JSON.stringify(valor);
};

/** Texto canonico que se hashea: `{"atencion":{…}}` con la atencion ya normalizada. */
export const serializarCanonico = (atencion: AtencionDto): string =>
  jsonOrdenado({ atencion: normalizarAtencion(atencion) });

/** Huella SHA-256 hexadecimal en minuscula del cuerpo canonico. */
export const huellaCanonica = (atencion: AtencionDto): string =>
  sha256(serializarCanonico(atencion));
