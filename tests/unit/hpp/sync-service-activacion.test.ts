/**
 * Sincronizacion de la activacion del equipo (UoW-HU-11, contrato v4): el primer evento se crea,
 * cada cambio es un evento nuevo que corrige al anterior, reenviar no cambia nada, uno ya guardado
 * con otro contenido se rechaza, el cuerpo completo conserva todas las activaciones y la auditoria
 * del lider se guarda con su evento.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createHppSyncService, type HppSyncService } from '../../../src/domain/hpp/sync-service.js';
import type {
  AtencionDto,
  EventoActivacionDto,
  ResultadoSincronizacion,
} from '../../../src/domain/hpp/types.js';
import {
  atencionDePrueba,
  conActivacion,
  conMedicion,
  crearBancoHpp,
  eventoActivacionDePrueba,
  solicitudDePrueba,
  uuidDePrueba,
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

const activacionesGuardadas = (): EventoActivacionDto[] =>
  [...banco.datos().eventos.values()].filter(
    (e): e is EventoActivacionDto & { visitaId: string; usuarioId: string } =>
      e.clase === 'HPP_ACTIVACION',
  );

const con = (atencion: AtencionDto, ...extra: EventoActivacionDto[]): AtencionDto => ({
  ...atencion,
  pasoActual: 'P07',
  eventos: [...atencion.eventos, ...extra],
});

describe('crear y agregar activaciones', () => {
  it('guarda el lider y «Hecho» y avanza el paso de la atencion', async () => {
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencionDePrueba())));
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(con(atencionDePrueba(), eventoActivacionDePrueba(1, 55)), {
        clave: 2,
        versionBase: v1,
      }),
    );
    expect(resultado.tipo).toBe('aplicada');
    const [guardada] = activacionesGuardadas();
    expect(guardada?.activacion).toEqual({
      equipoDefinido: false,
      lider: 'Dra. Perez (ginecologia)',
    });
    expect([...banco.datos().visitas.values()][0]?.pasoActual).toBe('P07');
  });

  it('una atencion nueva puede llegar ya con su activacion (201)', async () => {
    const resultado = await servicio.sincronizar(
      solicitudDePrueba(conActivacion(atencionDePrueba())),
    );
    expect(resultado.tipo).toBe('creada');
    expect(activacionesGuardadas()).toHaveLength(1);
  });

  it('cada cambio es un evento nuevo que corrige al anterior y el anterior no cambia', async () => {
    const primero = eventoActivacionDePrueba(1, 55, { lider: 'Dra. Perez', equipoDefinido: false });
    const segundo = eventoActivacionDePrueba(
      2,
      56,
      { lider: 'Dra. Perez', equipoDefinido: true },
      { id: primero.id, motivo: 'EQUIPO_DEFINIDO' },
    );
    const tercero = eventoActivacionDePrueba(
      3,
      58,
      { lider: 'Dr. Gomez', equipoDefinido: true },
      { id: segundo.id, motivo: 'CAMBIO_DE_LIDER' },
    );
    const v1 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba(con(atencionDePrueba(), primero), { clave: 1 }),
      ),
    );
    const v2 = versionDe(
      await servicio.sincronizar(
        solicitudDePrueba(con(atencionDePrueba(), primero, segundo), {
          clave: 2,
          versionBase: v1,
        }),
      ),
    );
    await servicio.sincronizar(
      solicitudDePrueba(con(atencionDePrueba(), primero, segundo, tercero), {
        clave: 3,
        versionBase: v2,
      }),
    );
    const guardadas = activacionesGuardadas();
    expect(guardadas).toHaveLength(3);
    expect(guardadas.find((e) => e.id === primero.id)?.activacion.equipoDefinido).toBe(false);
    expect(guardadas.find((e) => e.id === tercero.id)?.corrigeEventoId).toBe(segundo.id);
    expect(guardadas.find((e) => e.id === tercero.id)?.activacion.lider).toBe('Dr. Gomez');
  });

  it('las mediciones y las activaciones conviven en el mismo cuerpo completo', async () => {
    const atencion = conActivacion(conMedicion(atencionDePrueba()), 1, 56);
    const resultado = await servicio.sincronizar(solicitudDePrueba(atencion));
    expect(resultado.tipo).toBe('creada');
    expect(activacionesGuardadas()).toHaveLength(1);
    const clases = [...banco.datos().eventos.values()].map((e) => e.clase).sort();
    expect(clases).toEqual(['HPP_ACTIVACION', 'HPP_INICIO', 'HPP_MEDICION']);
  });
});

describe('idempotencia e inmutabilidad', () => {
  it('reenviar el mismo cuerpo no cambia nada', async () => {
    const atencion = conActivacion(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    const repetido = await servicio.sincronizar(
      solicitudDePrueba(atencion, { clave: 1 }),
    );
    expect(repetido.tipo).toBe('repetida');
    expect(versionDe(repetido)).toBe(v1);
    expect(activacionesGuardadas()).toHaveLength(1);
  });

  it.each([
    ['el lider', { lider: 'Otra persona' }],
    ['«Hecho»', { equipoDefinido: true }],
    ['el lider a vacio', { lider: null }],
  ])('cambiar %s de una activacion ya guardada se rechaza', async (_nombre, cambio) => {
    const atencion = conActivacion(atencionDePrueba());
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    const alterada = conActivacion(atencionDePrueba(), 1, 55, cambio);
    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO', status: 422 });
  });

  it('cambiar la hora de una activacion ya guardada se rechaza', async () => {
    const atencion = conActivacion(atencionDePrueba(), 1, 55);
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    await expect(
      servicio.sincronizar(
        solicitudDePrueba(conActivacion(atencionDePrueba(), 1, 57), { clave: 2, versionBase: v1 }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_EVENTO_MODIFICADO' });
  });
});

describe('auditoria del lider', () => {
  it('guarda el registro con su evento y no lo deja cambiar despues', async () => {
    const evento = eventoActivacionDePrueba(1, 55, { lider: 'Dra. Perez' });
    const auditoria = {
      id: uuidDePrueba(1, '9'),
      eventoId: evento.id,
      campo: 'LIDER' as const,
      valorAnterior: null,
      valorNuevo: 'Dra. Perez',
      ocurridoEn: '2026-12-03T15:55:00.000-05:00',
    };
    const atencion = { ...con(atencionDePrueba(), evento), auditoria: [auditoria] };
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(atencion, { clave: 1 })));
    expect([...banco.datos().auditorias.values()]).toHaveLength(1);
    const alterada = {
      ...atencion,
      auditoria: [{ ...auditoria, valorNuevo: 'Otra persona' }],
    };
    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 2, versionBase: v1 })),
    ).rejects.toMatchObject({ codigo: 'HPP_AUDITORIA_MODIFICADA' });
  });
});
