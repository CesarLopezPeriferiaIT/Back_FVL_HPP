-- Contacto con el Hospital Padrino de la atencion HPP (UoW-HU-13, P-05 y P-07; contrato v5).
--
-- Cada fila de mat_contacto es un evento CONTACTO: la persona marco «Hecho» en el aviso del Hospital
-- Padrino. La hora del contacto es la del evento; `motivo` guarda el codigo del aviso al que
-- responde (CONFIRMACION_HPP en P-05, ESTADIO en P-07) y `realizado` es siempre 1 (la app solo deja
-- constancia de lo que se hizo; un intento fallido no genera evento). `contacto_id` queda vacio: el
-- numero del Hospital Padrino lo configura la Fundacion (RK-06) y la app no lo envia, y `resultado`
-- queda vacio porque la app no pregunta como termino la llamada. No viaja ningun dato de la paciente.
-- Una atencion admite varios contactos; ninguno corrige a otro (CK_mat_evento_1 se cumple con nulos) y
-- ninguno lleva version de parametros: CK_mat_evento_10 no lo exige a la clase CONTACTO.
--
-- La tabla ya existe en el esquema general (General_creacion_base_datos.sql) pero no en 07. Este
-- script la crea si falta (misma definicion; la clave foranea a mat_contacto_institucion solo si esa
-- tabla existe, porque la crea el esquema general y no este servicio) y da permisos de solo agregar al
-- rol hpp_app. No cambia ninguna restriccion del esquema compartido: `CONTACTO` ya esta en
-- CK_mat_evento_2.
-- El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- AP · CPN · HPP | AP HU-33 · CPN C63 · HPP HU-13
-- Intento de contacto y resultado si se aprueba el registro.
IF OBJECT_ID(N'dbo.mat_contacto', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_contacto] (
        [evento_id] uniqueidentifier NOT NULL,
        [clase] varchar(40) NOT NULL CONSTRAINT [DF_mat_contacto_clase] DEFAULT ('CONTACTO'),
        [contacto_id] int NULL,
        [motivo] nvarchar(250) NULL,
        [resultado] nvarchar(250) NULL,
        [realizado] bit NOT NULL,
        CONSTRAINT [PK_mat_contacto] PRIMARY KEY CLUSTERED ([evento_id]),
        CONSTRAINT [FK_mat_contacto_1] FOREIGN KEY ([evento_id], [clase]) REFERENCES [dbo].[mat_evento] ([id], [clase]),
        CONSTRAINT [CK_mat_contacto_1] CHECK (clase = 'CONTACTO')
    );
END;
GO

-- El canal del Hospital Padrino se referencia solo si la tabla de canales existe (la crea el esquema general).
IF OBJECT_ID(N'dbo.mat_contacto_institucion', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_mat_contacto_2' AND parent_object_id = OBJECT_ID(N'dbo.mat_contacto'))
    ALTER TABLE [dbo].[mat_contacto] ADD CONSTRAINT [FK_mat_contacto_2]
        FOREIGN KEY ([contacto_id]) REFERENCES [dbo].[mat_contacto_institucion] ([id]);
GO

-- Permisos del servicio: solo leer y agregar. Un contacto registrado nunca se edita ni se borra.
GRANT SELECT, INSERT ON dbo.mat_contacto TO hpp_app;
DENY UPDATE ON dbo.mat_contacto TO hpp_app;
DENY DELETE ON dbo.mat_contacto TO hpp_app;
GO
