-- Esquema del nucleo de la atencion HPP sobre SQL Server (tramo E-03 de UoW-HU-01).
--
-- Subconjunto de General_creacion_base_datos.sql: las tablas que necesita el PUT de
-- sincronizacion de la atencion (episodio, visita, evento, estado de visita, inicio HPP y recibo de
-- sincronizacion) mas las tablas a las que apuntan por clave foranea (institucion, paciente,
-- gestacion, version de parametros y version de contenido). Las definiciones se copian sin cambios
-- de ese script; aqui solo se envuelven para que sean idempotentes.
--
-- Este archivo no define el nombre de la base: se aplica sobre la base que configura DB_DATABASE.
-- Requiere que existan las tablas dbo.usuario y dbo.catalogo_municipio (scripts 01 y 02 de Back_FVL_Login).
--
-- IMPORTANTE: General_creacion_base_datos.sql es una creacion inicial y se detiene si encuentra
-- alguna de estas tablas. Una base que ya recibio este archivo no debe recibir ese script completo;
-- el administrador debe aplicar solo lo que le falte.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- AP · CPN · HPP | AP HU-33 · CPN C17/C63 · HPP HU-01/13/19
-- Institución que atiende, apoya o recibe una remisión.
IF OBJECT_ID(N'dbo.mat_institucion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_institucion] (
        [id] int IDENTITY(1,1) NOT NULL,
        [codigo] varchar(40) NOT NULL,
        [nombre] nvarchar(200) NOT NULL,
        [municipio_codigo] varchar(5) NULL,
        CONSTRAINT [PK_mat_institucion] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_institucion_1] UNIQUE NONCLUSTERED ([codigo]),
        CONSTRAINT [FK_mat_institucion_1] FOREIGN KEY ([municipio_codigo]) REFERENCES [dbo].[catalogo_municipio] ([codigo])
    );
END;
GO

-- AP · CPN · HPP | CPN C06–C08 CONT-02 · AP HU-02 · HPP HU-02
-- Identidad seudonimizada de paciente con UUID generado por el móvil.
IF OBJECT_ID(N'dbo.mat_paciente', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_paciente] (
        [id] uniqueidentifier NOT NULL,
        [nacimiento_fecha] date NULL,
        [municipio_codigo] varchar(5) NULL,
        [creado_en] datetime2(3) NOT NULL CONSTRAINT [DF_mat_paciente_creado_en] DEFAULT (sysutcdatetime()),
        [version_fila] rowversion NOT NULL,
        CONSTRAINT [PK_mat_paciente] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FK_mat_paciente_1] FOREIGN KEY ([municipio_codigo]) REFERENCES [dbo].[catalogo_municipio] ([codigo])
    );
END;
GO

-- AP · CPN · HPP | CPN C07/C11–C13/C64 · AP HU-02/25 · HPP HU-02/04
-- Episodio longitudinal gestacional, reutilizable con vínculo verificado.
IF OBJECT_ID(N'dbo.mat_gestacion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_gestacion] (
        [id] uniqueidentifier NOT NULL,
        [paciente_id] uniqueidentifier NOT NULL,
        [abierta_en] datetimeoffset(3) NOT NULL,
        [cerrada_en] datetimeoffset(3) NULL,
        [version_fila] rowversion NOT NULL,
        CONSTRAINT [PK_mat_gestacion] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_gestacion_1] UNIQUE NONCLUSTERED ([id], [paciente_id]),
        CONSTRAINT [FK_mat_gestacion_1] FOREIGN KEY ([paciente_id]) REFERENCES [dbo].[mat_paciente] ([id]),
        CONSTRAINT [CK_mat_gestacion_1] CHECK (cerrada_en >= abierta_en)
    );
END;
GO

