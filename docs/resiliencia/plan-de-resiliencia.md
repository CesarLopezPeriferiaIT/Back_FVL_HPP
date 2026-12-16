# Plan de resiliencia del servicio HPP

Qué se espera del servicio cuando algo falla, cómo se prueba y dónde queda la evidencia. Es el
puente entre el diseño (`aidlc-docs/construction/uow-hu-01/nfr-design` e `infrastructure-design`) y
la operación. Lo ejecuta Operaciones (Fundación y Periferia IT); este documento fija los escenarios
y el registro de resultados (`registro-pruebas.md`).

> **Estado:** escrito sin acceso a la infraestructura. **Ninguna prueba se ha ejecutado todavía.**
> Las pruebas marcadas «antes de abrir» son requisito para pasar a producción.

## 1. Objetivos

| Objetivo | Valor | Cómo se comprueba |
|---|---|---|
| RTO (tiempo para volver a servir tras un desastre) | 8 horas | Restauración de prueba trimestral (`infra/dr/README.md`) |
| RPO (datos que pueden perderse tras un desastre) | 4 horas | Respaldo del registro cada hora; vigilado por AL-08 |
| Disponibilidad | Sin objetivo de «nueves»: el servicio se degrada sin romper a la app, que sigue completa sin red | Escenarios S1–S7 |
| Corte por despliegue | Segundos por dominio (uno y luego el otro) | Prueba de despliegue y reversión en `qas` |

## 2. Qué sostiene la resiliencia

- **La app funciona sin red:** guarda todo en el equipo y reintenta; el servidor es idempotente, así
  que reenviar lo ya aplicado no duplica nada. Por eso una caída del servicio no detiene la atención.
- **Dos dominios de falla** en `prd` (A y B): el WAF envía todo al dominio sano y la base conmuta
  sola a la réplica del dominio vivo.
- **El servicio no depende de su disco:** sistema de archivos de solo lectura, sin estado local.
- **Respaldos cifrados** completos cada día y del registro cada hora, con copia fuera del servidor
  y prueba de restauración trimestral.
- **Reversión manual por resumen:** cada versión se identifica por el `sha256` de su imagen; se
  conservan al menos cinco.

## 3. Escenarios

Cada escenario tiene su prueba. «Dónde» indica el ambiente; «Cuándo», la frecuencia.

### S1 — Base de datos caída

- **Qué se espera:** `/health/ready` devuelve `503` con `Retry-After`; las peticiones que necesitan la
  base responden `503` con `Retry-After`; la app sigue completa, deja sus operaciones en cola y
  reintenta con espera creciente; al volver la base, el servicio se recupera sin reiniciarse.
- **Alarmas:** AL-05, AL-15 (si es el grupo de disponibilidad).
- **Prueba:** detener la base en `qas` unos minutos con tráfico sintético; comprobar el `503`, que no
  haya reinicios del servicio y que, al volver la base, `/health/ready` responda `200` en segundos.
- **Dónde / cuándo:** `qas`, antes de abrir `prd` y luego semestral.

### S2 — Imagen defectuosa

- **Qué se espera:** el despliegue de un dominio no deja sano a ese dominio; el agente **no continúa**
  con el otro; se revierte al resumen anterior (`docs/runbooks/reversion.md`).
- **Alarmas:** AL-03, AL-04, AL-05.
- **Prueba:** desplegar en `qas` una imagen defectuosa de prueba (que no llegue a `/health/ready`) y
  revertir. Medir cuánto tarda.
- **Dónde / cuándo:** `qas`, antes de abrir `prd` y en cada cambio del procedimiento.

### S3 — Pérdida de la llave de la base local del equipo

- **Qué se espera:** (lado app) la base cifrada local queda en cuarentena y se crea una base nueva;
  lo que no se había sincronizado se pierde en ese equipo (riesgo aceptado, con aviso claro a la
  persona). El servidor no interviene.
- **Prueba:** ver las pruebas de la app (`manual-verification-device.md` del repositorio de
  documentación, escenario de llave perdida).
- **Dónde / cuándo:** dispositivo de prueba, antes del primer lanzamiento.

### S4 — Certificado vencido

- **Qué se espera:** AL-12 avisa 30 días antes; si venciera, el servicio sería inaccesible para las
  apps (sin fijar el certificado en la app, basta renovarlo y recargar el proxy).
- **Alarmas:** AL-12.
- **Prueba:** simulación en `qas` con un certificado de vigencia corta: la alarma debe saltar con 30
  días; renovar y recargar nginx (`systemctl reload nginx`) sin corte.
