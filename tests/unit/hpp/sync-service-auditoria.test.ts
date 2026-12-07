/**
 * Pruebas del servicio de sincronizacion con datos basicos de la paciente y auditoria de cambios
 * (UoW-HU-02, E-07): la auditoria solo se agrega, es atomica con el cambio y no se corrige.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createHppSyncService,
  type HppSyncService,
} from '../../../src/domain/hpp/sync-service.js';
import type { AtencionDto } from '../../../src/domain/hpp/types.js';
import {
  USUARIO_A,
  atencionDePrueba,
  conDatosBasicos,
  crearBancoHpp,
  inicioDe,
  solicitudDePrueba,
  type BancoHpp,
} from '../../helpers/hpp-in-memory.js';

let banco: BancoHpp;
let servicio: HppSyncService;

beforeEach(() => {
  banco = crearBancoHpp();
  servicio = createHppSyncService({ unidad: banco.unidad });
});

const versionDe = (resultado: Awaited<ReturnType<HppSyncService['sincronizar']>>): string => {
  if (resultado.tipo === 'conflicto') {
    throw new Error('Se esperaba una escritura aplicada');
  }
  return resultado.version;
};

const DATOS = { nacimientoFecha: '1994-03-07', pesoKg: 65.5 };

/** Crea la atencion vacia (clave 1) y envia los datos basicos (clave 2): devuelve ambas versiones. */
const conDatosGuardados = async (): Promise<{
  inicial: AtencionDto;
  conDatos: AtencionDto;
  v1: string;
  v2: string;
}> => {
  const inicial = atencionDePrueba();
  const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(inicial, { clave: 1 })));
  const conDatos = conDatosBasicos(inicial, DATOS);
  const v2 = versionDe(
    await servicio.sincronizar(solicitudDePrueba(conDatos, { clave: 2, versionBase: v1 })),
  );
  return { inicial, conDatos, v1, v2 };
};