-- AP · CPN · HPP | AP HU-34 · CPN C67 · HPP HU-24
-- Conjuntos de reglas versionados con aprobación.
IF OBJECT_ID(N'dbo.mat_parametro_version', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_parametro_version] (
        [id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [version] nvarchar(40) NOT NULL,
        [aprobador_id] uniqueidentifier NULL,
        [aprobado_en] datetimeoffset(3) NULL,
        [vigente_desde] datetimeoffset(3) NULL,
        [huella] binary(32) NULL,
        [fuente] nvarchar(350) NOT NULL,
        CONSTRAINT [PK_mat_parametro_version] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_parametro_version_1] UNIQUE NONCLUSTERED ([app], [version]),
        CONSTRAINT [UQ_mat_parametro_version_2] UNIQUE NONCLUSTERED ([id], [app]),
        CONSTRAINT [FK_mat_parametro_version_1] FOREIGN KEY ([aprobador_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_parametro_version_1] CHECK (app IN ('AP', 'CPN', 'HPP')),
        CONSTRAINT [CK_mat_parametro_version_2] CHECK ((aprobador_id IS NULL AND aprobado_en IS NULL AND vigente_desde IS NULL AND huella IS NULL) OR (aprobador_id IS NOT NULL AND aprobado_en IS NOT NULL AND vigente_desde IS NOT NULL AND huella IS NOT NULL AND vigente_desde >= aprobado_en))
    );
END;
GO

-- AP · CPN · HPP | AP HU-PROP-001/004/006/007 · CPN C03/C09/C10/C56/C60 · HPP HU-08/09/23/24
-- Publicación de módulo o recurso con JSON navegable y referencias de activos.
IF OBJECT_ID(N'dbo.mat_contenido_version', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_contenido_version] (
        [id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [modulo] varchar(40) NOT NULL,
        [version] nvarchar(40) NOT NULL,
        [formato] varchar(40) NOT NULL,
        [manifiesto_json] nvarchar(max) NULL,
        [recurso_uri] nvarchar(500) NULL,
        [huella] binary(32) NOT NULL,
        [permite_emergencia] bit NOT NULL CONSTRAINT [DF_mat_contenido_version_permite_emergencia] DEFAULT (0),
        [publicado_en] datetimeoffset(3) NULL,
        [parametro_version_id] uniqueidentifier NULL,
        CONSTRAINT [PK_mat_contenido_version] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_contenido_version_1] UNIQUE NONCLUSTERED ([app], [modulo], [version]),
        CONSTRAINT [UQ_mat_contenido_version_2] UNIQUE NONCLUSTERED ([id], [app]),
        CONSTRAINT [FK_mat_contenido_version_1] FOREIGN KEY ([parametro_version_id], [app]) REFERENCES [dbo].[mat_parametro_version] ([id], [app]),
        CONSTRAINT [CK_mat_contenido_version_1] CHECK (app IN ('AP', 'CPN', 'HPP')),
        CONSTRAINT [CK_mat_contenido_version_2] CHECK (formato IN ('JSON', 'PDF', 'VIDEO', 'IMAGEN', 'TEXTO')),
        CONSTRAINT [CK_mat_contenido_version_3] CHECK (manifiesto_json IS NULL OR ISJSON(manifiesto_json) = 1),
        CONSTRAINT [CK_mat_contenido_version_4] CHECK (manifiesto_json IS NOT NULL OR recurso_uri IS NOT NULL),
        CONSTRAINT [CK_mat_contenido_version_5] CHECK (permite_emergencia = 0 OR app = 'CPN')
    );
END;
GO

-- AP · CPN · HPP | CPN C07/C08/C64 · AP HU-01/02/03/32 · HPP HU-01/02/18
-- Contexto operativo por aplicación con paciente o gestación opcionales durante captura.
IF OBJECT_ID(N'dbo.mat_episodio', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_episodio] (
        [id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [paciente_id] uniqueidentifier NULL,
        [gestacion_id] uniqueidentifier NULL,
        [institucion_id] int NULL,
        [usuario_id] uniqueidentifier NOT NULL,
        [abierto_en] datetimeoffset(3) NOT NULL,
        [cerrado_en] datetimeoffset(3) NULL,
        [version_fila] rowversion NOT NULL,
        CONSTRAINT [PK_mat_episodio] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_episodio_1] UNIQUE NONCLUSTERED ([id], [app]),
        CONSTRAINT [FK_mat_episodio_1] FOREIGN KEY ([paciente_id]) REFERENCES [dbo].[mat_paciente] ([id]),
        CONSTRAINT [FK_mat_episodio_2] FOREIGN KEY ([institucion_id]) REFERENCES [dbo].[mat_institucion] ([id]),
        CONSTRAINT [FK_mat_episodio_3] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [FK_mat_episodio_4] FOREIGN KEY ([gestacion_id], [paciente_id]) REFERENCES [dbo].[mat_gestacion] ([id], [paciente_id]),
        CONSTRAINT [CK_mat_episodio_1] CHECK (gestacion_id IS NULL OR paciente_id IS NOT NULL),
        CONSTRAINT [CK_mat_episodio_2] CHECK (app <> 'CPN' OR (paciente_id IS NOT NULL AND gestacion_id IS NOT NULL)),
        CONSTRAINT [CK_mat_episodio_3] CHECK (cerrado_en >= abierto_en),
        CONSTRAINT [CK_mat_episodio_4] CHECK (app IN ('AP', 'CPN', 'HPP'))
    );
END;
GO

-- AP · CPN · HPP | CPN C08/C20/C65/C66 · AP HU-02/03/32 · HPP HU-02/06/18
-- Encuentro fechado dentro de un episodio. CPN seriado, AP y HPP único.
IF OBJECT_ID(N'dbo.mat_visita', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_visita] (
        [id] uniqueidentifier NOT NULL,
        [episodio_id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [usuario_id] uniqueidentifier NOT NULL,
        [inicio_en] datetimeoffset(3) NOT NULL,
        [fin_en] datetimeoffset(3) NULL,
        [paso_actual] varchar(40) NULL,
        [version_fila] rowversion NOT NULL,
        CONSTRAINT [PK_mat_visita] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_visita_1] UNIQUE NONCLUSTERED ([id], [app]),
        CONSTRAINT [FK_mat_visita_1] FOREIGN KEY ([episodio_id], [app]) REFERENCES [dbo].[mat_episodio] ([id], [app]),
        CONSTRAINT [FK_mat_visita_2] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_visita_1] CHECK (fin_en >= inicio_en),
        CONSTRAINT [CK_mat_visita_2] CHECK (app IN ('AP', 'CPN', 'HPP'))
    );
