-- Registro de los scripts de esquema aplicados.
--
-- scripts/apply-schema.ts inserta una fila por cada script de db/init que aplica, con la huella
-- SHA-256 de su contenido, y omite los que ya estan registrados con la misma huella. Asi queda
-- constancia de que version del esquema tiene cada base y quien la aplico.
--
-- Si un script cambia (otra huella) se vuelve a aplicar: todos los scripts de db/init son
-- idempotentes. La tabla no se borra nunca; la reversa de un cambio es un script nuevo.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF OBJECT_ID(N'dbo.schema_version', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.schema_version (
        id          INT IDENTITY(1,1) NOT NULL,
        script      VARCHAR(200)      NOT NULL,
        huella      CHAR(64)          NOT NULL,
        aplicado_en DATETIME2(3)      NOT NULL CONSTRAINT DF_schema_version_aplicado_en DEFAULT (SYSUTCDATETIME()),
        aplicado_por SYSNAME          NOT NULL CONSTRAINT DF_schema_version_aplicado_por DEFAULT (SUSER_SNAME()),
        CONSTRAINT PK_schema_version PRIMARY KEY CLUSTERED (id),
        CONSTRAINT CK_schema_version_huella CHECK (huella NOT LIKE '%[^0-9a-f]%')
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_schema_version_script' AND object_id = OBJECT_ID(N'dbo.schema_version'))
    CREATE NONCLUSTERED INDEX IX_schema_version_script ON dbo.schema_version (script, aplicado_en DESC);
GO
