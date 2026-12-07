# Respaldos de SQL Server (HPP)

Respaldo completo diario y del registro de transacciones cada hora de la base de HPP, cifrados con
un certificado, con retención de 35 días más 12 mensuales. Cumple RPO 4 h (se vigila cada 15 min,
AL-07/AL-08) y alimenta la restauración de prueba trimestral (`infra/dr/README.md`).

> **Estado:** escrito sin acceso a SQL Server. Nada de esto se ha ejecutado contra una base real.
> Lo valida el DBA de la Fundación en `qas` antes de usarlo en `prd` (sección 5).
> **Supuesto:** SQL Server en Linux (el rol de Ansible usa `systemd` y `/opt/mssql-tools18`). Si la
> Fundación lo tiene en Windows, los scripts `.sql` sirven igual; cambia solo cómo se programan.

## 1. Qué hay aquí

| Archivo | Qué hace | Quién lo ejecuta |
|---|---|---|
| `setup-backup-certificate.sql` | Crea el certificado `HppBackupCert` y lo exporta | DBA, una vez por servidor |
| `setup-backup-role.sql` | Crea el rol `hpp_backup` con privilegio mínimo | DBA, una vez por servidor |
| `backup-full.sql` | Respaldo completo (solo en la primaria), verificado | Temporizador `hpp-backup-full.timer` (01:30) |
| `backup-log.sql` | Respaldo del registro (solo en la primaria), verificado | Temporizador `hpp-backup-log.timer` (cada hora) |
| `backup-check.sql` | Falla si el completo tiene más de 26 h o el registro más de 2 h | Temporizador `hpp-backup-check.timer` (cada 15 min) |
| `retention.sh` | 35 días de diarios y 12 mensuales; nunca borra si no hay un completo reciente | Después de cada completo |

Los temporizadores y las unidades los instala el rol de Ansible `backup_jobs`
(`infra/ansible/roles/backup_jobs`).

## 2. Reglas de diseño (por qué está así)

- **Solo en la primaria.** Cada script comprueba `sys.fn_hadr_is_primary_replica`; en la secundaria
  termina sin hacer nada y sin error. Si la base no está en un grupo de disponibilidad (`qas`),
  respalda siempre. Así los temporizadores corren en todos los nodos y la conmutación no deja la
  base sin respaldos.
- **Cifrado** AES-256 con el certificado `HppBackupCert`. Sin el certificado y su llave privada un
  respaldo no se puede restaurar en otro servidor: esa llave se custodia **fuera** del servidor y
  del repositorio de respaldos.
- **Comprimido, con suma de verificación y verificado** (`RESTORE VERIFYONLY ... WITH CHECKSUM`)
  al terminar cada respaldo. Un error termina el trabajo con código distinto de cero (`sqlcmd -b`)
  y eso es lo que ven las alarmas.
- **Privilegio mínimo (RNF-14).** El trabajo usa `hpp_backup`: `db_backupoperator` en la base, uso
  del certificado y lectura del historial de respaldos. No usa el inicio de sesión del servicio.
- **Sin secretos en el repositorio.** Las contraseñas se leen de variables de entorno (scripts de
  preparación) o de un archivo `0600` que crea el gestor de secretos (trabajos).
- **Retención segura.** `retention.sh` se niega a borrar si no hay un completo de los últimos 35
  días: un fallo de los respaldos no puede acabar borrando los últimos buenos. Acepta `--simular`.

## 3. Preparación (la hace el DBA, una vez por servidor de SQL Server)

Desde cero, en una terminal **en el servidor de SQL Server**, con el repositorio `Back_FVL_HPP`
como carpeta actual:

1. Compruebe que la base usa el modelo de recuperación completo:
   ```
   /opt/mssql-tools18/bin/sqlcmd -S <servidor> -U <usuario-dba> -N -Q "SELECT name, recovery_model_desc FROM sys.databases WHERE name = N'<base>'"
   ```
   Debe decir `FULL`. Si no, cámbielo con el DBA (`ALTER DATABASE ... SET RECOVERY FULL`) y haga un
   respaldo completo antes de empezar los del registro.
2. Cree el certificado. Escriba las contraseñas **sin que queden en el historial** (`read -s`):
   ```
   read -s HPP_MASTER_KEY_PASSWORD; export HPP_MASTER_KEY_PASSWORD
   read -s HPP_CERT_EXPORT_PASSWORD; export HPP_CERT_EXPORT_PASSWORD
   export HPP_CERT_EXPORT_PATH=<carpeta-segura-del-servidor>
   /opt/mssql-tools18/bin/sqlcmd -S <servidor> -U <usuario-dba> -N -b -i infra/backup/setup-backup-certificate.sql
   ```
3. Lleve `HppBackupCert.cer` y `HppBackupCert.pvk` a la custodia de la Fundación y **bórrelos del
   servidor**. En las demás réplicas, importe el mismo certificado
   (`CREATE CERTIFICATE HppBackupCert FROM FILE = ... WITH PRIVATE KEY (FILE = ..., DECRYPTION BY PASSWORD = ...)`).
4. Cree el rol de respaldo (en cada réplica):
   ```
   read -s HPP_BACKUP_PASSWORD; export HPP_BACKUP_PASSWORD
   /opt/mssql-tools18/bin/sqlcmd -S <servidor> -U <usuario-dba> -N -b -v Database=<base> -i infra/backup/setup-backup-role.sql
   ```
5. Guarde la contraseña de `hpp_backup` con el gestor de secretos de la Fundación, de forma que
   quede en `/etc/hpp/backup-db-password` (modo `0600`, dueño `root`). Ansible no la ve.
6. Ejecute el playbook (`infra/ansible/playbooks/site.yml`) para instalar scripts, unidades y
   temporizadores.

## 4. Operación

- Estado de los temporizadores: `systemctl list-timers 'hpp-backup-*'`
- Último resultado de un trabajo: `journalctl -u hpp-backup@full.service -n 50 --no-pager`
- Respaldo manual (después de una conmutación o de un fallo): `sudo systemctl start hpp-backup@full.service`
- Simular la retención sin borrar: `sudo /opt/hpp/infra/backup/retention.sh <carpeta> --simular`
- Tras una **conmutación** del grupo, la nueva primaria no tiene el historial de respaldos de la
  anterior: AL-07 puede avisar hasta el siguiente completo; lance uno a mano.

## 5. Qué valida el DBA antes de producción

- [ ] El modelo de recuperación es `FULL` y existe un completo previo.
- [ ] `backup-full.sql` y `backup-log.sql` corren en `qas` y dejan archivos `.bak` y `.trn` en
      `<carpeta>/full` y `<carpeta>/log`.
- [ ] En la secundaria (si la hay en `qas`) ambos terminan con "no es la primaria" y sin error.
- [ ] `backup-check.sql` falla a propósito si se detienen los respaldos más de 2 h (probar en `qas`).
- [ ] Un respaldo cifrado se restaura en un servidor **distinto** usando solo el certificado
      custodiado (`infra/dr/README.md`).
- [ ] La copia de la carpeta de respaldos fuera del servidor funciona y alarma si falla (AL-16).
- [ ] `retention.sh --simular` no borra nada que no deba.