END;
GO

-- AP · CPN · HPP | AP HU-01–34 · CPN C11–C68 · HPP HU-03–25
-- Hecho clínico fechado y atribuible. Cabecera de observaciones, decisiones e intervenciones.
IF OBJECT_ID(N'dbo.mat_evento', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_evento] (
        [id] uniqueidentifier NOT NULL,
        [visita_id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [clase] varchar(40) NOT NULL,
        [sucedido_en] datetimeoffset(3) NOT NULL,
        [recibido_en] datetime2(3) NOT NULL CONSTRAINT [DF_mat_evento_recibido_en] DEFAULT (sysutcdatetime()),
        [usuario_id] uniqueidentifier NOT NULL,
        [parametro_version_id] uniqueidentifier NULL,
        [contenido_version_id] uniqueidentifier NULL,
        [corrige_evento_id] uniqueidentifier NULL,
        [motivo_correccion] nvarchar(250) NULL,
        CONSTRAINT [PK_mat_evento] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_evento_1] UNIQUE NONCLUSTERED ([id], [clase]),
        CONSTRAINT [UQ_mat_evento_2] UNIQUE NONCLUSTERED ([id], [visita_id]),
        CONSTRAINT [UQ_mat_evento_3] UNIQUE NONCLUSTERED ([id], [visita_id], [clase]),
        CONSTRAINT [UQ_mat_evento_4] UNIQUE NONCLUSTERED ([id], [app]),
        CONSTRAINT [UQ_mat_evento_5] UNIQUE NONCLUSTERED ([id], [app], [clase]),
        CONSTRAINT [FK_mat_evento_1] FOREIGN KEY ([visita_id], [app]) REFERENCES [dbo].[mat_visita] ([id], [app]),
        CONSTRAINT [FK_mat_evento_2] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [FK_mat_evento_3] FOREIGN KEY ([parametro_version_id], [app]) REFERENCES [dbo].[mat_parametro_version] ([id], [app]),
        CONSTRAINT [FK_mat_evento_4] FOREIGN KEY ([contenido_version_id], [app]) REFERENCES [dbo].[mat_contenido_version] ([id], [app]),
        CONSTRAINT [FK_mat_evento_5] FOREIGN KEY ([corrige_evento_id], [visita_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [visita_id], [clase]),
        CONSTRAINT [CK_mat_evento_1] CHECK ((corrige_evento_id IS NULL AND motivo_correccion IS NULL) OR (corrige_evento_id IS NOT NULL AND motivo_correccion IS NOT NULL AND corrige_evento_id <> id)),
        CONSTRAINT [CK_mat_evento_2] CHECK (clase IN ('REMISION', 'CONTACTO', 'SIGNOS', 'ANTECEDENTE', 'MONITORIA', 'REANIMACION_FETAL', 'ACTUACION', 'SOLICITUD_PRUEBA', 'RESULTADO_PRUEBA', 'DESENLACE', 'AP_ELEG', 'AP_ADMISION', 'AP_GINECO', 'AP_TAMIZAJE', 'AP_CLASIF', 'AP_EMERGENCIA', 'AP_FASE', 'AP_INDUCCION', 'AP_OXITOCINA', 'AP_PARTOGRAMA', 'AP_TOMA', 'AP_NACIMIENTO', 'AP_ALUMBRAMIENTO', 'AP_POSPARTO', 'AP_ANTICONCEP', 'CPN_CONFIRMACION', 'CPN_DATACION', 'CPN_RIESGO', 'CPN_CITA', 'CPN_NUTRICION', 'CPN_EVALUACION', 'CPN_EXPOSICION', 'CPN_ECOGRAFIA', 'CPN_VACUNA', 'CPN_BIENESTAR', 'CPN_CIERRE_VISITA', 'CPN_SIVIGILA', 'CPN_EXPORTA', 'HPP_INICIO', 'HPP_MEDICION', 'HPP_DECISION', 'HPP_ACTIVACION', 'HPP_TAPONAMIENTO', 'HPP_CONTROL', 'HPP_AVANZADO', 'HPP_ESTIMACION')),
        CONSTRAINT [CK_mat_evento_3] CHECK (clase NOT IN ('AP_ELEG', 'AP_ADMISION', 'AP_GINECO', 'AP_TAMIZAJE', 'AP_CLASIF', 'AP_EMERGENCIA', 'AP_FASE', 'AP_INDUCCION', 'AP_OXITOCINA', 'AP_PARTOGRAMA', 'AP_TOMA', 'AP_NACIMIENTO', 'AP_ALUMBRAMIENTO', 'AP_POSPARTO', 'AP_ANTICONCEP') OR app = 'AP'),
        CONSTRAINT [CK_mat_evento_4] CHECK (clase NOT IN ('CPN_CONFIRMACION', 'CPN_DATACION', 'CPN_RIESGO', 'CPN_CITA', 'CPN_NUTRICION', 'CPN_EVALUACION', 'CPN_EXPOSICION', 'CPN_ECOGRAFIA', 'CPN_VACUNA', 'CPN_BIENESTAR', 'CPN_CIERRE_VISITA', 'CPN_SIVIGILA', 'CPN_EXPORTA') OR app = 'CPN'),
        CONSTRAINT [CK_mat_evento_5] CHECK (clase NOT IN ('HPP_INICIO', 'HPP_MEDICION', 'HPP_DECISION', 'HPP_ACTIVACION', 'HPP_TAPONAMIENTO', 'HPP_CONTROL', 'HPP_AVANZADO', 'HPP_ESTIMACION') OR app = 'HPP'),
        CONSTRAINT [CK_mat_evento_6] CHECK (clase <> 'SIGNOS' OR app IN ('AP', 'CPN')),
        CONSTRAINT [CK_mat_evento_7] CHECK (clase <> 'ANTECEDENTE' OR app IN ('AP', 'CPN')),
        CONSTRAINT [CK_mat_evento_8] CHECK (clase <> 'MONITORIA' OR app IN ('AP', 'CPN')),
        CONSTRAINT [CK_mat_evento_9] CHECK (clase <> 'REANIMACION_FETAL' OR app IN ('AP', 'CPN')),
        CONSTRAINT [CK_mat_evento_10] CHECK (clase NOT IN ('AP_ELEG', 'AP_CLASIF', 'AP_ANTICONCEP', 'CPN_DATACION', 'CPN_RIESGO', 'HPP_DECISION', 'HPP_ACTIVACION') OR parametro_version_id IS NOT NULL)
    );
END;
GO

-- AP · CPN · HPP | CPN C20/C65/C66 · AP HU-03/32 · HPP HU-06/18
-- Bitácora operativa de estados y reanudación de visita.
IF OBJECT_ID(N'dbo.mat_estado_visita', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_estado_visita] (
        [id] uniqueidentifier NOT NULL,
        [visita_id] uniqueidentifier NOT NULL,
        [orden] int NOT NULL,
        [estado] varchar(40) NOT NULL,
        [ocurrido_en] datetimeoffset(3) NOT NULL,
        [usuario_id] uniqueidentifier NOT NULL,
        [motivo] nvarchar(350) NULL,
        [continua_atencion] bit NULL,
        CONSTRAINT [PK_mat_estado_visita] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_estado_visita_1] UNIQUE NONCLUSTERED ([visita_id], [orden]),
        CONSTRAINT [FK_mat_estado_visita_1] FOREIGN KEY ([visita_id]) REFERENCES [dbo].[mat_visita] ([id]),
        CONSTRAINT [FK_mat_estado_visita_2] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_estado_visita_1] CHECK (estado IN ('ABIERTA', 'PAUSADA', 'REANUDADA', 'CERRADA')),
        CONSTRAINT [CK_mat_estado_visita_2] CHECK (orden > 0)
    );
