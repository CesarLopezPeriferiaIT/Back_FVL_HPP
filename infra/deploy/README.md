# Agente de despliegue del servicio HPP

Este directorio tiene el agente que **trae, copia y despliega** el servicio en `qas` y `prd`, y el modo de volver atrás. El diseño está en `aidlc-docs/construction/uow-hu-01/infrastructure-design/` (secciones 4 y 5 de `infrastructure-design.md` y 3 y 4 de `deployment-architecture.md`).

> **Estado:** revisado con `bash -n`; **nunca ejecutado contra servidores reales**. Antes de usarlo corra `shellcheck deploy-agent.sh` y pruébelo primero en `qas` con una imagen de prueba (manual `docs/runbooks/despliegue.md`).

## 1. Qué hace y qué no

| Orden | Qué hace |
|---|---|
| `aprobar <registro.md>` | Comprueba que el registro de cambio trae la línea `Aprobado por: <nombre>` (no vale «pendiente»). Es obligatoria en `prd` |
| `traer <ecr@sha256:…>` | Baja de ECR por **resumen** con la credencial de **solo lectura** y copia al registro institucional con `skopeo copy --preserve-digests`; comprueba que el resumen no cambió. Sin registro institucional deja la imagen como archivo OCI |
| `respaldar` | Respaldo completo previo con `infra/backup/backup-full.sql` en la réplica primaria |
| `migrar` | Aplica los scripts de esquema con el inicio de sesión `hpp_migrator` (solo este paso lo usa) |
| `desplegar <registro@sha256:…> <A\|B>` | Cambia la imagen de la unidad `hpp-api` de un dominio y espera `/health/ready`. Si no queda sano, **se detiene y no toca el otro dominio** |
| `revertir <A\|B>` | Vuelve al resumen anterior de ese dominio |
| `ejecutar <ecr@sha256:…> <registro.md>` | `aprobar`, `traer`, `respaldar`, `migrar`, dominio A y dominio B, en ese orden |
| `estado` | Resumen en uso y estado de cada anfitrión |

**No hace:** no reemplaza la aprobación humana, no corre la prueba de humo de contrato por la dirección virtual ni revisa las alarmas (pasos 6 y 7 del manual), y no toca la configuración de red, el WAF ni la base más allá de lo anterior.

## 2. Qué necesita el equipo donde corre el agente

1. Un servidor de la **red de administración** de la Fundación con: `bash` 4 o superior, `aws` (AWS CLI v2), `skopeo`, `sqlcmd` (herramientas de SQL Server 2022, versión que cifre y verifique el certificado) y `ssh`.
2. Salida HTTPS (443) **solo** a ECR y a S3 de AWS en `us-east-1`.
3. La credencial de AWS de **solo lectura** del repositorio de ECR (perfil de AWS o variables `AWS_*` que entrega el gestor de secretos; rotada cada 90 días). **Ningún servidor de `prd` tiene credenciales de AWS**, solo este agente.
4. Una llave SSH del usuario de despliegue (`hppdeploy`) con `sudo` limitado a `podman`, `systemctl restart hpp-api` y la escritura de `/etc/hpp/` en cada anfitrión (lo deja el rol de Ansible `hpp_container`).
5. La autoridad certificadora de la base instalada en el servidor del agente (para que `sqlcmd` verifique el certificado).

## 3. Configuración

Cree `/etc/hpp/deploy-agent.conf` (o apunte `HPP_AGENT_CONF` a otro archivo) con **valores no secretos**, una vez por ambiente. Los valores reales los entrega la Fundación; los de abajo son marcadores:

```bash
HPP_ENV=prd
ECR_REPOSITORY_URI=<cuenta>.dkr.ecr.us-east-1.amazonaws.com/<repositorio>
REGISTRY_URI=<registro-institucional>/<repositorio>
HOSTS_DOMAIN_A="<anfitrion-a>"
HOSTS_DOMAIN_B="<anfitrion-b>"
DB_ALIAS=<alias-de-escucha-del-grupo>
DB_NAME=BD_CONTROL_PRENATAL
MIGRATIONS_DIR=/opt/hpp/db/init
BACKUP_SQL=/opt/hpp/infra/backup/backup-full.sql
BACKUP_FOLDER=REEMPLAZAR-carpeta-de-respaldos-que-ve-SQL-Server
APPROVAL_REQUIRED=1
```

