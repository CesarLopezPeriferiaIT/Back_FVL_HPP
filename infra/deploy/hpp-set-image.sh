#!/usr/bin/env bash
# Ayudante que corre EN CADA ANFITRION (se instala como /usr/local/sbin/hpp-set-image y el rol de
# Ansible `hpp_container` lo deja listo). Es lo unico con permiso de escritura sobre la imagen en
# uso que el usuario de despliegue puede ejecutar con sudo: no recibe comandos, solo una referencia
# de imagen por resumen o una de las dos banderas de abajo.
#
#   hpp-set-image <registro/repositorio@sha256:...>   baja la imagen y la deja como imagen en uso
#   hpp-set-image --revert                            vuelve a la imagen anterior
#   hpp-set-image --show                              imprime la imagen en uso
#
# No reinicia el servicio: lo hace el agente (systemctl restart hpp-api) y espera /health/ready.
#
# @author Jorge Vidal Orozco
# @version 1.0.0

set -euo pipefail
umask 022

CONFIG_DIR="${HPP_CONFIG_DIR:-/etc/hpp}"
IMAGE_FILE="${CONFIG_DIR}/hpp-image.env"
PREV_FILE="${IMAGE_FILE}.prev"
HISTORY_FILE="${CONFIG_DIR}/image-history"
KEEP="${HPP_KEEP_DIGESTS:-5}"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

record() { # <referencia>
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" >>"$HISTORY_FILE"
  tail -n "$KEEP" "$HISTORY_FILE" >"${HISTORY_FILE}.tmp"
  mv "${HISTORY_FILE}.tmp" "$HISTORY_FILE"
}

case "${1:-}" in
  --show)
    cat "$IMAGE_FILE"
    ;;
  --revert)
    [[ -f "$PREV_FILE" ]] || die "no hay una imagen anterior guardada"
    cp -p "$PREV_FILE" "$IMAGE_FILE"
    record "$(sed -n 's/^HPP_IMAGE=//p' "$IMAGE_FILE") (reversion)"
    ;;
  "")
    die "uso: hpp-set-image <registro/repositorio@sha256:...> | --revert | --show"
    ;;
  *)
    ref="$1"
    [[ "$ref" =~ ^[A-Za-z0-9._:/-]+@sha256:[0-9a-f]{64}$ ]] || die "la imagen debe indicarse por resumen: <repositorio>@sha256:<64 hex>"
    podman pull "$ref"
    [[ -f "$IMAGE_FILE" ]] && cp -p "$IMAGE_FILE" "$PREV_FILE"
    printf 'HPP_IMAGE=%s\n' "$ref" >"${IMAGE_FILE}.tmp"
    mv "${IMAGE_FILE}.tmp" "$IMAGE_FILE"
    record "$ref"
    ;;
esac
