-- Respaldo COMPLETO diario de la base de HPP.
--
-- Corre en cada replica de SQL Server (la unidad de systemd `hpp-backup@full`), pero solo respalda
-- donde la base es la REPLICA PRIMARIA: en la secundaria termina sin hacer nada y sin error.
-- Si la base no esta en un grupo de disponibilidad (qas), respalda siempre.
--
-- Cada respaldo sale: comprimido, con suma de verificacion, cifrado con el certificado HppBackupCert
-- (AES-256) y verificado con RESTORE VERIFYONLY al terminar. Cualquier error termina el trabajo con
-- codigo distinto de cero (sqlcmd -b), que es lo que vigila AL-07.
--
-- Variables de sqlcmd (se pasan con -v):
--   Database  nombre de la base de HPP
--   Folder    carpeta de respaldos (sin barra final); aqui se usa la subcarpeta /full
--
-- La retencion (35 dias diarios y 12 mensuales) la aplica retention.sh despues de este trabajo.
--
-- @author Jorge Vidal Orozco
-- @version 1.0.0

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

-- NULL = la base no esta en un grupo de disponibilidad (qas): se respalda. 0 = secundaria: no.
IF ISNULL(sys.fn_hadr_is_primary_replica(N'$(Database)'), 1) = 0
BEGIN
    PRINT 'Esta replica no es la primaria de $(Database): no se respalda aqui.';
    RETURN;
END

DECLARE @sello varchar(15) = FORMAT(SYSUTCDATETIME(), 'yyyyMMdd_HHmmss');
DECLARE @archivo nvarchar(512) = N'$(Folder)/full/$(Database)_FULL_' + @sello + N'.bak';
DECLARE @nombre nvarchar(128) = N'HPP full ' + @sello;

BACKUP DATABASE [$(Database)]
    TO DISK = @archivo
    WITH COMPRESSION, CHECKSUM, INIT, STATS = 10, NAME = @nombre,
         ENCRYPTION (ALGORITHM = AES_256, SERVER CERTIFICATE = [HppBackupCert]);

-- Verifica que el archivo se pueda leer y que las sumas coincidan.
RESTORE VERIFYONLY FROM DISK = @archivo WITH CHECKSUM;

PRINT 'Respaldo completo verificado: ' + @archivo;
GO
