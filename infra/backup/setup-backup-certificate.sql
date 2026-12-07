-- Certificado que cifra los respaldos (RNF de cifrado en reposo de los respaldos).
--
-- Se ejecuta UNA vez por servidor de SQL Server del grupo de disponibilidad, en `master`:
--   - en la primera replica se crea el certificado y se exporta (certificado y llave privada);
--   - en las demas replicas se importa el mismo certificado con CREATE CERTIFICATE ... FROM FILE,
--     para que cualquiera de ellas pueda restaurar y respaldar tras una conmutacion.
--
-- La llave privada exportada es lo unico que permite restaurar un respaldo en otro servidor:
--   * guardela FUERA del servidor de respaldos, en la custodia de la Fundacion;
--   * nunca en este repositorio ni junto a los respaldos.
--
-- Las contrasenas NO se escriben aqui: se leen de variables de entorno (sqlcmd las toma como
-- variables de script):
--   HPP_MASTER_KEY_PASSWORD   contrasena de la llave maestra de `master` (si aun no existe)
--   HPP_CERT_EXPORT_PASSWORD  contrasena que protege la llave privada exportada
--   HPP_CERT_EXPORT_PATH      carpeta del servidor (sin barra final) donde se deja la exportacion
--
-- Uso: ver infra/backup/README.md.
--
-- @author Jorge Vidal Orozco
-- @version 1.0.0

USE master;
GO

IF NOT EXISTS (SELECT 1 FROM sys.symmetric_keys WHERE name = N'##MS_DatabaseMasterKey##')
    CREATE MASTER KEY ENCRYPTION BY PASSWORD = N'$(HPP_MASTER_KEY_PASSWORD)';
GO

IF NOT EXISTS (SELECT 1 FROM sys.certificates WHERE name = N'HppBackupCert')
BEGIN
    CREATE CERTIFICATE HppBackupCert
        WITH SUBJECT = N'HPP - cifrado de respaldos',
             EXPIRY_DATE = '20401231';
    PRINT 'Certificado HppBackupCert creado.';
END
ELSE
    PRINT 'El certificado HppBackupCert ya existe; no se crea otro.';
GO

-- Exportacion para custodia y para las otras replicas. Falla si los archivos ya existen (a proposito:
-- nunca sobrescribe una exportacion anterior).
BACKUP CERTIFICATE HppBackupCert
    TO FILE = N'$(HPP_CERT_EXPORT_PATH)/HppBackupCert.cer'
    WITH PRIVATE KEY (
        FILE = N'$(HPP_CERT_EXPORT_PATH)/HppBackupCert.pvk',
        ENCRYPTION BY PASSWORD = N'$(HPP_CERT_EXPORT_PASSWORD)'
    );
GO

PRINT 'Exportado. Lleve los archivos .cer y .pvk a la custodia de la Fundacion y borrelos del servidor.';
GO
