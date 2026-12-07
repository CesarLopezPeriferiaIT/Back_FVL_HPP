#!/usr/bin/env bash
# Retencion de respaldos: 35 dias de diarios (completos y registros) y 12 mensuales.
#
# Se ejecuta en el servidor donde esta la carpeta de respaldos, despues de cada respaldo completo
# (unidad `hpp-backup@full`, ExecStartPost). Hace tres cosas, en este orden:
#   1. Si es el primer completo del mes y aun no hay uno mensual, lo copia a  <carpeta>/monthly/.
#   2. Borra de <carpeta>/full y <carpeta>/log lo que tenga mas de 35 dias.
#   3. En <carpeta>/monthly deja los 12 mas recientes.
# Nunca borra nada si en <carpeta>/full no hay al menos un respaldo completo de menos de 35 dias:
# un fallo de los respaldos no debe terminar borrando los ultimos buenos.
#
# Uso:  retention.sh <carpeta-de-respaldos> [--simular]
#
# @author Jorge Vidal Orozco
# @version 1.0.0

set -euo pipefail

DAILY_DAYS=35
MONTHLY_KEEP=12

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

folder="${1:-}"
simular=false
[[ "${2:-}" == "--simular" ]] && simular=true
[[ -n "$folder" && -d "$folder" ]] || die "uso: retention.sh <carpeta-de-respaldos> [--simular]"
[[ -d "$folder/full" && -d "$folder/log" ]] || die "faltan las subcarpetas full/ y log/ en $folder"
mkdir -p "$folder/monthly"

run() { if $simular; then printf '[simulacion] %s\n' "$*"; else "$@"; fi; }

# Guarda de seguridad: debe existir un completo reciente.
reciente="$(find "$folder/full" -maxdepth 1 -name '*.bak' -mtime -"$DAILY_DAYS" | head -n 1)"
[[ -n "$reciente" ]] || die "no hay un respaldo completo de los ultimos $DAILY_DAYS dias: no se borra nada"

# 1. Copia mensual (el primer completo de cada mes).
mes="$(date -u +%Y%m)"
if ! ls "$folder/monthly"/*"_${mes}"*.bak >/dev/null 2>&1; then
  primero="$(find "$folder/full" -maxdepth 1 -name "*_FULL_${mes}*.bak" | sort | head -n 1)"
  if [[ -n "$primero" ]]; then
    destino="$folder/monthly/$(basename "${primero/_FULL_/_MENSUAL_}")"
    printf 'copia mensual: %s\n' "$destino"
    run cp -p "$primero" "$destino"
  fi
fi

# 2. Diarios con mas de 35 dias.
while IFS= read -r archivo; do
  printf 'borrando: %s\n' "$archivo"
  run rm -f -- "$archivo"
done < <(find "$folder/full" "$folder/log" -maxdepth 1 -type f \( -name '*.bak' -o -name '*.trn' \) -mtime +"$DAILY_DAYS")

# 3. Mensuales: los 12 mas recientes.
while IFS= read -r archivo; do
  printf 'borrando mensual: %s\n' "$archivo"
  run rm -f -- "$archivo"
done < <(find "$folder/monthly" -maxdepth 1 -type f -name '*.bak' | sort -r | tail -n +"$((MONTHLY_KEEP + 1))")
