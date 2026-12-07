-- Respaldo del REGISTRO DE TRANSACCIONES de la base de HPP, cada hora (RPO de 4 h).
--
-- Igual que el completo: solo respalda donde la base es la replica primaria; comprimido, con suma
-- de verificacion, cifrado con HppBackupCert y verificado. Requiere que la base use el modelo de
-- recuperacion COMPLETO y que exista al menos un respaldo completo anterior; si no, falla a
-- proposito (el error llega a AL-08).
--
-- Variables de sqlcmd: Database, Folder (subcarpeta /log).
--
-- @author Jorge Vidal Orozco
-- @version 1.0.0

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

IF ISNULL(sys.fn_hadr_is_primary_replica(N'$(Database)'), 1) = 0
BEGIN
    PRINT 'Esta replica no es la primaria de $(Database): no se respalda el registro aqui.';
    RETURN;
END

IF (SELECT recovery_model_desc FROM sys.databases WHERE name = N'$(Database)') <> N'FULL'
BEGIN
    RAISERROR(N'La base $(Database) no usa el modelo de recuperacion COMPLETO: no hay respaldo del registro.', 16, 1);
    RETURN;
END

DECLARE @sello varchar(15) = FORMAT(SYSUTCDATETIME(), 'yyyyMMdd_HHmmss');
DECLARE @archivo nvarchar(512) = N'$(Folder)/log/$(Database)_LOG_' + @sello + N'.trn';
DECLARE @nombre nvarchar(128) = N'HPP log ' + @sello;

BACKUP LOG [$(Database)]
    TO DISK = @archivo
    WITH COMPRESSION, CHECKSUM, INIT, NAME = @nombre,
         ENCRYPTION (ALGORITHM = AES_256, SERVER CERTIFICATE = [HppBackupCert]);

RESTORE VERIFYONLY FROM DISK = @archivo WITH CHECKSUM;

PRINT 'Respaldo del registro verificado: ' + @archivo;
GO
