#!/usr/bin/env bash
# Agente de despliegue del servicio HPP (infrastructure-design.md 4; deployment-architecture.md 3 y 4).
#
# Corre en la red de administracion de la Fundacion. Hace, por orden: traer la imagen de ECR por
# resumen (credencial de SOLO LECTURA), copiarla al registro institucional sin cambiar el resumen,
# respaldar la base, migrar, cambiar la unidad systemd dominio por dominio y verificar. Tambien
# permite volver al resumen anterior. No guarda secretos: las credenciales llegan por variables de
# entorno o por archivos (*_FILE) que aprovisiona el gestor de secretos.
#
# Uso:   deploy-agent.sh <orden> [argumentos]       (ver `deploy-agent.sh ayuda`)
# Config: /etc/hpp/deploy-agent.conf (o la ruta de HPP_AGENT_CONF), formato shell; ver README.md.
#
# Revisado con `bash -n`; ejecutar `shellcheck deploy-agent.sh` antes de usarlo. Sin ejecutar contra
# servidores reales.
#
# @author Jorge Vidal Orozco
# @version 1.0.0

set -euo pipefail

CONF="${HPP_AGENT_CONF:-/etc/hpp/deploy-agent.conf}"
if [[ -f "$CONF" ]]; then
  # shellcheck source=/dev/null
  source "$CONF"
fi

# --- Parametros (los fija la configuracion; ninguno tiene un valor real por defecto) -------------
: "${HPP_ENV:=}"                    # qas o prd
: "${ECR_REPOSITORY_URI:=}"         # <cuenta>.dkr.ecr.us-east-1.amazonaws.com/<repositorio>
: "${REGISTRY_URI:=}"               # registro OCI institucional: <host>/<repositorio>; vacio = archivo OCI
: "${OCI_ARCHIVE_DIR:=}"            # donde guardar el archivo OCI si no hay registro
: "${HOSTS_DOMAIN_A:=}"             # hosts del dominio A (ssh), separados por espacio
: "${HOSTS_DOMAIN_B:=}"             # hosts del dominio B
: "${SSH_USER:=hppdeploy}"
: "${READY_URL:=http://127.0.0.1:3000/health/ready}"
: "${READY_WAIT_SECONDS:=90}"
: "${APPROVAL_REQUIRED:=1}"         # en prd debe ser 1: sin registro de cambio aprobado no se despliega
: "${DB_ALIAS:=}"                   # alias de escucha del grupo de disponibilidad
: "${DB_NAME:=}"
: "${MIGRATIONS_DIR:=}"
: "${MIGRATIONS_GLOB:=0[78]-*.sql}" # solo esquema; 09-hpp-roles.sql lo aplica quien administra la base
: "${BACKUP_SQL:=}"                 # infra/backup/backup-full.sql
: "${BACKUP_FOLDER:=}"              # carpeta de respaldos que ve SQL Server (sin barra final)
: "${STATE_DIR:=/var/lib/hpp-agent}"

log() { printf '%s [%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${HPP_ENV:-?}" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# Lee un secreto de la variable NAME o del archivo NAME_FILE (el valor nunca se imprime).
secret() {
  local name="$1" file_var="${1}_FILE"
  if [[ -n "${!file_var:-}" ]]; then
    cat "${!file_var}"
  elif [[ -n "${!name:-}" ]]; then
    printf '%s' "${!name}"
  else
    die "falta la credencial ${name} (o ${file_var})"
  fi
}

need_config() {
  local missing=() var
  for var in "$@"; do
    [[ -n "${!var:-}" ]] || missing+=("$var")
  done
  ((${#missing[@]} == 0)) || die "faltan parametros en $CONF: ${missing[*]}"
}

valid_digest_ref() {
  [[ "$1" =~ ^[A-Za-z0-9._:/-]+@sha256:[0-9a-f]{64}$ ]]
}

digest_of() { printf '%s' "${1##*@}"; }

# Anfitriones de un dominio. Se usa asi: `hosts="$(hosts_of A)"` (sin `local` en la misma linea,
# para que un `die` detenga el script).
hosts_of() {
  local list
  case "$1" in
    A | a) list="$HOSTS_DOMAIN_A" ;;
    B | b) list="$HOSTS_DOMAIN_B" ;;
    *) die "dominio invalido: $1 (use A o B)" ;;
  esac
  [[ -n "$list" ]] || die "no hay anfitriones configurados para el dominio $1 en $CONF"
  printf '%s' "$list"
}

remote() {
  local host="$1"
  shift
  ssh -o BatchMode=yes -o StrictHostKeyChecking=yes "${SSH_USER}@${host}" "$@"
}

# --- Ordenes ---------------------------------------------------------------------------------------

cmd_aprobar() { # <registro-de-cambio.md>
  local change="${1:-}"
  if [[ "$APPROVAL_REQUIRED" != "1" ]]; then
    log "aprobacion no exigida en este ambiente"
    return 0
  fi
  [[ -n "$change" && -f "$change" ]] || die "indique el registro de cambio aprobado (docs/cambios/AAAA-MM-DD-titulo.md)"
  # El registro debe traer una linea «Aprobado por: <nombre>» con el nombre de la persona designada;
  # «pendiente» o vacio no cuentan como aprobacion.
  local who
  who="$(grep -Ei '^[*[:space:]]*Aprobado por[*[:space:]]*:' "$change" | head -1 |
    sed -E 's/^[*[:space:]]*[Aa]probado por[*[:space:]]*:[*[:space:]]*//; s/[[:space:]]+$//' || true)"
  if [[ -z "$who" || "${who,,}" == "pendiente" || "$who" == "-" || "$who" == "—" ]]; then
    die "el registro $change no tiene la linea «Aprobado por:» con el nombre de quien aprueba"
  fi
  log "registro de cambio aprobado por: $who"
}

