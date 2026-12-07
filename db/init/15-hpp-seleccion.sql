-- Causas del diagnostico 4T y medidas de segunda linea de la atencion HPP (UoW-HU-15 y UoW-HU-16, P-08 y
-- P-09; contrato v7).
--
-- UoW-HU-15: el paso D (diagnostico diferencial 4T) y el paso E (evitar la hipotermia) son eventos
-- ACTUACION del dominio HPP_AB_CDE (codigos DIAGNOSTICO_4T y EVITAR_HIPOTERMIA, que script 14 ya sembro).
-- Las causas marcadas (Tono, Trauma, Tejido, Trombina) viajan en una seleccion: un evento ACTUACION
-- DIAGNOSTICO_4T con cuatro filas en mat_seleccion (dominio HPP_4T), una por causa, con `respuesta` 1 si
-- la causa quedo marcada y 0 si no. Asi una seleccion vacia (se desmarcaron todas) se distingue del
-- «Hecho» del paso D, que no tiene filas. Cada cambio de la seleccion es un evento nuevo; vale la ultima
-- por hora. Una seleccion nunca se anula ni se edita.
--
-- UoW-HU-16: TANN, compresion externa de la aorta y balon hemostatico son eventos ACTUACION del dominio
-- HPP_SEGUNDA_LINEA (mat_actuacion ya admite ese dominio). Marcar el balon es lo que inicia el
-- temporizador de la prueba de taponamiento (HU-17).
--
-- mat_seleccion ya existe en el esquema general (General_creacion_base_datos.sql) pero no en 07. Este
-- script la crea si falta (misma definicion; las claves foraneas a mat_opcion y mat_evento solo si esas
-- tablas existen, porque las crea el esquema general y no este servicio), agrega a mat_opcion las filas
-- de HPP_4T y HPP_SEGUNDA_LINEA que falten (las mismas de General_catalogos_iniciales.sql; si la tabla no
-- existe no hace nada) y da permisos de solo agregar al rol hpp_app. No cambia ninguna restriccion del
-- esquema compartido. El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- AP · CPN · HPP | AP HU-07/08/09–11/18/25/27/28/32 · CPN C14/C16/C18/C22/C30/C42/C50/C52–54/C59/C62 · HPP HU-11/15/22/23
-- Una opción por fila en casillas de un evento clínico.
IF OBJECT_ID(N'dbo.mat_seleccion', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_seleccion] (
        [evento_id] uniqueidentifier NOT NULL,
        [dominio] varchar(40) NOT NULL,
        [opcion_codigo] varchar(40) NOT NULL,
        [respuesta] bit NOT NULL,
        [clase] varchar(40) NOT NULL,
        [app] char(3) NOT NULL,
        CONSTRAINT [PK_mat_seleccion] PRIMARY KEY CLUSTERED ([evento_id], [dominio], [opcion_codigo]),
        CONSTRAINT [FK_mat_seleccion_2] FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase]),
        CONSTRAINT [FK_mat_seleccion_3] FOREIGN KEY ([evento_id], [app]) REFERENCES [dbo].[mat_evento] ([id], [app]),
        CONSTRAINT [CK_mat_seleccion_1] CHECK ((dominio = 'AP_REM_BASE' AND clase IN ('AP_CLASIF') AND app = 'AP') OR (dominio = 'AP_REM_HEMO' AND clase IN ('AP_CLASIF') AND app = 'AP') OR (dominio = 'AP_REM_OBS' AND clase IN ('AP_CLASIF') AND app = 'AP') OR (dominio = 'AP_REM_SOCIAL' AND clase IN ('AP_CLASIF') AND app = 'AP') OR (dominio = 'AP_ANTECEDENTE_HEM' AND clase IN ('AP_EMERGENCIA') AND app = 'AP') OR (dominio = 'HPP_4T' AND clase IN ('HPP_AVANZADO', 'HPP_DECISION', 'ACTUACION') AND app = 'HPP') OR (dominio = 'CPN_CRONICAS' AND clase IN ('CPN_RIESGO') AND app = 'CPN') OR (dominio = 'CPN_ANTECEDENTES' AND clase IN ('CPN_RIESGO', 'ANTECEDENTE') AND app = 'CPN') OR (dominio = 'CPN_COMPLICACIONES' AND clase IN ('CPN_RIESGO') AND app = 'CPN') OR (dominio = 'CPN_CMV_INDICACION' AND clase IN ('CPN_EVALUACION', 'CPN_EXPOSICION') AND app = 'CPN') OR (dominio = 'CPN_CHAGAS_SINTOMAS' AND clase IN ('CPN_EVALUACION', 'CPN_EXPOSICION') AND app = 'CPN') OR (dominio = 'CPN_SEVERIDAD_HTA' AND clase IN ('CPN_EVALUACION') AND app = 'CPN') OR (dominio = 'CPN_EGB_RIESGO' AND clase IN ('CPN_EVALUACION') AND app = 'CPN') OR (dominio = 'CPN_TIROIDES_INDICACION' AND clase IN ('CPN_EVALUACION') AND app = 'CPN') OR (dominio = 'CPN_HEPB_RIESGO' AND clase IN ('CPN_EVALUACION') AND app = 'CPN') OR (dominio = 'CPN_MALARIA_GRAVEDAD' AND clase IN ('CPN_EVALUACION') AND app = 'CPN') OR (dominio = 'CPN_ECO_ALARMA' AND clase IN ('CPN_ECOGRAFIA') AND app = 'CPN') OR (dominio = 'HPP_DANOS_PRE' AND clase IN ('HPP_AVANZADO') AND app = 'HPP') OR (dominio = 'HPP_DANOS_INTRA' AND clase IN ('HPP_AVANZADO') AND app = 'HPP'))
    );
