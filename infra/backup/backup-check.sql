-- Comprobacion de que los respaldos se estan haciendo (fuente de AL-07 y AL-08).
--
-- Corre cada 15 minutos (unidad `hpp-backup@check`). Termina con ERROR (y codigo distinto de cero)
-- si en la replica primaria:
--   * el ultimo respaldo completo tiene mas de 26 horas  -> AL-07
--   * el ultimo respaldo del registro tiene mas de 2 horas -> AL-08
-- En la secundaria no comprueba nada. Tras una conmutacion, la nueva primaria no tiene el historial
-- de respaldos de la anterior: AL-07 puede avisar hasta el siguiente respaldo completo; ejecute
-- uno a mano (ver docs/runbooks/restauracion.md, seccion de conmutacion).
--
-- Variables de sqlcmd: Database.
--
-- @author Jorge Vidal Orozco
-- @version 1.0.0

SET NOCOUNT ON;
GO

IF ISNULL(sys.fn_hadr_is_primary_replica(N'$(Database)'), 1) = 0
BEGIN
    PRINT 'Replica secundaria: sin comprobacion de respaldos.';
    RETURN;
END

DECLARE @ultimo_full datetime2 = (
    SELECT MAX(backup_finish_date) FROM msdb.dbo.backupset
    WHERE database_name = N'$(Database)' AND type = 'D' AND is_copy_only = 0);
DECLARE @ultimo_log datetime2 = (
    SELECT MAX(backup_finish_date) FROM msdb.dbo.backupset
    WHERE database_name = N'$(Database)' AND type = 'L');

IF @ultimo_full IS NULL OR DATEDIFF(HOUR, @ultimo_full, SYSDATETIME()) > 26
    RAISERROR(N'AL-07: el respaldo completo de $(Database) tiene mas de 26 horas o no existe.', 16, 1);

IF @ultimo_log IS NULL OR DATEDIFF(MINUTE, @ultimo_log, SYSDATETIME()) > 120
    RAISERROR(N'AL-08: el respaldo del registro de $(Database) tiene mas de 2 horas o no existe.', 16, 1);

PRINT 'Respaldos al dia.';
GO