cmd_traer() { # <imagen-ecr@sha256:...>
  local source_ref="${1:-}"
  need_config ECR_REPOSITORY_URI
  valid_digest_ref "$source_ref" || die "la imagen debe indicarse por resumen: <repositorio>@sha256:<64 hex>"
  [[ "$source_ref" == "$ECR_REPOSITORY_URI"@sha256:* ]] || die "la imagen no es del repositorio $ECR_REPOSITORY_URI"
  local digest
  digest="$(digest_of "$source_ref")"
  mkdir -p "$STATE_DIR"

  # Credencial de ECR de solo lectura (rotada cada 90 dias en el gestor de secretos).
  local registry_host="${ECR_REPOSITORY_URI%%/*}" ecr_password
  ecr_password="$(aws ecr get-login-password --region us-east-1)"
  printf '%s' "$ecr_password" | skopeo login --username AWS --password-stdin "$registry_host" >/dev/null

  if [[ -n "$REGISTRY_URI" ]]; then
    local registry_host_inst="${REGISTRY_URI%%/*}"
    secret REGISTRY_PASSWORD | skopeo login --username "${REGISTRY_USER:?falta REGISTRY_USER}" --password-stdin "$registry_host_inst" >/dev/null
    skopeo copy --preserve-digests "docker://${source_ref}" "docker://${REGISTRY_URI}:${digest:7:12}"
    # El resumen no debe cambiar al copiar: se comprueba en el destino.
    local copied
    copied="$(skopeo inspect --format '{{.Digest}}' "docker://${REGISTRY_URI}:${digest:7:12}")"
    [[ "$copied" == "$digest" ]] || die "el resumen cambio al copiar ($copied); no se continua"
    printf '%s@%s\n' "$REGISTRY_URI" "$digest" >"$STATE_DIR/approved-image"
    log "imagen copiada sin cambiar el resumen: $digest"
  else
    # Sin registro institucional la imagen se guarda como archivo OCI en el repositorio de
    # respaldos; cargarla en cada anfitrion (podman load) es un paso manual del manual de despliegue.
    need_config OCI_ARCHIVE_DIR
    mkdir -p "$OCI_ARCHIVE_DIR"
    skopeo copy --preserve-digests "docker://${source_ref}" "oci-archive:${OCI_ARCHIVE_DIR}/${digest#sha256:}.tar"
    log "no hay registro institucional: la imagen quedo como archivo OCI en ${OCI_ARCHIVE_DIR}; cargela con 'podman load' en cada anfitrion"
    rm -f "$STATE_DIR/approved-image"
  fi
}

cmd_respaldar() {
  need_config DB_ALIAS DB_NAME BACKUP_SQL BACKUP_FOLDER
  [[ -f "$BACKUP_SQL" ]] || die "no existe $BACKUP_SQL"
  # El script comprueba que corre en la replica primaria y aborta si no (el grupo basico no
  # respalda en la secundaria). Credencial del rol de respaldo. La conexion va cifrada y verifica el
  # certificado (sin -C): la autoridad de la base debe estar instalada en el anfitrion del agente.
  local password
  password="$(secret BACKUP_DB_PASSWORD)"
  SQLCMDPASSWORD="$password" sqlcmd -S "$DB_ALIAS" -d master -U "${BACKUP_DB_USER:?falta BACKUP_DB_USER}" \
    -N -b -v Database="$DB_NAME" -v Folder="$BACKUP_FOLDER" -i "$BACKUP_SQL"
  log "respaldo completo previo terminado; confirme que el respaldo del registro de transacciones esta al dia (AL-08)"
}

cmd_migrar() {
  need_config DB_ALIAS DB_NAME MIGRATIONS_DIR
  [[ -d "$MIGRATIONS_DIR" ]] || die "no existe $MIGRATIONS_DIR"
  local password script count=0
  password="$(secret MIGRATOR_DB_PASSWORD)"
  # Los scripts son idempotentes y compatibles con la version anterior del servicio (expandir y
  # luego contraer, nfr-design-patterns.md 2.9.1). Credencial hpp_migrator, solo para este paso.
  shopt -s nullglob
  for script in "$MIGRATIONS_DIR"/$MIGRATIONS_GLOB; do
    log "migracion: $(basename "$script")"
    SQLCMDPASSWORD="$password" sqlcmd -S "$DB_ALIAS" -d "$DB_NAME" -U "${MIGRATOR_DB_USER:?falta MIGRATOR_DB_USER}" -N -b -i "$script"
    count=$((count + 1))
  done
  shopt -u nullglob
  log "migraciones aplicadas: $count"
}

