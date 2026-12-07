-- Pasos A-B-C y medicamentos de la atencion HPP (UoW-HU-14, P-08; contrato v6).
--
-- Cada fila de mat_actuacion es un evento ACTUACION: la persona marco «Hecho» en un paso del protocolo
-- de estadio (via aerea, oximetria y ventilacion, accesos venosos, bolo de cristaloides, paraclinicos,
-- masaje uterino) o administro un medicamento (oxitocina, metilergonovina, misoprostol, acido
-- tranexamico). La hora es la del evento. `dominio` es siempre HPP_AB_CDE y `codigo` es el del catalogo
-- compartido (mat_opcion). `realizada` es 1 en un registro y 0 en la anulacion de uno equivocado, que
-- apunta a este con `corrige_evento_id` y el motivo fijo ERROR_DE_REGISTRO (CK_mat_evento_1,
-- FK_mat_evento_5 y UX_mat_evento_1 ya garantizan misma visita, misma clase y una sola correccion).
-- `via` solo la lleva el misoprostol (SUBLINGUAL o INTRARRECTAL, V-38 supuesto) y `dosis_ordinal` solo
-- los medicamentos (numero de la administracion). `dosis`, `unidad` y `detalle` quedan vacios: la dosis
-- es la del protocolo y se muestra, no se digita ni se guarda (D14-05). No viaja ningun dato de la
-- paciente. Ninguna fila se edita ni se borra.
--
-- La tabla ya existe en el esquema general (General_creacion_base_datos.sql) pero no en 07. Este
-- script la crea si falta (misma definicion; la clave foranea a mat_opcion solo si esa tabla existe,
-- porque la crea el esquema general y no este servicio), agrega a mat_opcion las doce filas del dominio
-- HPP_AB_CDE que falten (las mismas de General_catalogos_iniciales.sql; si la tabla no existe no hace
-- nada) y da permisos de solo agregar al rol hpp_app. No cambia ninguna restriccion del esquema
-- compartido: `ACTUACION` ya esta en CK_mat_evento_2 y no exige version de parametros.
-- El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- AP · CPN · HPP | CPN C16/C22–C50/C59 · HPP HU-14/20/21 · AP HU-10/11
-- Intervención, dosis, procedimiento, educación o paso efectuado, una fila por ocurrencia.
IF OBJECT_ID(N'dbo.mat_actuacion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_actuacion] (
        [evento_id] uniqueidentifier NOT NULL,
        [clase] varchar(40) NOT NULL CONSTRAINT [DF_mat_actuacion_clase] DEFAULT ('ACTUACION'),
        [dominio] varchar(40) NOT NULL,
        [codigo] varchar(40) NOT NULL,
        [realizada] bit NOT NULL,
        [dosis] decimal(12,3) NULL,
        [unidad] nvarchar(30) NULL,
        [via] nvarchar(40) NULL,
        [detalle] nvarchar(500) NULL,
        [app] char(3) NOT NULL,
        [dosis_ordinal] smallint NULL,
        CONSTRAINT [PK_mat_actuacion] PRIMARY KEY CLUSTERED ([evento_id]),
        CONSTRAINT [FK_mat_actuacion_1] FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase]),
        CONSTRAINT [FK_mat_actuacion_3] FOREIGN KEY ([evento_id], [app]) REFERENCES [dbo].[mat_evento] ([id], [app]),
        CONSTRAINT [CK_mat_actuacion_1] CHECK (clase = 'ACTUACION'),
        CONSTRAINT [CK_mat_actuacion_2] CHECK (dosis > 0),
        CONSTRAINT [CK_mat_actuacion_3] CHECK ((dosis IS NULL AND unidad IS NULL) OR (dosis IS NOT NULL AND unidad IS NOT NULL AND realizada = 1)),
        CONSTRAINT [CK_mat_actuacion_4] CHECK ((dominio = 'AP_EMERGENCIA' AND app IN ('AP')) OR (dominio = 'AP_LATENTE' AND app IN ('AP')) OR (dominio = 'AP_PARTO' AND app IN ('AP')) OR (dominio = 'REANIMACION_FETAL' AND app IN ('AP', 'CPN')) OR (dominio = 'AP_EGRESO' AND app IN ('AP')) OR (dominio = 'HPP_AB_CDE' AND app IN ('HPP')) OR (dominio = 'HPP_SEGUNDA_LINEA' AND app IN ('HPP')) OR (dominio = 'HPP_AVANZADO' AND app IN ('HPP')) OR (dominio = 'CPN_TRATAMIENTO' AND app IN ('CPN')) OR (dominio = 'CPN_EDUCACION' AND app IN ('CPN'))),
        CONSTRAINT [CK_mat_actuacion_5] CHECK (dosis_ordinal > 0)
    );
END;
GO

-- El catalogo compartido se referencia solo si existe (lo crea el esquema general).
IF OBJECT_ID(N'dbo.mat_opcion', N'U') IS NOT NULL
BEGIN
    -- Filas del dominio HPP_AB_CDE: las mismas de General_catalogos_iniciales.sql, solo las que falten.
    INSERT INTO dbo.mat_opcion (dominio, codigo, etiqueta, fuente)
    SELECT v.dominio, v.codigo, v.etiqueta, v.fuente
    FROM (VALUES
        (N'HPP_AB_CDE', N'VIA_AEREA_PERMEABLE', N'Via aérea permeable', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'OXIMETRIA_Y_VENTILACION', N'Oximetría y ventilación', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'ACCESOS_VENOSOS', N'Accesos venosos', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'BOLO_DE_CRISTALOIDES', N'Bolo de cristaloides', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'OXITOCINA', N'Oxitocina', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'METILERGONOVINA', N'Metilergonovina', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'MISOPROSTOL', N'Misoprostol', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'ACIDO_TRANEXAMICO', N'Ácido tranexámico', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'SOLICITUD_DE_PARACLINICOS', N'Solicitud de paraclínicos', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'MASAJE_UTERINO', N'Masaje uterino', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'DIAGNOSTICO_4T', N'Diagnóstico diferencial 4T', N'HPP HU-14/15 P08-E01–E13'),
        (N'HPP_AB_CDE', N'EVITAR_HIPOTERMIA', N'Evitar hipotermia', N'HPP HU-14/15 P08-E01–E13')
    ) AS v (dominio, codigo, etiqueta, fuente)
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.mat_opcion AS o WITH (UPDLOCK, HOLDLOCK)
        WHERE o.dominio = v.dominio AND o.codigo = v.codigo
    );
END;
GO

IF OBJECT_ID(N'dbo.mat_opcion', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_mat_actuacion_2' AND parent_object_id = OBJECT_ID(N'dbo.mat_actuacion'))
    ALTER TABLE [dbo].[mat_actuacion] ADD CONSTRAINT [FK_mat_actuacion_2]
        FOREIGN KEY ([dominio], [codigo]) REFERENCES [dbo].[mat_opcion] ([dominio], [codigo]);
GO

-- Permisos del servicio: solo leer y agregar. Un registro de actuacion nunca se edita ni se borra.
GRANT SELECT, INSERT ON dbo.mat_actuacion TO hpp_app;
DENY UPDATE ON dbo.mat_actuacion TO hpp_app;
DENY DELETE ON dbo.mat_actuacion TO hpp_app;
GO
