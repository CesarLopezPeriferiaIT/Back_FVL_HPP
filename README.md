# Microservicio HPP - Fundacion Valle del Lili

Microservicio REST en **Express + TypeScript** que recibe desde la aplicacion movil la **atencion de
hemorragia posparto (HPP)** y la guarda en **SQL Server**. Es un microservicio propio, separado del
de login: **un microservicio por area de negocio**.

El proyecto sigue los _Lineamientos Desarrollo de Software - Aplicaciones Moviles y Web V1.0.7_ de la
Subdireccion de Informatica.

## Relacion con el microservicio de login (`Back_FVL_Login`)

Este servicio **no emite credenciales**: las emite login y aqui solo se verifican.

| Tema               | Quien lo hace                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| API Key            | Login la emite (`/installations/register`) y guarda su hash en `dbo.api_key`. HPP la busca por hash y exige `hpp:sync`.   |
| Token de acceso    | Login lo firma en RS256. HPP solo lo verifica con la llave pública (`JWT_PUBLIC_KEY`), emisor (`JWT_ISSUER`) y audiencia (`JWT_AUDIENCE`). |
| Base de datos      | La misma. Login es dueno de `db/init/00` a `06` (cuentas, catalogos, API Key); HPP, de `07` en adelante.                    |
| Usuario de la base | Distinto: HPP usa su propio usuario, miembro del rol `hpp_app` (`db/init/09-hpp-roles.sql`).                                |

Si cambia el formato del token, los nombres de los permisos o la tabla `dbo.api_key`, hay que cambiar
los dos servicios a la vez.

## Documentacion

| Artefacto                              | Ubicacion                                  |
| -------------------------------------- | ------------------------------------------ |
| Envio de la atencion desde la app      | `docs/flujo-sincronizacion.md`             |
| Contrato compartido con la app         | `tests/fixtures/hpp-sync-contract.json`    |
| Documentacion interactiva (Swagger UI) | `/api-docs` del servicio en ejecucion      |
| Documento OpenAPI 3.1                  | `/api-docs.json` del servicio en ejecucion |
| Registro de cambios                    | `CHANGELOG.md`                             |
| Esquema de base de datos               | `db/init/`                                 |
| Plataforma, despliegue y operacion     | `infra/`                                   |
| Plan de resiliencia y manuales         | `docs/resiliencia/`, `docs/runbooks/`      |
| Configuracion de variables de entorno  | `.env.example` (plantilla)                 |

## Requisitos

- **Node.js 24 o superior** para el contenedor y para los scripts de `npm`.
- **SQL Server 2019 o superior**, con el esquema de login ya aplicado.
- **Docker** y **Docker Compose** para el despliegue local.

## Desarrollo local

Desde cero, en una terminal, dentro de la carpeta `Back_FVL_HPP`:

```bash
# 1. Instalar dependencias (la primera vez no hay package-lock.json; npm lo genera).
npm install
npm install --save-dev fast-check@^4

# 2. Copiar la plantilla de variables de entorno y completar los valores reales.
#    El archivo .env nunca se versiona.
cp .env.example .env

# 3. Aplicar el esquema HPP. Requiere que el esquema de login ya este aplicado en la misma base
#    (npm run db:init dentro de Back_FVL_Login); si faltan sus tablas, se detiene con un mensaje.
npm run db:init

# 4. Ejecutar en modo vigilancia.
npm run dev
```

Con Docker: `docker compose up -d` (el servicio queda en el puerto 3001 del equipo, para no chocar
con login en el 3000).

## Verificacion

```bash
npm run format   # Prettier sobre todo el repositorio
npm run verify   # tipos + lint + pruebas con cobertura
```

Las pruebas contra SQL Server real (`tests/integration/hpp-sql.test.ts`) se omiten si no esta definida
`HPP_TEST_DB_HOST`.

## Estructura

```text
src/domain/hpp/          sincronizacion de la atencion (idempotente, solo agrega, version optimista)
src/domain/              validacion de API Key y token emitidos por login, sonda de salud
src/http/                rutas, controlador, validadores, middlewares, OpenAPI
src/infrastructure/      pool y repositorios de SQL Server
db/init/                 07 a 09: tablas HPP, registro de esquema y roles
infra/                   despliegue, systemd, Ansible, observabilidad, respaldos, recuperacion
docs/                    flujo de la app, cambios, incidentes, resiliencia y manuales
tests/                   unitarias, de propiedades, de integracion y contrato con la app
```
