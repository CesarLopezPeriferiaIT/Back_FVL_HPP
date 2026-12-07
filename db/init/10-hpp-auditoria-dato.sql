-- Auditoria de cambios de datos criticos de la atencion HPP (UoW-HU-02, E-07).
--
-- Cada fila es un cambio del valor de un dato critico (fecha de nacimiento, peso): que campo, el
-- valor anterior, el valor nuevo, cuando ocurrio en el telefono (con su desplazamiento horario),
-- quien lo hizo (del token) y cuando lo recibio el servidor (hora del servidor, no del telefono).
--
-- La tabla solo se agrega: el rol hpp_app recibe SELECT e INSERT y nunca UPDATE ni DELETE, de modo
-- que ni el servicio ni un error suyo pueden alterar el historial. La tabla compartida
-- dbo.mat_auditoria no se usa porque no guarda valores anterior y nuevo.
--
-- Los permisos viven en este archivo (y no en 09-hpp-roles.sql) porque 09 se aplica antes de que la
-- tabla exista. El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- HPP | HPP HU-02 · E-07 CA-E07.1/2/6
-- Cambio de un dato critico de la atencion: valor anterior y nuevo, actor y horas.
IF OBJECT_ID(N'dbo.mat_hpp_auditoria_dato', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_hpp_auditoria_dato] (
        [id] uniqueidentifier NOT NULL,
        [visita_id] uniqueidentifier NOT NULL,
        [evento_id] uniqueidentifier NOT NULL,
        [usuario_id] uniqueidentifier NOT NULL,
        [campo] varchar(40) NOT NULL,
        [valor_anterior] varchar(40) NULL,
        [valor_nuevo] varchar(40) NULL,
        [ocurrido_en] datetimeoffset(3) NOT NULL,
        [recibido_en] datetime2(3) NOT NULL CONSTRAINT [DF_mat_hpp_auditoria_dato_recibido_en] DEFAULT (sysutcdatetime()),
        CONSTRAINT [PK_mat_hpp_auditoria_dato] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FK_mat_hpp_auditoria_dato_1] FOREIGN KEY ([visita_id]) REFERENCES [dbo].[mat_visita] ([id]),
        CONSTRAINT [FK_mat_hpp_auditoria_dato_2] FOREIGN KEY ([evento_id], [visita_id]) REFERENCES [dbo].[mat_evento] ([id], [visita_id]),
        CONSTRAINT [FK_mat_hpp_auditoria_dato_3] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_hpp_auditoria_dato_1] CHECK (campo IN ('NACIMIENTO_FECHA', 'PESO_KG')),
        CONSTRAINT [CK_mat_hpp_auditoria_dato_2] CHECK (valor_anterior IS NULL OR valor_nuevo IS NULL OR valor_anterior <> valor_nuevo),
        CONSTRAINT [CK_mat_hpp_auditoria_dato_3] CHECK (valor_anterior IS NOT NULL OR valor_nuevo IS NOT NULL)
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_hpp_auditoria_dato_1' AND object_id = OBJECT_ID(N'dbo.mat_hpp_auditoria_dato'))
    CREATE NONCLUSTERED INDEX [IX_mat_hpp_auditoria_dato_1] ON [dbo].[mat_hpp_auditoria_dato] ([visita_id], [ocurrido_en]);
GO

-- Permisos del servicio: solo leer y agregar.
GRANT SELECT, INSERT ON dbo.mat_hpp_auditoria_dato TO hpp_app;
DENY UPDATE ON dbo.mat_hpp_auditoria_dato TO hpp_app;
DENY DELETE ON dbo.mat_hpp_auditoria_dato TO hpp_app;
GO
