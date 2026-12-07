-- Medicion clinica de la atencion HPP (UoW-HU-03, E-08).
--
-- Cada fila es una medicion confirmada en P-03/P-04: los datos que la persona digito. El indice de
-- shock, el resultado, el criterio y el estadio NO se guardan: se recalculan con las reglas de la
-- version `version_reglas`, que es la que uso el telefono al confirmar (CA-E08.4). La version de
-- reglas viaja aqui y no en mat_evento.parametro_version_id porque esa columna apunta al catalogo
-- mat_parametro_version, que todavia no se publica (HU-24).
--
-- La tabla ya existe en el esquema general (General_creacion_base_datos.sql) pero no en 07. Este
-- script la crea si falta (misma definicion), agrega las dos columnas que el contrato necesita
-- (`hemoglobina_estado`, `version_reglas`), los techos absolutos de captura (D3-12) y los permisos.
-- La frecuencia respiratoria (`fr`) no se captura en esta unidad y queda vacia.
--
-- Los permisos viven en este archivo (y no en 09-hpp-roles.sql) porque 09 se aplica antes de que la
-- tabla exista. El rol hpp_app recibe SELECT e INSERT y nunca UPDATE ni DELETE: una medicion nunca
-- se edita ni se borra (I-M1). El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- HPP | HPP HU-03/06 · P-03/P-04/P-13
-- Medicion confirmada de sangrado, signos y estado clinico.
IF OBJECT_ID(N'dbo.mat_hpp_medicion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_hpp_medicion] (
        [evento_id] uniqueidentifier NOT NULL,
        [clase] varchar(40) NOT NULL CONSTRAINT [DF_mat_hpp_medicion_clase] DEFAULT ('HPP_MEDICION'),
        [sangrado_ml] int NOT NULL,
        [metodo] varchar(40) NULL,
        [tiempo_sangrado] varchar(40) NOT NULL,
        [tono_anormal] bit NULL,
        [tas] smallint NOT NULL,
        [tad] smallint NOT NULL,
        [fc] smallint NOT NULL,
        [fr] smallint NULL,
        [temperatura] decimal(5,2) NULL,
        [sensorio] varchar(40) NULL,
        [perfusion] varchar(40) NULL,
        [llenado_capilar] varchar(40) NULL,
        [hemoglobina_g_dl] decimal(6,2) NULL,
        [colapso_coagulopatia] bit NULL,
        [visita_id] uniqueidentifier NOT NULL,
        CONSTRAINT [PK_mat_hpp_medicion] PRIMARY KEY CLUSTERED ([evento_id]),
        CONSTRAINT [UQ_mat_hpp_medicion_1] UNIQUE NONCLUSTERED ([evento_id], [visita_id]),
        CONSTRAINT [FK_mat_hpp_medicion_1] FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase]),
        CONSTRAINT [FK_mat_hpp_medicion_2] FOREIGN KEY ([evento_id], [visita_id]) REFERENCES [dbo].[mat_evento] ([id], [visita_id]),
        CONSTRAINT [CK_mat_hpp_medicion_1] CHECK (clase = 'HPP_MEDICION'),
        CONSTRAINT [CK_mat_hpp_medicion_2] CHECK (metodo IN ('BOLSA_GRADUADA', 'PESO_COMPRESAS', 'ESTIMACION_VISUAL')),
        CONSTRAINT [CK_mat_hpp_medicion_3] CHECK (tiempo_sangrado IN ('MENOS_DE_2H', 'DOS_HORAS_O_MAS')),
        CONSTRAINT [CK_mat_hpp_medicion_4] CHECK (sensorio IN ('NORMAL', 'AGITADA', 'CONFUSA', 'LETARGICA_SIN_RESPUESTA')),
        CONSTRAINT [CK_mat_hpp_medicion_5] CHECK (perfusion IN ('NORMAL', 'PALIDA_SUDOROSA', 'CIANOTICA')),
        CONSTRAINT [CK_mat_hpp_medicion_6] CHECK (llenado_capilar IN ('HASTA_3_SEG', 'MAS_DE_3_SEG')),
        CONSTRAINT [CK_mat_hpp_medicion_7] CHECK (tas > 0),
        CONSTRAINT [CK_mat_hpp_medicion_8] CHECK (tad > 0),
        CONSTRAINT [CK_mat_hpp_medicion_9] CHECK (fc > 0),
        CONSTRAINT [CK_mat_hpp_medicion_10] CHECK (fr > 0),
        CONSTRAINT [CK_mat_hpp_medicion_11] CHECK (hemoglobina_g_dl > 0),
        CONSTRAINT [CK_mat_hpp_medicion_12] CHECK (sangrado_ml >= 0),
        CONSTRAINT [CK_mat_hpp_medicion_13] CHECK (tas > tad)
    );
END;
GO

-- Estado de la hemoglobina (casillas «menor de 10» / «no disponible») y version de reglas usada.
IF COL_LENGTH(N'dbo.mat_hpp_medicion', N'hemoglobina_estado') IS NULL
    ALTER TABLE [dbo].[mat_hpp_medicion] ADD [hemoglobina_estado] varchar(40) NULL;
GO

IF COL_LENGTH(N'dbo.mat_hpp_medicion', N'version_reglas') IS NULL
    ALTER TABLE [dbo].[mat_hpp_medicion] ADD [version_reglas] varchar(60) NULL;
GO

-- Restricciones nuevas (en lotes aparte para que las columnas ya existan al compilarlas): la
-- version de reglas es obligatoria y no vacia en las filas nuevas; techos absolutos de captura.
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_mat_hpp_medicion_14' AND parent_object_id = OBJECT_ID(N'dbo.mat_hpp_medicion'))
    ALTER TABLE [dbo].[mat_hpp_medicion] WITH CHECK ADD CONSTRAINT [CK_mat_hpp_medicion_14] CHECK (hemoglobina_estado IN ('MENOR_DE_10', 'NO_DISPONIBLE'));
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_mat_hpp_medicion_15' AND parent_object_id = OBJECT_ID(N'dbo.mat_hpp_medicion'))
    ALTER TABLE [dbo].[mat_hpp_medicion] WITH CHECK ADD CONSTRAINT [CK_mat_hpp_medicion_15] CHECK (version_reglas IS NULL OR LEN(version_reglas) > 0);
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_mat_hpp_medicion_16' AND parent_object_id = OBJECT_ID(N'dbo.mat_hpp_medicion'))
    ALTER TABLE [dbo].[mat_hpp_medicion] WITH CHECK ADD CONSTRAINT [CK_mat_hpp_medicion_16] CHECK (
        sangrado_ml <= 10000 AND tas <= 300 AND tad <= 300 AND fc <= 300
        AND (temperatura IS NULL OR temperatura BETWEEN 25.0 AND 45.0)
        AND (hemoglobina_g_dl IS NULL OR hemoglobina_g_dl BETWEEN 1.0 AND 30.0));
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_hpp_medicion_1' AND object_id = OBJECT_ID(N'dbo.mat_hpp_medicion'))
    CREATE NONCLUSTERED INDEX [IX_mat_hpp_medicion_1] ON [dbo].[mat_hpp_medicion] ([visita_id]);
GO

-- Permisos del servicio: solo leer y agregar. Una medicion nunca se edita ni se borra.
GRANT SELECT, INSERT ON dbo.mat_hpp_medicion TO hpp_app;
DENY UPDATE ON dbo.mat_hpp_medicion TO hpp_app;
DENY DELETE ON dbo.mat_hpp_medicion TO hpp_app;
GO
