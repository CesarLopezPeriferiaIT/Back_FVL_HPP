-- Roles de base de datos del microservicio HPP (RNF-14: privilegio minimo).
--
--   hpp_app      Lo que necesita el servicio para sincronizar atenciones: leer y escribir las tablas
--                del nucleo HPP. Sin DELETE en ninguna tabla y sin permisos de esquema.
--   hpp_migrator Lo que necesita quien aplica el esquema (db:init): crear y modificar objetos.
--                Sin DELETE.
--
-- Este script no crea inicios de sesion ni usuarios y no contiene contrasenas: los crea la
-- Fundacion con su procedimiento y despues los agrega al rol, por ejemplo:
--
--   CREATE USER [svc_hpp] FOR LOGIN [svc_hpp];
--   ALTER ROLE hpp_app ADD MEMBER [svc_hpp];
--
-- El servicio HPP usa su propio inicio de sesion (distinto del de Back_FVL_Login): debe ser miembro
-- de hpp_app y no necesita ningun otro permiso. Los DENY de abajo prevalecen sobre cualquier
-- GRANT de otro rol (por ejemplo db_datawriter).
--
-- El script es idempotente: puede ejecutarse varias veces.

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

IF DATABASE_PRINCIPAL_ID(N'hpp_app') IS NULL
    CREATE ROLE hpp_app AUTHORIZATION dbo;
GO

IF DATABASE_PRINCIPAL_ID(N'hpp_migrator') IS NULL
    CREATE ROLE hpp_migrator AUTHORIZATION dbo;
GO

-- Credenciales de cliente: las emite y administra Back_FVL_Login; este servicio solo las consulta
-- para validar la API Key (por el hash). No puede cambiarlas.
GRANT SELECT ON dbo.api_key TO hpp_app;
GO

-- Episodio y visita: el PUT los crea y los actualiza (la visita avanza de version en cada PUT).
GRANT SELECT, INSERT ON dbo.mat_episodio TO hpp_app;
GRANT UPDATE (cerrado_en) ON dbo.mat_episodio TO hpp_app;
GRANT SELECT, INSERT ON dbo.mat_visita TO hpp_app;
GRANT UPDATE (paso_actual, fin_en) ON dbo.mat_visita TO hpp_app;
GO

-- Eventos, estados, detalle y recibos: solo se leen y se agregan; nunca se modifican ni se borran.
GRANT SELECT, INSERT ON dbo.mat_evento TO hpp_app;
GRANT SELECT, INSERT ON dbo.mat_estado_visita TO hpp_app;
GRANT SELECT, INSERT ON dbo.mat_hpp_inicio TO hpp_app;
GRANT SELECT, INSERT ON dbo.mat_sync_operacion TO hpp_app;
GO

-- El servicio nunca borra ni cambia el esquema.
DENY DELETE ON dbo.mat_episodio TO hpp_app;
DENY DELETE ON dbo.mat_visita TO hpp_app;
DENY DELETE ON dbo.mat_evento TO hpp_app;
DENY DELETE ON dbo.mat_estado_visita TO hpp_app;
DENY DELETE ON dbo.mat_hpp_inicio TO hpp_app;
DENY DELETE ON dbo.mat_sync_operacion TO hpp_app;
DENY ALTER ON SCHEMA::dbo TO hpp_app;
DENY CREATE TABLE TO hpp_app;
GO

-- Quien aplica el esquema crea y modifica objetos, y lee y escribe datos, pero no borra filas.
GRANT CREATE TABLE TO hpp_migrator;
GRANT ALTER, REFERENCES, SELECT, INSERT, UPDATE ON SCHEMA::dbo TO hpp_migrator;
DENY DELETE ON SCHEMA::dbo TO hpp_migrator;
GO
