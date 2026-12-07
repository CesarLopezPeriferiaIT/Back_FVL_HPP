# Manual de restauración y recuperación ante desastre

Cómo se recupera el servicio y la base cuando se pierde información o un centro de datos. Los
tiempos son los del diseño: **RTO 8 horas, RPO 4 horas**. Está escrito para seguirse paso a paso,
con las instrucciones de `infra/backup/README.md` e `infra/dr/README.md` a mano.

> **Estado:** nunca se ha ejecutado contra una base real. La restauración de prueba trimestral
> (`infra/dr/README.md`) es la forma de ensayarlo; la primera es requisito para abrir `prd`.
>
> **No copie contraseñas, llaves ni nombres de servidores en este archivo ni en los registros.**

## Cuándo se usa

| Situación | Camino |
|---|---|
| Un despliegue dañó datos | Sección 2 (restaurar la copia previa) |
| Se perdió la base en ambos dominios | Sección 3 (recuperar la base) |
| Se perdió el centro de datos completo | Sección 4 (desastre) |
| Prueba trimestral | `infra/dr/README.md` (entorno aislado, no la base viva) |

## 1. Antes de tocar nada

1. **Detenga la causa** y no reinicie nada «a ver si funciona».
2. **Abra el incidente** (`docs/incidentes/plantilla.md`) y avise al responsable de la Fundación:
   al declarar la recuperación, cada hora y al cerrar.
3. **Anote la hora** de inicio: el RTO corre desde la declaración.
4. **Identifique los respaldos disponibles:** el último completo y todos los del registro de
   transacciones posteriores (carpetas `full/` y `log/` del repositorio de respaldos, o su copia
   fuera del servidor).
5. **Tenga el certificado** `HppBackupCert` y su llave privada de la custodia de la Fundación. Sin
   ellos los respaldos no se pueden restaurar (`infra/backup/README.md`).

## 2. Restaurar la copia previa de un despliegue (datos dañados por una migración)

1. Ponga el servicio en mantenimiento: detenga `hpp-api` en los dos dominios (`sudo systemctl stop
   hpp-api`). El WAF responderá `503` y la app seguirá completa sin red.
2. Con el DBA, restaure el completo previo (paso 2 del despliegue) y los registros posteriores
   hasta justo antes del cambio (`RESTORE DATABASE ... NORECOVERY`, `RESTORE LOG ... NORECOVERY`,
   y el último `WITH RECOVERY`; use `STOPAT` si debe parar en un momento exacto).
3. Revierta la imagen (`reversion.md`) para que el servicio coincida con el esquema restaurado.
4. Inicie el servicio, verifique (sección 5) y registre.

> Lo que las apps sincronizaron **después** de la copia previa se pierde del servidor; las apps lo
> reenvían porque conservan su copia local mientras no la purguen, y el servidor es idempotente.

## 3. Recuperar la base (pérdida de la base en ambos dominios)

1. Si el grupo de disponibilidad sigue sano en algún nodo, **no restaure**: recupere el nodo
   (AL-15) y deje que se sincronice.
2. Si no, el DBA prepara un SQL Server vacío (o repone los nodos) con el grupo de disponibilidad.
3. Importe el certificado de respaldos desde la custodia (`infra/backup/README.md`, sección 3).
4. Restaure el último completo y reproduzca los registros hasta el último disponible, dejando la
   base en línea al final (`RESTORE ... WITH RECOVERY`). Con `FILELISTONLY` se ven los nombres
   lógicos de los archivos.
5. Cree otra vez los roles de la base (`db/init/09-hpp-roles.sql`) y vuelva a unir a los usuarios
   del servicio y del respaldo (`setup-backup-role.sql`).
6. Una la réplica secundaria al grupo y espere la sincronización (AL-15 debe apagarse).
7. Siga con la verificación (sección 5).

## 4. Desastre: pérdida del centro de datos completo

Presupuesto de las 8 horas (RTO):

| Fase | Tiempo | Qué se hace |
|---|---|---|
| Detectar y decidir | 1 h | Confirmar que no es pasajera; declarar el desastre; abrir el incidente; avisar a la Fundación |
| Preparar | 2 h | Ejecutar los playbooks de `infra/ansible/` sobre los anfitriones de reemplazo; crear las máquinas de SQL Server y el grupo vacío; traer la imagen vigente del registro institucional (o el archivo OCI de respaldo con `podman load`) |
| Restaurar | 3 h | Sección 3, pasos 3 a 6, con los respaldos de la copia fuera del edificio |
| Validar | 1 h | Sección 5 |
| Margen | 1 h | Imprevistos |

La Fundación debe confirmar que existe una copia de los respaldos fuera del edificio (pendiente,
`infrastructure-design.md` sección 9); sin ella, un desastre del centro de datos pierde la base.

## 5. Verificación (siempre, antes de reabrir el tráfico)

1. `DBCC CHECKDB` de la base restaurada sin errores.
2. `/health/ready` en A y en B y por la dirección virtual.
3. Cuentas de filas de las tablas del núcleo y fecha del último evento, contra el acta de la última
   restauración de prueba (`docs/resiliencia/registro-pruebas.md`); el último evento debe estar dentro del
   RPO de 4 h respecto al último respaldo del registro.
4. Una sincronización de prueba desde una app de prueba (datos sintéticos).
5. Las alarmas AL-03, AL-04, AL-05 y AL-15 sin saltar.
6. Haga un **respaldo completo nuevo** (`sudo systemctl start hpp-backup@full.service` en la
   primaria): tras una restauración o una conmutación, el historial de respaldos no es continuo y
   AL-07 puede avisar hasta ese respaldo.

## 6. Cierre

Anote en el incidente: hora de declaración y de reapertura (contra el RTO), el dato más reciente
recuperado (contra el RPO), lo que se perdió, lo que faltó en este manual y las acciones. Corrija
este manual en el mismo cambio.
