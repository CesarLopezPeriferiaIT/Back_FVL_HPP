/**
 * Sincronizacion de los contactos con el Hospital Padrino (UoW-HU-13, contrato v5): cada contacto
 * es un evento nuevo que se guarda con su motivo, el cuerpo completo conserva todos, reenviar no
 * cambia nada, uno ya guardado con otro contenido se rechaza y conviven con las demas clases.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createHppSyncService, type HppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type { EventoContactoDto, ResultadoSincronizacion } from '../../../src/domain/hpp/types.js';
import {
  atencionDePrueba,
  conActivacion,
  conContacto,
  conMedicion,
  crearBancoHpp,
  solicitudDePrueba,
  type BancoHpp,
} from '../../helpers/hpp-in-memory.js';

let banco: BancoHpp;
let servicio: HppSyncService;

beforeEach(() => {
  banco = crearBancoHpp();
  servicio = createHppSyncService({ unidad: banco.unidad });
});

const versionDe = (resultado: ResultadoSincronizacion): string => {
  if (resultado.tipo === 'conflicto') {
    throw new Error('Se esperaba una escritura aplicada');
  }
  return resultado.version;
};

const contactosGuardados = (): EventoContactoDto[] =>
  [...banco.datos().eventos.values()].filter(
    (e): e is EventoContactoDto & { visitaId: string; usuarioId: string } => e.clase === 'CONTACTO',
  );

describe('guardar contactos', () => {
  it('guarda el contacto con su motivo y no cambia el paso de la atencion', async () => {
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencionDePrueba())));
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conContacto(atencionDePrueba(), 1, 50), { clave: 2, versionBase: v1 }),
    );
    expect(resultado.tipo).toBe('aplicada');
    const [guardado] = contactosGuardados();
    expect(guardado?.contacto).toEqual({ motivo: 'CONFIRMACION_HPP' });
    expect(guardado).toMatchObject({
      corrigeEventoId: null,
      motivoCorreccion: null,
      parametroVersionId: null,
      contenidoVersionId: null,
    });
  });

  it('una atencion nueva puede llegar ya con su contacto (201)', async () => {
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conContacto(atencionDePrueba())),
    );
    expect(resultado.tipo).toBe('creada');
    expect(contactosGuardados()).toHaveLength(1);
  });

  it('cada «Hecho» agrega un contacto nuevo y los anteriores no cambian', async () => {
    const primero = conContacto(atencionDePrueba(), 1, 50);
    const segundo = conContacto(primero, 2, 58, { motivo: 'ESTADIO' });
    const tercero = conContacto(segundo, 3, 59, { motivo: 'ESTADIO' });
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(primero, { clave: 1 })));
    const v2 = versionDe(
      await servicio.sincronizar(solicitudDePrueba(segundo, { clave: 2, versionBase: v1 })),
    );
    await servicio.sincronizar(solicitudDePrueba(tercero, { clave: 3, versionBase: v2 }));
    const guardados = contactosGuardados();
    expect(guardados.map((e) => e.contacto.motivo).sort()).toEqual([
      'CONFIRMACION_HPP',
      'ESTADIO',
      'ESTADIO',
    ]);
  });

  it('conviven con el inicio, las mediciones y las activaciones del mismo cuerpo', async () => {
    const atencion = conContacto(conActivacion(conMedicion(atencionDePrueba()), 1, 56), 1, 50);
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencion));
    expect(resultado.tipo).toBe('creada');
    const clases = [...banco.datos().eventos.values()].map((e) => e.clase).sort();
    expect(clases).toEqual(['CONTACTO', 'HPP_ACTIVACION', 'HPP_INICIO', 'HPP_MEDICION']);
  });
});

describe('idempotencia e inmutabilidad', () => {
  it('reenviar el mismo cuerpo no cambia nada', async () => {
    const atencion = conContacto(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    const repetido = await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 }));
    expect(repetido.tipo).toBe('repetida');
    expect(versionDe(repetido)).toBe(v1);
    expect(contactosGuardados()).toHaveLength(1);
  });

  it('cambiar el motivo de un contacto ya guardado se rechaza', async () => {
    const atencion = conContacto(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    const alterada = conContacto(atencionDePrueba(), 1, 50, { motivo: 'ESTADIO' });
    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });
  });

  it('cambiar la hora de un contacto ya guardado se rechaza', async () => {
    const atencion = conContacto(atencionDePrueba(), 1, 50);
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(conContacto(atencionDePrueba(), 1, 52), { clave: 2, versionBase: v1 }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
  });
});