- **Dónde / cuándo:** `qas`, una vez antes de abrir `prd`.

### S5 — Respaldo corrupto

- **Qué se espera:** `RESTORE VERIFYONLY ... WITH CHECKSUM` falla al terminar el respaldo, el trabajo
  termina con error y alarma (AL-07 o AL-08); se usa el respaldo anterior; la retención nunca borra
  si no hay un completo reciente.
- **Alarmas:** AL-07, AL-08, AL-16.
- **Prueba:** en la restauración de prueba trimestral, probar también con el respaldo anterior; en
  `qas`, dañar a propósito una copia y comprobar que la verificación la rechaza.
- **Dónde / cuándo:** `qas` y entorno de restauración; trimestral.

### S6 — Secreto comprometido

- **Qué se espera:** se rota el secreto en el gestor, se vuelve a crear con `podman secret create
  --replace` en cada anfitrión y se reinicia la unidad: **no cambia código ni imagen**. Un secreto
  de acceso en HS256 (`JWT_ACCESS_SECRET`, obsoleto) cierra las sesiones vigentes. Con RS256, una llave
  privada de login comprometida se reemplaza por un par nuevo (`kid` nuevo en el JWKS): los tokens
  firmados con la llave anterior dejan de valer en cuanto se retira de la lista de llaves públicas.
- **Alarmas:** AL-13 (rotación vencida).
- **Prueba:** rotar el secreto en `qas` siguiendo `infra/deploy/README.md` (sección 4) y medir el
  tiempo; verificar que el servicio vuelve a `/health/ready` y que las apps vuelven a iniciar sesión.
- **Dónde / cuándo:** `qas`, antes de abrir `prd` y semestral.

### S7 — Caída del perímetro (WAF)

- **Qué se espera:** las apps no llegan al servicio pero siguen completas sin red y reintentan; al
  volver el perímetro, sincronizan. No hay pérdida de datos.
- **Alarmas:** AL-06 (el canario externo también falla), AL-05 (la sonda interna sigue bien: eso
  distingue «cayó el perímetro» de «cayó el servicio»).
- **Prueba:** con la Fundación, sacar el WAF de la ruta unos minutos en una ventana, con una app de
  prueba en uso; comprobar el reintento y la sincronización al volver.
- **Dónde / cuándo:** `prd`, en ventana, antes de abrir; luego anual.

## 4. Pruebas adicionales

| Prueba | Qué comprueba | Dónde | Cuándo |
|---|---|---|---|
| Caída de un dominio de falla completo | Conmutación automática del WAF y de la base, sin intervención | `prd`, en ventana | Antes de abrir; luego semestral |
| Caída de un proceso y reinicio | `systemd` lo levanta; la sonda lo vuelve a meter | `qas` | Antes de abrir |
| Sistema de archivos de solo lectura | El servicio no necesita escribir en disco | `qas` | Antes de abrir |
| Despliegue y reversión completos | Pasos 0 a 7 de `despliegue.md` y los de `reversion.md` | `qas` | Antes de abrir y en cada cambio del procedimiento |
| Carga de 50 sincronizaciones simultáneas (datos sintéticos) | Saturación del grupo de conexiones y esperas | `prd`, en ventana | Antes de abrir a las apps |
| Restauración de prueba | RTO, RPO y recuentos | Entorno aislado de restauración (zona de PRD) | Trimestral |
| Reconstrucción desde el código | Que `infra/` basta para recrear el servicio | `qas` | Anual |
| Reglas de red | Solo los flujos previstos en `infrastructure-design.md` | `qas` y `prd` | Antes de abrir y tras cada cambio de red |

## 5. Pérdida del centro de datos completo

Supera el RTO. Se reconstruye en otro sitio con el código de `infra/` (Ansible y contenedor) y se
restauran los respaldos de la copia fuera del edificio. **La Fundación debe confirmar que esa copia
existe y dónde está** (pendiente, `infrastructure-design.md` sección 9). Pasos: `infra/dr/README.md`
sección 3 y `docs/runbooks/restauracion.md`.

## 6. Evidencia

Cada prueba deja una fila en `registro-pruebas.md`: fecha, escenario, ambiente, quién, resultado,
tiempos, hallazgos y acciones. Una acción correctiva sale por un registro de cambio
(`docs/cambios/`); una falla real, por el proceso de incidentes (`docs/incidentes/`).
