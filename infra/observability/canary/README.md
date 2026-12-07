# Canario externo (AL-06)

Vigila desde fuera del centro de datos que el servicio de producción responde `200` en
`/backend/prd/v1/health/ready`, una vez por minuto, con AWS CloudWatch Synthetics en `us-east-1`.
Si falla 2 minutos seguidos se dispara **AL-06** (severidad 1). Solo viaja el estado del servicio:
sin credenciales, sin cuerpos, sin datos de pacientes.

Si la Fundación no admite sondas externas, no se despliega nada de esta carpeta: queda solo la
sonda interna (AL-05) y se documenta en `docs/resiliencia/`.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `hpp-ready-canary.js` | Código del canario (una sola consulta GET, sin registrar cabeceras ni cuerpos). |
| `build-canary-zip.sh` | Lo empaqueta en `hpp-ready-canary.zip` con la estructura que exige Synthetics. |
| `canary.yml` | Plantilla de CloudFormation: rol, canario y la alarma AL-06. |

## Lo que valida quien despliega (no se ha ejecutado)

Esta carpeta se escribió sin acceso a AWS. Antes de usarla:

1. Revise que `RuntimeVersion` de `canary.yml` sea una versión vigente de Synthetics en la consola
   de AWS (las antiguas se retiran).
2. Valide la plantilla: `aws cloudformation validate-template --template-body file://canary.yml`
   (o `cfn-lint canary.yml`).
3. Pruebe el canario una vez y revise el resultado antes de dejar la alarma activa.

## Pasos de despliegue (desde cero)

1. Abra una terminal en la carpeta `Back_FVL_HPP`.
2. Genere el zip: `bash infra/observability/canary/build-canary-zip.sh`.
3. Súbalo al bucket de código que designe la Fundación:
   `aws s3 cp infra/observability/canary/hpp-ready-canary.zip s3://<bucket-de-codigo>/hpp-ready-canary.zip`
4. Cree el canario y la alarma (reemplace los valores entre `<>` por los que entregue la
   Fundación; no los guarde en el repositorio):
   ```
   aws cloudformation deploy \
     --region us-east-1 \
     --stack-name hpp-canary-prd \
     --template-file infra/observability/canary/canary.yml \
     --capabilities CAPABILITY_IAM \
     --parameter-overrides \
       HppHost=<nombre-del-servicio> \
       CodeBucket=<bucket-de-codigo> \
       ArtifactsBucket=<bucket-de-resultados> \
       AlarmTopicArn=<arn-del-tema-sns>
   ```
5. En la consola de CloudWatch → Synthetics Canaries, compruebe que `hpp-ready-prd` corre cada
   minuto y que el último resultado es **Passed**.
6. Anote el cambio en `docs/cambios/` (plantilla en `docs/cambios/plantilla.md`).
