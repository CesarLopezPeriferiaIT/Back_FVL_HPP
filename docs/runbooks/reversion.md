# Manual de reversión

Cómo volver a la versión anterior cuando un despliegue sale mal. **Revertir es siempre una decisión
válida**: es mejor revertir y entender después que insistir. Está escrito para seguirse paso a paso.

> **Estado:** nunca se ha ejecutado contra servidores reales; se ensaya en `qas` con una imagen
> defectuosa de prueba (escenario S2 de `docs/resiliencia/plan-de-resiliencia.md`).

## Cuándo revertir

- Un dominio no queda sano (`/health/ready`) después del despliegue.
- Saltan AL-03 (errores 5xx), AL-04 (lentitud) o AL-05 (servicio no listo) por causa del despliegue.
- La prueba de humo de contrato falla.
- En cualquier duda razonable dentro de los 30 minutos posteriores al despliegue.

## Pasos

1. **Suspenda el despliegue en curso.** Si el agente sigue corriendo, deténgalo (`Ctrl+C`). Si falló
   en el dominio A, **no despliegue el B**.
2. **Avise** al líder del incidente y a la Fundación (comunicaciones). Si el servicio está caído más
   de 1 h o hay riesgo para los datos, es severidad 1: abra el incidente (`docs/incidentes/plantilla.md`).
3. **Revierta cada dominio al resumen anterior**, primero el que falló y después el otro si ya se
   había cambiado. Desde el servidor del agente y la carpeta `infra/deploy`:
   ```
   ./deploy-agent.sh revertir A
   ./deploy-agent.sh revertir B
   ```
   Cada orden vuelve la unidad `hpp-api` del dominio al resumen anterior guardado en el anfitrión
   (el registro institucional conserva al menos cinco), la reinicia y espera `/health/ready`.
4. **Compruebe el estado:** `./deploy-agent.sh estado` muestra, por anfitrión, la imagen en uso y si
   la unidad está activa. El resumen en uso debe ser el **anterior** que anotó en el registro de cambio.
5. **Datos.** Normalmente **no se revierten**: las migraciones son compatibles con la versión
   anterior del servicio. Solo si la migración dañó datos: aplique su script de reversa (registrado
   en el cambio) o restaure la copia previa del paso 2 del despliegue (`restauracion.md`), con el DBA.
6. **Verifique antes de reabrir el tráfico:** `/health/ready` en A y en B y por la dirección virtual,
   prueba de humo de contrato y las alarmas AL-03, AL-04 y AL-05 sin saltar.
7. **Registre** en el registro de cambio: causa probable, hora, resumen restaurado y acciones. Si fue
   severidad 1 o 2, complete el post mortem en 5 días hábiles.

## Qué hacer si la reversión no funciona

- `revertir` dice que no hay un resumen anterior guardado → ese anfitrión no tiene historial; indique
  el resumen anterior a mano con el ayudante del anfitrión (`sudo /usr/local/sbin/hpp-set-image
  <repositorio>@sha256:<64 caracteres>` y luego `sudo systemctl restart hpp-api`) y anótelo.
- El dominio sigue sin quedar sano con el resumen anterior → el problema puede no ser la imagen
  (base, secretos, red). Revise `/health/ready` en el otro dominio, la base (AL-15) y los secretos
  (`infra/deploy/README.md`, sección 4). Es severidad 1: escale al líder técnico.
- Con un dominio sano, el WAF atiende con ese; **no toque el otro hasta entender la causa**.