wait_ready() { # <host>
  local host="$1" waited=0
  while ((waited < READY_WAIT_SECONDS)); do
    if remote "$host" "curl -fsS --max-time 3 '$READY_URL' >/dev/null"; then
      log "$host: /health/ready correcto"
      return 0
    fi
    sleep 5
    waited=$((waited + 5))
  done
  return 1
}

cmd_desplegar() { # <imagen@sha256:...> <A|B>
  local image_ref="${1:-}" domain="${2:-}" host hosts
  valid_digest_ref "$image_ref" || die "la imagen debe indicarse por resumen"
  hosts="$(hosts_of "$domain")"
  for host in $hosts; do
    log "dominio $domain, $host: cambiando al resumen $(digest_of "$image_ref")"
    # El ayudante del anfitrion baja la imagen, guarda la anterior y escribe la nueva (la referencia
    # ya se valido arriba: solo resumen).
    remote "$host" "sudo /usr/local/sbin/hpp-set-image '$image_ref'"
    remote "$host" "sudo systemctl restart hpp-api"
    if ! wait_ready "$host"; then
      die "$host no quedo sano en ${READY_WAIT_SECONDS}s: NO se continua con el otro dominio. Revierta con: deploy-agent.sh revertir $domain"
    fi
  done
}

cmd_revertir() { # <A|B>
  local domain="${1:-}" host hosts
  hosts="$(hosts_of "$domain")"
  for host in $hosts; do
    log "dominio $domain, $host: volviendo al resumen anterior"
    remote "$host" "sudo /usr/local/sbin/hpp-set-image --revert" || die "$host no tiene un resumen anterior guardado"
    remote "$host" "sudo systemctl restart hpp-api"
    wait_ready "$host" || die "$host no quedo sano tras revertir: pase al manual de reversion (paso 4)"
  done
  log "reversion terminada; verifique la prueba de humo y las alarmas ANTES de reabrir el trafico"
}

cmd_ejecutar() { # <imagen-ecr@sha256:...> <registro-de-cambio.md>
  local ecr_ref="${1:-}" change="${2:-}"
  need_config REGISTRY_URI
  cmd_aprobar "$change"
  cmd_traer "$ecr_ref"
  local approved
  approved="$(cut -d' ' -f1 "$STATE_DIR/approved-image")"
  cmd_respaldar
  cmd_migrar
  cmd_desplegar "$approved" A
  cmd_desplegar "$approved" B
  log "despliegue terminado. Falta: prueba de humo de contrato por la direccion virtual y revisar AL-03, AL-04 y AL-05 durante 30 min; registre el resultado en $change"
}

cmd_estado() {
  local domain host hosts
  for domain in A B; do
    hosts="$(hosts_of "$domain")"
    for host in $hosts; do
      printf '%s dominio %s: ' "$host" "$domain"
      remote "$host" "sudo /usr/local/sbin/hpp-set-image --show 2>/dev/null; sudo systemctl is-active hpp-api" | paste -sd ' ' -
    done
  done
}

cmd_ayuda() {
  cat <<'TXT'
Ordenes:
  aprobar   <registro-de-cambio.md>          Comprueba que el registro de cambio trae «Aprobado por: <nombre>».
  traer     <ecr@sha256:...>                 Baja de ECR (solo lectura) y copia al registro institucional (skopeo).
  respaldar                                  Respaldo completo previo en la replica primaria.
  migrar                                     Aplica los scripts de esquema con hpp_migrator.
  desplegar <registro@sha256:...> <A|B>      Cambia la unidad systemd de un dominio y espera /health/ready.
  revertir  <A|B>                            Vuelve al resumen anterior del dominio.
  ejecutar  <ecr@sha256:...> <registro.md>   aprobar, traer, respaldar, migrar, dominio A y dominio B.
  estado                                     Resumen en uso y estado de cada anfitrion.
TXT
}

main() {
  local order="${1:-ayuda}"
  shift || true
  case "$order" in
    aprobar) cmd_aprobar "$@" ;;
    traer) cmd_traer "$@" ;;
    respaldar) cmd_respaldar "$@" ;;
    migrar) cmd_migrar "$@" ;;
    desplegar) cmd_desplegar "$@" ;;
    revertir) cmd_revertir "$@" ;;
    ejecutar) cmd_ejecutar "$@" ;;
    estado) cmd_estado "$@" ;;
    ayuda | -h | --help) cmd_ayuda ;;
    *) cmd_ayuda >&2; die "orden desconocida: $order" ;;
  esac
}

main "$@"