describe('datos basicos y auditoria', () => {
  it('guarda el evento de correccion con fecha y peso, y un registro por dato con el actor del token', async () => {
    await conDatosGuardados();

    const datos = banco.datos();
    expect(datos.eventos.size).toBe(2);
    const correccion = [...datos.eventos.values()].find((e) => e.corrigeEventoId !== null);
    expect(inicioDe(correccion)).toEqual({
      complejidad: 'BAJA',
      nacimientoFecha: '1994-03-07',
      pesoKg: 65.5,
    });
    expect(correccion?.motivoCorreccion).toBe('DATOS_INICIALES');
    const auditorias = [...datos.auditorias.values()];
    expect(auditorias).toHaveLength(2);
    expect(auditorias.every((a) => a.usuarioId === USUARIO_A)).toBe(true);
    expect(auditorias.map((a) => [a.campo, a.valorAnterior, a.valorNuevo]).sort()).toEqual([
      ['NACIMIENTO_FECHA', null, '1994-03-07'],
      ['PESO_KG', null, '65.5'],
    ]);
    expect(auditorias.every((a) => a.eventoId === correccion?.id)).toBe(true);
  });

  it('el evento original no cambia: la correccion lo reemplaza sin tocarlo', async () => {
    const { inicial } = await conDatosGuardados();
    const original = banco.datos().eventos.get(inicial.eventos[0]?.id ?? '');
    expect(inicioDe(original)).toEqual({ complejidad: 'BAJA', nacimientoFecha: null, pesoKg: null });
  });

  it('reenviar el mismo envio responde igual y no agrega auditoria', async () => {
    const { conDatos, v1, v2 } = await conDatosGuardados();
    const antes = banco.datos().auditorias.size;

    const repetida = await servicio.sincronizar(
      solicitudDePrueba(conDatos, { clave: 2, versionBase: v1 }),
    );

    expect(repetida).toEqual({ tipo: 'repetida', version: v2 });
    expect(banco.datos().auditorias.size).toBe(antes);
  });

  it('un envio nuevo con la misma auditoria no la duplica', async () => {
    const { conDatos, v2 } = await conDatosGuardados();

    await servicio.sincronizar(solicitudDePrueba(conDatos, { clave: 3, versionBase: v2 }));

    expect(banco.datos().auditorias.size).toBe(2);
    expect(banco.datos().eventos.size).toBe(2);
  });

  it('un cambio posterior agrega solo el registro del dato que cambio', async () => {
    const { conDatos, v2 } = await conDatosGuardados();
    const cambio = conDatosBasicos(conDatos, { ...DATOS, pesoKg: 70 }, 3, 50);

    await servicio.sincronizar(solicitudDePrueba(cambio, { clave: 3, versionBase: v2 }));

    const auditorias = [...banco.datos().auditorias.values()];
    expect(auditorias).toHaveLength(3);
    const nuevo = auditorias.find((a) => a.valorNuevo === '70.0');
    expect(nuevo).toMatchObject({ campo: 'PESO_KG', valorAnterior: '65.5' });
    const segunda = [...banco.datos().eventos.values()].find((e) => e.id === nuevo?.eventoId);
    expect(segunda?.motivoCorreccion).toBe('CAMBIO_DE_DATOS');
  });

  it('borrar el peso queda auditado con valor nuevo vacio', async () => {
    const { conDatos, v2 } = await conDatosGuardados();
    const sinPeso = conDatosBasicos(conDatos, { ...DATOS, pesoKg: null }, 3, 51);

    await servicio.sincronizar(solicitudDePrueba(sinPeso, { clave: 3, versionBase: v2 }));

    const borrado = [...banco.datos().auditorias.values()].find(
      (a) => a.campo === 'PESO_KG' && a.valorNuevo === null,
    );
    expect(borrado?.valorAnterior).toBe('65.5');
  });

  it('un registro ya guardado con otro contenido responde 422 y revierte todo', async () => {
    const { conDatos, v2 } = await conDatosGuardados();
    const antes = banco.datos();
    const alterada: AtencionDto = {
      ...conDatos,
      auditoria: conDatos.auditoria.map((a) =>
        a.campo === 'PESO_KG' ? { ...a, valorNuevo: '66.5' } : a,
      ),
    };

    await expect(
      servicio.sincronizar(solicitudDePrueba(alterada, { clave: 3, versionBase: v2 })),
    ).rejects.toMatchObject({ codigo: 'HPP_AUDITORIA_MODIFICADA', status: 422 });

    expect(banco.datos()).toBe(antes);
  });

  it('un fallo al insertar la auditoria revierte el evento, la visita y el recibo (todo o nada)', async () => {
    const inicial = atencionDePrueba();
    const v1 = versionDe(await servicio.sincronizar(solicitudDePrueba(inicial, { clave: 1 })));
    const antes = banco.datos();
    banco.fallarEn('insertarAuditoria', new Error('Fallo inyectado'));

    await expect(
      servicio.sincronizar(
        solicitudDePrueba(conDatosBasicos(inicial, DATOS), { clave: 2, versionBase: v1 }),
      ),
    ).rejects.toThrow('Fallo inyectado');

    expect(banco.datos()).toBe(antes);
    expect(banco.datos().eventos.size).toBe(1);
    expect(banco.datos().auditorias.size).toBe(0);
    expect(banco.datos().recibos.size).toBe(1);
  });

  it('un envio de otro usuario no agrega auditoria a la atencion ajena', async () => {
    const { conDatos, v2 } = await conDatosGuardados();
    const antes = banco.datos();

    await expect(
      servicio.sincronizar(
        solicitudDePrueba(conDatos, {
          clave: 3,
          versionBase: v2,
          usuarioId: '22222222-2222-4222-8222-222222222222',
        }),
      ),
    ).rejects.toMatchObject({ codigo: 'HPP_ATENCION_AJENA', status: 403 });

    expect(banco.datos()).toBe(antes);
  });
});