END;
GO

-- HPP | HPP HU-01/02 · P-01/P-02 V-01/V-33
-- Datos fijos de atención HPP y contexto de complejidad.
IF OBJECT_ID(N'dbo.mat_hpp_inicio', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_hpp_inicio] (
        [evento_id] uniqueidentifier NOT NULL,
        [clase] varchar(40) NOT NULL CONSTRAINT [DF_mat_hpp_inicio_clase] DEFAULT ('HPP_INICIO'),
        [complejidad] varchar(40) NOT NULL,
        [nacimiento_fecha] date NULL,
        [peso_kg] decimal(12,3) NULL,
        [talla_cm] decimal(12,3) NULL,
        [parto_en] datetimeoffset(3) NULL,
        CONSTRAINT [PK_mat_hpp_inicio] PRIMARY KEY CLUSTERED ([evento_id]),
        CONSTRAINT [FK_mat_hpp_inicio_1] FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase]),
        CONSTRAINT [CK_mat_hpp_inicio_1] CHECK (clase = 'HPP_INICIO'),
        CONSTRAINT [CK_mat_hpp_inicio_2] CHECK (complejidad IN ('BAJA', 'MEDIANA_ALTA')),
        CONSTRAINT [CK_mat_hpp_inicio_3] CHECK (peso_kg > 0),
        CONSTRAINT [CK_mat_hpp_inicio_4] CHECK (talla_cm > 0)
    );
