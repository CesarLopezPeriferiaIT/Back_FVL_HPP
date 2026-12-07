# Manual de despliegue a `qas` y `prd`

Cómo se publica una versión del backend de HPP. Está escrito para quien lo hace por primera vez:
siga los pasos en orden y no se salte ninguno. El agente `infra/deploy/deploy-agent.sh` ejecuta los
pasos 1 a 5; los pasos 0, 6 y 7 son de personas.

> **Estado:** nunca se ha ejecutado contra servidores reales. El primer despliegue a `qas` es la
> prueba de este manual: anote en el registro de cambio todo lo que no coincida.
>
> **No copie contraseñas, llaves ni direcciones reales en este archivo ni en los registros de
> cambio.** Las credenciales las entrega el gestor de secretos de la Fundación.

## Antes de empezar

- Tener a mano: la **imagen aprobada por resumen** (`<repositorio>@sha256:<64 caracteres>`), que sale
  del archivo `reports/image-digest.txt` del artefacto de la compilación en CodeBuild.
- Acceso por SSH al servidor del agente (lo entrega la Fundación) y las credenciales que pide cada
  orden (`infra/deploy/README.md`, sección 3).
- Una **ventana**: domingos de 02:00 a 04:00 (hora de Bogotá), avisada con 48 horas. Una corrección
  urgente fuera de ventana usa el mismo manual con aprobación de emergencia (paso 0).

## Paso 0 — Registro de cambio aprobado

1. Copie `docs/cambios/plantilla.md` a `docs/cambios/AAAA-MM-DD-titulo.md`.
2. Llénelo: qué cambia, por qué, riesgo, pruebas, **nota de reversa** (con el resumen anterior que
   está hoy en uso) y, si hay migración, su script de reversa.
3. Pida la revisión de otra persona del equipo.
4. Pida la aprobación de la persona designada por la Fundación. Ella (o usted, con su indicación por
   escrito) cambia `Aprobado por: pendiente` por su nombre. Una emergencia la aprueba el líder
   técnico y se registra dentro de 24 horas.
5. Avise la ventana a la Fundación con 48 horas de antelación.

> Si `Aprobado por:` sigue en `pendiente`, el agente no continúa.

## Paso 1 — Traer la imagen

El agente baja de ECR la imagen por resumen (credencial de solo lectura) y la copia al registro
institucional con `skopeo copy --preserve-digests`; comprueba que el resumen **no cambió**. La imagen
solo se identifica por resumen: nunca por etiqueta.

## Paso 2 — Copia previa

El agente hace un **respaldo completo de la base inmediatamente antes** del despliegue y deja que
el respaldo del registro de transacciones siga al día (alarmas AL-07 y AL-08 sin saltar). Si el
respaldo falla, **el despliegue se detiene**: no se despliega sin copia previa.

## Paso 3 — Migración (solo si el cambio la tiene)

`hpp_migrator` aplica los scripts numerados. Deben ser compatibles con la versión anterior del
servicio (patrón expandir y luego contraer), de modo que una reversión de la imagen no obligue a
revertir datos. Se ensayó antes en `qas`.

## Paso 4 — Dominio A

El agente cambia la unidad `hpp-api` del dominio A al resumen aprobado, la reinicia (el servicio
termina con SIGTERM y espera hasta 15 s) y **espera `/health/ready` correcto**. Si no queda sano
dentro del tiempo de espera, **no continúa con el dominio B**: ver `reversion.md`.

## Paso 5 — Dominio B

Igual que el A, solo cuando el A está sano. Así el WAF nunca se queda sin instancia.

## Paso 6 — Verificación (la hace una persona, 30 minutos)

1. **Sondas:** `/health/ready` correcto en A y en B y por la dirección virtual del WAF.
2. **Prueba de humo de contrato** por la dirección virtual, con una app de prueba o con las pruebas
   de contrato contra la dirección de `prd` (solo datos sintéticos): iniciar sesión y sincronizar una
   atención de prueba.
3. **Alarmas:** mire AL-03 (errores 5xx), AL-04 (lentitud) y AL-05 (servicio no listo) durante **30
   minutos**. Si salta cualquiera por causa del despliegue → `reversion.md`.
4. **Redundancia:** AL-14 (un solo nodo sano) no debe estar activa.

## Paso 7 — Registrar el resultado

Llene la sección «Resultado» del registro de cambio: horas, estado de A y de B, humo, alarmas,
si se revirtió y si se abrió un incidente. Anote también el **nuevo resumen en uso** y el anterior.
Si algo del procedimiento no coincidió con la realidad, corrija este manual en el mismo cambio.

## Si algo falla

- Un dominio no queda sano → `docs/runbooks/reversion.md`.
- Falla el respaldo previo → se detiene el despliegue; avise a la Fundación (puede ser AL-07 o AL-16).
- Falla la migración → no se cambia la imagen; revise el script con el DBA y, si dañó datos, aplique su
  reversa o la restauración de `restauracion.md`.
- Severidad 1 o 2 → abra un incidente (`docs/incidentes/plantilla.md`).
