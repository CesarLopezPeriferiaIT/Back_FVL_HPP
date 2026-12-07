#!/usr/bin/env bash
# Empaqueta el canario con la estructura que exige CloudWatch Synthetics
# (nodejs/node_modules/<archivo>.js) en `hpp-ready-canary.zip`. No sube nada a AWS.
#
# Uso:  bash infra/observability/canary/build-canary-zip.sh
#
# @author Jorge Vidal Orozco
# @version 1.0.0
set -euo pipefail
aqui="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
destino="${1:-${aqui}/hpp-ready-canary.zip}"
python3 - "$aqui/hpp-ready-canary.js" "$destino" <<'PY'
import sys, zipfile
fuente, destino = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(fuente, "nodejs/node_modules/hpp-ready-canary.js")
print(f"creado: {destino}")
PY