END;
GO

-- AP · CPN · HPP | AP HU-PROP-005 V-44 · CPN C66 · extensión HPP por validar
-- Recibo de servidor para idempotencia y conflicto de agregados.
IF OBJECT_ID(N'dbo.mat_sync_operacion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_sync_operacion] (
        [id] uniqueidentifier NOT NULL,
        [instalacion_id] uniqueidentifier NOT NULL,
        [usuario_id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [visita_id] uniqueidentifier NULL,
        [objeto_id] uniqueidentifier NOT NULL,
        [tipo_objeto] varchar(40) NOT NULL,
        [huella] binary(32) NOT NULL,
        [version_base] binary(8) NULL,
        [version_resultado] binary(8) NULL,
        [estado] varchar(40) NOT NULL,
        [recibido_en] datetime2(3) NOT NULL CONSTRAINT [DF_mat_sync_operacion_recibido_en] DEFAULT (sysutcdatetime()),
        CONSTRAINT [PK_mat_sync_operacion] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FK_mat_sync_operacion_1] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [FK_mat_sync_operacion_2] FOREIGN KEY ([visita_id], [app]) REFERENCES [dbo].[mat_visita] ([id], [app]),
        CONSTRAINT [CK_mat_sync_operacion_1] CHECK (app IN ('AP', 'CPN', 'HPP')),
        CONSTRAINT [CK_mat_sync_operacion_2] CHECK (estado IN ('APLICADA', 'CONFLICTO')),
        CONSTRAINT [CK_mat_sync_operacion_3] CHECK ((estado = 'APLICADA' AND version_resultado IS NOT NULL) OR (estado = 'CONFLICTO' AND version_resultado IS NULL))
    );
END;
GO

-- Seleccionar versión aprobada a la fecha y evitar empate.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_mat_parametro_version_1' AND object_id = OBJECT_ID(N'dbo.mat_parametro_version'))
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_parametro_version_1] ON [dbo].[mat_parametro_version] ([app], [vigente_desde]) WHERE vigente_desde IS NOT NULL;
GO

