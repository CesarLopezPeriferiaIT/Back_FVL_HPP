-- Inicio de sesion de respaldo con privilegio minimo (RNF-14).
--
-- El trabajo de respaldo NO usa el inicio de sesion del servicio ni uno administrador: usa
-- `hpp_backup`, que solo puede respaldar la base de HPP, usar el certificado de cifrado y leer el
-- historial de respaldos para las alarmas AL-07 y AL-08.
--
-- La contrasena se lee de la variable de entorno HPP_BACKUP_PASSWORD (no se escribe aqui). El
-- trabajo la lee despues de un archivo 0600 que crea el gestor de secretos (ver el rol de Ansible
-- `backup_jobs`, variable hpp_backup_password_file).
--
-- Variables de sqlcmd: Database (nombre de la base de HPP; se pasa con -v Database=...).
--
-- Idempotente. Se ejecuta en cada replica del grupo (los inicios de sesion no viajan con el grupo).
--
-- @author Jorge Vidal Orozco
-- @version 1.0.0

USE master;
GO

IF SUSER_ID(N'hpp_backup') IS NULL
    CREATE LOGIN hpp_backup WITH PASSWORD = N'$(HPP_BACKUP_PASSWORD)', CHECK_POLICY = ON, DEFAULT_DATABASE = master;
GO

IF DATABASE_PRINCIPAL_ID(N'hpp_backup') IS NULL
    CREATE USER hpp_backup FOR LOGIN hpp_backup;
GO

-- Usar el certificado de cifrado de respaldos.
GRANT VIEW DEFINITION ON CERTIFICATE::HppBackupCert TO hpp_backup;
GO

USE [$(Database)];
GO

IF DATABASE_PRINCIPAL_ID(N'hpp_backup') IS NULL
    CREATE USER hpp_backup FOR LOGIN hpp_backup;
GO

ALTER ROLE db_backupoperator ADD MEMBER hpp_backup;
GO

USE msdb;
GO

IF DATABASE_PRINCIPAL_ID(N'hpp_backup') IS NULL
    CREATE USER hpp_backup FOR LOGIN hpp_backup;
GO

-- Solo lectura del historial de respaldos.
GRANT SELECT ON dbo.backupset TO hpp_backup;
GRANT SELECT ON dbo.backupmediafamily TO hpp_backup;
GO
