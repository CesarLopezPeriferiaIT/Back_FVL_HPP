# Registro de cambio — <título corto>

> Copie este archivo a `docs/cambios/AAAA-MM-DD-titulo.md` (por ejemplo `2026-12-06-despliegue.md`)
> y llénelo **antes** de tocar `qas` o `prd`. Un cambio sin registro aprobado no se despliega: el
> agente de despliegue (`infra/deploy/deploy-agent.sh`) se niega.
>
> **No escriba aquí** datos de pacientes, contraseñas, llaves, direcciones reales ni nombres de
> servidores. Este archivo se versiona.

**Fecha:** AAAA-MM-DD
**Ambiente:** qas | prd
**Tipo:** normal | emergencia
**Solicita:** <nombre> (Periferia IT)
**Revisado por:** <nombre de otra persona del equipo>
**Aprobado por:** pendiente

> `Aprobado por:` lo escribe la persona que designe la Fundación (o, en una emergencia, el líder
> técnico, y se registra dentro de 24 horas). Mientras diga `pendiente`, el agente no despliega.

## 1. Qué cambia

<Qué se despliega o se modifica, en una o dos frases. Versión o etiqueta (`vX.Y.Z`) y, para una
imagen, su **resumen** (`sha256:...`), que sale de `reports/image-digest.txt` de la compilación.>

## 2. Por qué

<Historia de usuario, defecto o necesidad que lo motiva. Enlace a la solicitud si existe.>

## 3. Riesgo

- **Qué puede salir mal:** <...>
- **A quién afecta si sale mal:** <las apps de los hospitales | solo el equipo | nadie>
- **Nivel:** bajo | medio | alto

## 4. Pruebas hechas

- [ ] Canalización verde (tipos, lint, pruebas, propiedades, auditoría de dependencias).
- [ ] Probado en `qas` con la **misma imagen por resumen**: contrato y humo.
- [ ] <Otra prueba específica del cambio>

## 5. Migración de base de datos (si aplica)

- **Scripts:** <`db/init/NN-...sql`>
- **Compatible con la versión anterior del servicio:** sí | no (si es «no», no se despliega así)
- **Reversa de emergencia:** <script o pasos>
- **Ensayada en `qas`:** sí | no

## 6. Nota de reversa

<Cómo se vuelve atrás: resumen anterior de la imagen (el que está hoy en uso) y qué más hay que
restaurar. Manual: `docs/runbooks/reversion.md`.>

- **Resumen anterior:** `sha256:...`

## 7. Ventana

- **Fecha y hora:** <domingo 02:00–04:00, hora de Bogotá, avisada 48 h antes> | <emergencia fuera de ventana>
- **Aviso enviado a:** <persona de la Fundación> el AAAA-MM-DD

## 8. Resultado (se llena después)

- **Hora de inicio / fin:**
- **Dominio A sano (`/health/ready`):** sí | no
- **Dominio B sano (`/health/ready`):** sí | no
- **Prueba de humo de contrato por la dirección virtual:** pasó | falló
- **AL-03, AL-04 y AL-05 revisadas durante 30 min:** sin alarmas | alarmas: <cuáles>
- **¿Se revirtió?** no | sí — causa: <...>
- **Incidente abierto:** no | `docs/incidentes/AAAA-MM-DD-titulo.md`