-- Selección de embarazo CPN activo por gestante, sujeto a confirmación.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_mat_gestacion_1' AND object_id = OBJECT_ID(N'dbo.mat_gestacion'))
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_gestacion_1] ON [dbo].[mat_gestacion] ([paciente_id]) WHERE cerrada_en IS NULL;
GO

-- Gestaciones previas y seguimiento por paciente.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_gestacion_2' AND object_id = OBJECT_ID(N'dbo.mat_gestacion'))
    CREATE NONCLUSTERED INDEX [IX_mat_gestacion_2] ON [dbo].[mat_gestacion] ([paciente_id], [abierta_en] DESC);
GO

-- Manifiestos para consulta y descarga por módulo.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_contenido_version_1' AND object_id = OBJECT_ID(N'dbo.mat_contenido_version'))
    CREATE NONCLUSTERED INDEX [IX_mat_contenido_version_1] ON [dbo].[mat_contenido_version] ([app], [modulo], [publicado_en] DESC);
GO

-- Atenciones abiertas por aplicación/sede.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_episodio_1' AND object_id = OBJECT_ID(N'dbo.mat_episodio'))
    CREATE NONCLUSTERED INDEX [IX_mat_episodio_1] ON [dbo].[mat_episodio] ([app], [institucion_id], [abierto_en] DESC) WHERE cerrado_en IS NULL;
GO

-- Historia de la paciente y episodios por fecha.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_episodio_2' AND object_id = OBJECT_ID(N'dbo.mat_episodio'))
    CREATE NONCLUSTERED INDEX [IX_mat_episodio_2] ON [dbo].[mat_episodio] ([paciente_id], [abierto_en] DESC);
GO

-- Visitas y desenlaces de la misma gestación.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_episodio_3' AND object_id = OBJECT_ID(N'dbo.mat_episodio'))
    CREATE NONCLUSTERED INDEX [IX_mat_episodio_3] ON [dbo].[mat_episodio] ([gestacion_id], [abierto_en]);
GO

-- Una ruta prenatal CPN por gestación.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_mat_episodio_4' AND object_id = OBJECT_ID(N'dbo.mat_episodio'))
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_episodio_4] ON [dbo].[mat_episodio] ([gestacion_id]) WHERE app = 'CPN' AND gestacion_id IS NOT NULL;
GO

-- Una visita por episodio AP.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_mat_visita_1' AND object_id = OBJECT_ID(N'dbo.mat_visita'))
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_visita_1] ON [dbo].[mat_visita] ([episodio_id]) WHERE app = 'AP';
GO

-- Una visita por episodio HPP.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_mat_visita_2' AND object_id = OBJECT_ID(N'dbo.mat_visita'))
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_visita_2] ON [dbo].[mat_visita] ([episodio_id]) WHERE app = 'HPP';
GO

-- Serie longitudinal de visitas.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_visita_3' AND object_id = OBJECT_ID(N'dbo.mat_visita'))
    CREATE NONCLUSTERED INDEX [IX_mat_visita_3] ON [dbo].[mat_visita] ([episodio_id], [inicio_en] DESC);
GO

-- Una sustitución vigente por eslabón del historial.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_mat_evento_1' AND object_id = OBJECT_ID(N'dbo.mat_evento'))
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_evento_1] ON [dbo].[mat_evento] ([corrige_evento_id]) WHERE corrige_evento_id IS NOT NULL;
GO

-- Cronología por contexto y fecha.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_evento_2' AND object_id = OBJECT_ID(N'dbo.mat_evento'))
    CREATE NONCLUSTERED INDEX [IX_mat_evento_2] ON [dbo].[mat_evento] ([visita_id], [sucedido_en] DESC);
GO

-- Último hecho por familia, p. ej. evaluación o estadio.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_evento_3' AND object_id = OBJECT_ID(N'dbo.mat_evento'))
    CREATE NONCLUSTERED INDEX [IX_mat_evento_3] ON [dbo].[mat_evento] ([visita_id], [clase], [sucedido_en] DESC);
GO

-- Conciliación de recibos de la instalación.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_mat_sync_operacion_1' AND object_id = OBJECT_ID(N'dbo.mat_sync_operacion'))
    CREATE NONCLUSTERED INDEX [IX_mat_sync_operacion_1] ON [dbo].[mat_sync_operacion] ([instalacion_id], [recibido_en] DESC);
GO
