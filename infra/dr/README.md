# Recuperación y pruebas de resiliencia (HPP)

Cómo se prueba que el servicio y sus datos se pueden recuperar. Los objetivos, los escenarios y el
registro de pruebas viven en `docs/resiliencia/`; aquí está el procedimiento de la **restauración
de prueba trimestral** y la **reconstrucción anual**.

> **Estado:** procedimiento escrito, **nunca ejecutado**. La primera restauración de prueba es un
> requisito antes de pasar a producción (`docs/release-checklist.md` del backend y de la app).

- **RTO 8 h, RPO 4 h** (ambiente `prd`).
- Una restauración de prueba **no se hace en `qas`** ni sobre la base viva: se hace en un entorno
  aislado de restauración dentro de la zona de producción (los respaldos contienen datos reales de
  la atención). El resultado se anota en `docs/resiliencia/registro-pruebas.md` y alimenta AL-09.

## 1. Restauración de prueba trimestral

Responsables: DBA de la Fundación (ejecuta) y equipo de backend de Periferia IT (verifica).

Desde cero:

1. **Avise** a la Fundación con 5 días hábiles de antelación y abra el registro de la prueba:
   copie `docs/resiliencia/registro-pruebas.md` → agregue una fila con la fecha y "en curso".
2. **Elija el respaldo**: el completo más reciente y todos los respaldos del registro posteriores.
   Anote los nombres de archivo en el acta (no su contenido).
3. **Prepare el servidor aislado** de restauración (sin conexión con la aplicación ni con la base
   viva) e importe el certificado `HppBackupCert` desde la custodia (`infra/backup/README.md`,
   paso 3 de la sección 3).
4. **Restaure** el completo sin dejar la base en línea, luego los registros, y ponga la base en
   línea al final:
   ```
   RESTORE DATABASE [<base>_prueba] FROM DISK = N'<ruta>/<completo>.bak'
       WITH MOVE '<nombre-logico-datos>' TO '<ruta-datos>', MOVE '<nombre-logico-log>' TO '<ruta-log>', NORECOVERY, STATS = 10;
   RESTORE LOG [<base>_prueba] FROM DISK = N'<ruta>/<registro>.trn' WITH NORECOVERY;   -- uno por archivo, en orden
   RESTORE DATABASE [<base>_prueba] WITH RECOVERY;
   ```
   (Los nombres lógicos salen de `RESTORE FILELISTONLY FROM DISK = N'<ruta>/<completo>.bak'`.)
5. **Verifique la integridad**: `DBCC CHECKDB ([<base>_prueba]) WITH NO_INFOMSGS;` debe terminar sin
   errores.
6. **Verifique el contenido** sin leer datos clínicos: cuentas de filas de las tablas del núcleo y
   el último evento, y compare con lo esperado. Por ejemplo:
   ```
   SELECT COUNT(*) FROM dbo.mat_episodio;
   SELECT COUNT(*) FROM dbo.mat_visita;
   SELECT MAX(<columna-de-fecha-del-evento>) FROM dbo.mat_evento;
   ```
   El último evento debe estar dentro del **RPO (4 h)** respecto al momento del último respaldo del
   registro.
7. **Anote el tiempo** total desde el paso 3 hasta el 6: debe ser menor de **8 h (RTO)**.
8. **Borre el entorno aislado y la base de prueba** y confirme el borrado con el DBA.
9. **Cierre el registro**: resultado (pasó / no pasó), tiempos, hallazgos y acciones. Si no pasó, se
   abre un incidente (`docs/incidentes/plantilla.md`).

## 2. Reconstrucción anual en `qas`

Una vez al año se reconstruye el servicio **en `qas`** desde cero con el código de `infra/`
(Ansible + contenedor + base) para comprobar que no depende de nada hecho a mano:

1. En un anfitrión nuevo, ejecute el playbook (`infra/ansible/playbooks/site.yml`) con el
   inventario de `qas`.
2. Cree la base con `db/init/` y los roles (`09-hpp-roles.sql`).
3. Instale los secretos con el procedimiento de `infra/deploy/README.md` (sección 4).
4. Despliegue la imagen con `infra/deploy/deploy-agent.sh` y compruebe `/health/ready`.
5. Anote en `docs/resiliencia/registro-pruebas.md` todo lo que hubo que hacer a mano: cada cosa
   es un hallazgo que se vuelve código.

## 3. Pérdida del centro de datos completo

Supera el RTO. Se reconstruye en otro sitio con el código de `infra/` (sección 2) y se restauran los
respaldos de la copia fuera del edificio (si existe; la Fundación debe confirmarlo). Ver la
sección 5 de `docs/resiliencia/plan-de-resiliencia.md` y `docs/runbooks/restauracion.md`.