END;
GO

-- El catalogo compartido se referencia solo si existe (lo crea el esquema general).
IF OBJECT_ID(N'dbo.mat_opcion', N'U') IS NOT NULL
BEGIN
    -- Filas de HPP_4T y HPP_SEGUNDA_LINEA: las mismas de General_catalogos_iniciales.sql, solo las que falten.
    INSERT INTO dbo.mat_opcion (dominio, codigo, etiqueta, fuente)
    SELECT v.dominio, v.codigo, v.etiqueta, v.fuente
    FROM (VALUES
        (N'HPP_4T', N'TONO', N'Tono', N'HPP HU-15 P08-E12'),
        (N'HPP_4T', N'TRAUMA', N'Trauma', N'HPP HU-15 P08-E12'),
        (N'HPP_4T', N'TEJIDO', N'Tejido', N'HPP HU-15 P08-E12'),
        (N'HPP_4T', N'TROMBINA', N'Trombina', N'HPP HU-15 P08-E12'),
        (N'HPP_SEGUNDA_LINEA', N'TANN', N'Traje antichoque no neumático', N'HPP HU-16/17 P09-E01–E05'),
        (N'HPP_SEGUNDA_LINEA', N'COMPRESION_EXTERNA_DE_LA_AORTA', N'Compresión externa de la aorta', N'HPP HU-16/17 P09-E01–E05'),
        (N'HPP_SEGUNDA_LINEA', N'BALON_HEMOSTATICO', N'Balón hemostático', N'HPP HU-16/17 P09-E01–E05'),
        (N'HPP_SEGUNDA_LINEA', N'TRANSFUSION_2U', N'Transfusión de 2 U de glóbulos rojos O negativo', N'HPP HU-16/17 P09-E01–E05'),
        (N'HPP_SEGUNDA_LINEA', N'PRUEBA_DE_TAPONAMIENTO', N'Prueba de taponamiento', N'HPP HU-16/17 P09-E01–E05')
    ) AS v (dominio, codigo, etiqueta, fuente)
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.mat_opcion AS o WITH (UPDLOCK, HOLDLOCK)
        WHERE o.dominio = v.dominio AND o.codigo = v.codigo
    );
END;
GO

IF OBJECT_ID(N'dbo.mat_opcion', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_mat_seleccion_1' AND parent_object_id = OBJECT_ID(N'dbo.mat_seleccion'))
    ALTER TABLE [dbo].[mat_seleccion] ADD CONSTRAINT [FK_mat_seleccion_1]
        FOREIGN KEY ([dominio], [opcion_codigo]) REFERENCES [dbo].[mat_opcion] ([dominio], [codigo]);
GO

-- Permisos del servicio: solo leer y agregar. Una seleccion nunca se edita ni se borra.
GRANT SELECT, INSERT ON dbo.mat_seleccion TO hpp_app;
DENY UPDATE ON dbo.mat_seleccion TO hpp_app;
DENY DELETE ON dbo.mat_seleccion TO hpp_app;
GO