Las **credenciales** nunca van en ese archivo ni en el repositorio: se entregan como variables de entorno o como archivos (`NOMBRE_FILE=/ruta`) desde el gestor de secretos.

| Credencial | Para qué | Variable |
|---|---|---|
| Registro institucional | `skopeo login` | `REGISTRY_USER` y `REGISTRY_PASSWORD` (o `REGISTRY_PASSWORD_FILE`) |
| Rol de respaldo | `respaldar` | `BACKUP_DB_USER` y `BACKUP_DB_PASSWORD` (o `_FILE`) |
| `hpp_migrator` | `migrar` | `MIGRATOR_DB_USER` y `MIGRATOR_DB_PASSWORD` (o `_FILE`) |
| AWS, solo lectura | `traer` | las estándar de AWS CLI |

`MIGRATIONS_GLOB` (por defecto `0[78]-*.sql`) elige los scripts de **esquema**; `09-hpp-roles.sql` lo aplica quien administra la base, porque crea roles.

## 4. Secretos del tiempo de ejecución del servicio

La unidad `systemd/hpp-api.service` lee tres secretos de Podman (uno es la llave pública de los tokens). Los crea el agente de aprovisionamiento desde el gestor de secretos, en cada anfitrión, **sin pasar por el repositorio ni por la imagen**:

```bash
# En cada anfitrión, con el valor leído del gestor de secretos (ejemplo con una variable):
sudo podman secret create --replace hpp_jwt_public_key /ruta/a/public.pem   # llave pública de login
printf '%s' "$VALOR" | sudo podman secret create --replace hpp_db_user -
# Igual para hpp_db_password.
```

`hpp_jwt_public_key` es la **llave pública** que corresponde a la privada con la que `Back_FVL_Login` firma los tokens (RS256). Es pública, pero debe coincidir con la privada vigente: este servicio solo verifica los tokens que emite login y **no tiene ninguna llave de firma**, así que no puede fabricar un token. Para rotar el par sin cortar sesiones, el archivo puede traer dos llaves PEM seguidas (la nueva y la anterior); se deja la anterior hasta que venza el último token firmado con ella y luego se vuelve a crear el secreto solo con la nueva. Si algún ambiente todavía usa el secreto HS256 compartido (`JWT_ACCESS_SECRET`, obsoleto y no admitido en `prd`), retírelo en cuanto pase la vida útil del token. `hpp_db_user` y `hpp_db_password` son del usuario propio de este servicio (miembro del rol `hpp_app`), no los de login.

Rotar un secreto es cambiarlo en el gestor, volver a crearlo con `--replace` y reiniciar la unidad (`sudo systemctl restart hpp-api`); no cambia código ni imagen.

## 5. Uso, paso a paso

1. Entre al servidor del agente por SSH y a la carpeta donde está este archivo.
2. Exporte las credenciales que pide la orden (sección 3) o apunte las variables `*_FILE`.
3. Escriba el registro de cambio (`docs/cambios/`, plantilla `plantilla.md`) y pida la aprobación de la persona designada por la Fundación; ella o usted escribe su nombre en `Aprobado por:`.
4. Corra la orden con el **resumen** que dejó CodeBuild (archivo `reports/image-digest.txt` del artefacto de la compilación):

   ```bash
   ./deploy-agent.sh ejecutar <cuenta>.dkr.ecr.us-east-1.amazonaws.com/<repositorio>@sha256:<64-caracteres> docs/cambios/2026-12-06-despliegue.md
   ```

5. Al terminar, haga la prueba de humo y revise AL-03, AL-04 y AL-05 durante 30 minutos (manual `docs/runbooks/despliegue.md`, paso 6).
6. Si algo falla: `./deploy-agent.sh revertir A` y `./deploy-agent.sh revertir B` (manual `docs/runbooks/reversion.md`).

## 6. Qué valida el usuario (sin servidores reales)

1. `bash -n deploy-agent.sh` debe terminar sin salida.
2. `shellcheck deploy-agent.sh` (si no está instalado: `brew install shellcheck` en Mac). Anote cualquier aviso; los de estilo (SC2086 en listas de anfitriones, SC2231 en el patrón de migraciones) son intencionales.
3. `./deploy-agent.sh ayuda` imprime la lista de órdenes.
4. `HPP_AGENT_CONF=/dev/null ./deploy-agent.sh revertir C` debe fallar con «dominio invalido».
