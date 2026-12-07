-- Activacion del equipo de la atencion HPP (UoW-HU-11, P-07; contrato v4).
--
-- Cada fila de mat_hpp_activacion es un evento HPP_ACTIVACION: si el equipo ya definio al lider y
-- las posiciones («Hecho» de P-07; la hora es la del evento) y, cuando se escribio, el texto del
-- lider, que vive en la fila `LIDER` de mat_hpp_equipo (`identificacion_local`, texto libre con el
-- nombre o el rol; la app lo limita a 40 caracteres, V-36). El primer evento no corrige a otro; cada
-- cambio posterior es un evento nuevo que corrige al anterior de la cadena (FK_mat_evento_5).
-- `decision_id` y `cronometro_en` quedan vacios: los llenan HU-12 y las historias de decision.
--
-- Las dos tablas ya existen en el esquema general (General_creacion_base_datos.sql) pero no en 07.
-- Este script las crea si faltan (misma definicion; la clave foranea a mat_hpp_decision solo si esa
-- tabla existe) y hace tres cambios al esquema compartido que la base real debe aplicar igual:
--   1. CK_mat_evento_10 deja de exigir `parametro_version_id` a HPP_ACTIVACION: el catalogo de
--      versiones (mat_parametro_version) todavia no se publica (HU-24) y su clave foranea rechazaria
--      cualquier valor. HPP_DECISION y las clases de AP y CPN siguen exigiendolo.
--   2. CK_mat_hpp_auditoria_dato_1 admite el campo `LIDER` (E-07: cambio del lider).
--   3. Permisos: el rol hpp_app recibe SELECT e INSERT y nunca UPDATE ni DELETE en las dos tablas.
-- El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- HPP | HPP HU-11/12 · P-07 V-14/V-17/V-35
-- Confirmacion de manejo inicial y ancla del cronometro.
IF OBJECT_ID(N'dbo.mat_hpp_activacion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_hpp_activacion] (
        [evento_id] uniqueidentifier NOT NULL,
        [clase] varchar(40) NOT NULL CONSTRAINT [DF_mat_hpp_activacion_clase] DEFAULT ('HPP_ACTIVACION'),
        [decision_id] uniqueidentifier NULL,
        [equipo_definido] bit NULL,
        [cronometro_en] datetimeoffset(3) NULL,
        [visita_id] uniqueidentifier NOT NULL,
        CONSTRAINT [PK_mat_hpp_activacion] PRIMARY KEY CLUSTERED ([evento_id]),
        CONSTRAINT [FK_mat_hpp_activacion_1] FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase]),
        CONSTRAINT [FK_mat_hpp_activacion_2] FOREIGN KEY ([evento_id], [visita_id]) REFERENCES [dbo].[mat_evento] ([id], [visita_id]),
        CONSTRAINT [CK_mat_hpp_activacion_1] CHECK (clase = 'HPP_ACTIVACION')
    );
END;
GO

-- La referencia a la decision se agrega solo si la tabla de decisiones existe (la crean sus historias).
IF OBJECT_ID(N'dbo.mat_hpp_decision', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_mat_hpp_activacion_3' AND parent_object_id = OBJECT_ID(N'dbo.mat_hpp_activacion'))
    ALTER TABLE [dbo].[mat_hpp_activacion] ADD CONSTRAINT [FK_mat_hpp_activacion_3]
        FOREIGN KEY ([decision_id], [visita_id]) REFERENCES [dbo].[mat_hpp_decision] ([evento_id], [visita_id]);
GO

-- HPP | HPP HU-11 · P-07 V-14/V-36
-- Una fila por posicion en una activacion (HU-11 solo escribe la del lider).
IF OBJECT_ID(N'dbo.mat_hpp_equipo', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_hpp_equipo] (
        [activacion_id] uniqueidentifier NOT NULL,
        [posicion] varchar(40) NOT NULL,
        [usuario_id] uniqueidentifier NULL,
        [identificacion_local] nvarchar(120) NULL,
        [asignada_en] datetimeoffset(3) NULL,
        CONSTRAINT [PK_mat_hpp_equipo] PRIMARY KEY CLUSTERED ([activacion_id], [posicion]),
        CONSTRAINT [FK_mat_hpp_equipo_1] FOREIGN KEY ([activacion_id]) REFERENCES [dbo].[mat_hpp_activacion] ([evento_id]),
        CONSTRAINT [FK_mat_hpp_equipo_2] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_hpp_equipo_1] CHECK (posicion IN ('LIDER', 'CABEZA', 'BRAZOS', 'UTERO_FUENTE', 'CIRCULANTE')),
        CONSTRAINT [CK_mat_hpp_equipo_2] CHECK ((usuario_id IS NULL AND identificacion_local IS NOT NULL) OR (usuario_id IS NOT NULL AND identificacion_local IS NULL))
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_hpp_activacion_1' AND object_id = OBJECT_ID(N'dbo.mat_hpp_activacion'))
    CREATE NONCLUSTERED INDEX [IX_mat_hpp_activacion_1] ON [dbo].[mat_hpp_activacion] ([visita_id]);
GO

-- 1. Sin catalogo de versiones no hay version que exigir a la activacion.
IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_mat_evento_10' AND parent_object_id = OBJECT_ID(N'dbo.mat_evento')
      AND definition LIKE N'%HPP_ACTIVACION%')
BEGIN
    ALTER TABLE [dbo].[mat_evento] DROP CONSTRAINT [CK_mat_evento_10];
    ALTER TABLE [dbo].[mat_evento] WITH CHECK ADD CONSTRAINT [CK_mat_evento_10]
        CHECK (clase NOT IN ('AP_ELEG', 'AP_CLASIF', 'AP_ANTICONCEP', 'CPN_DATACION', 'CPN_RIESGO', 'HPP_DECISION') OR parametro_version_id IS NOT NULL);
END;
GO

-- 2. El cambio del lider tambien se audita (E-07).
IF OBJECT_ID(N'dbo.mat_hpp_auditoria_dato', N'U') IS NOT NULL
   AND EXISTS (
        SELECT 1 FROM sys.check_constraints
        WHERE name = N'CK_mat_hpp_auditoria_dato_1' AND parent_object_id = OBJECT_ID(N'dbo.mat_hpp_auditoria_dato')
          AND definition NOT LIKE N'%LIDER%')
BEGIN
    ALTER TABLE [dbo].[mat_hpp_auditoria_dato] DROP CONSTRAINT [CK_mat_hpp_auditoria_dato_1];
    ALTER TABLE [dbo].[mat_hpp_auditoria_dato] WITH CHECK ADD CONSTRAINT [CK_mat_hpp_auditoria_dato_1]
        CHECK (campo IN ('NACIMIENTO_FECHA', 'PESO_KG', 'LIDER'));
END;
GO

-- 3. Permisos del servicio: solo leer y agregar. Un evento de activacion nunca se edita ni se borra.
GRANT SELECT, INSERT ON dbo.mat_hpp_activacion TO hpp_app;
DENY UPDATE ON dbo.mat_hpp_activacion TO hpp_app;
DENY DELETE ON dbo.mat_hpp_activacion TO hpp_app;
GRANT SELECT, INSERT ON dbo.mat_hpp_equipo TO hpp_app;
DENY UPDATE ON dbo.mat_hpp_equipo TO hpp_app;
DENY DELETE ON dbo.mat_hpp_equipo TO hpp_app;
GO
