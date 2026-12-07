# Incidente — <título corto>

> Copie este archivo a `docs/incidentes/AAAA-MM-DD-titulo.md`. Lo abre quien reciba la alarma o el
> reporte y lo completa el líder del incidente. Es un **post mortem sin culpas**: describe qué
> pasó y qué se corrige, no quién se equivocó.
>
> Severidades 1 y 2: el post mortem se completa dentro de **5 días hábiles**.
>
> **No escriba aquí** datos de pacientes, correos, contraseñas, llaves, direcciones reales ni
> nombres de servidores. Este archivo se versiona.

**Fecha de inicio:** AAAA-MM-DD hh:mm (hora de Bogotá)
**Severidad:** 1 | 2 | 3
**Estado:** abierto | mitigado | resuelto | cerrado
**Líder del incidente:** <nombre>
**Comunicaciones (Fundación):** <nombre>
**Alarma que lo detectó:** AL-__ | reporte de <quién>

## Severidades (referencia)

| Sev. | Criterio | Reconocer | Actualizar |
|---|---|---|---|
| 1 | Servicio no disponible más de 1 h, o riesgo de integridad o de datos personales | 30 min | cada hora |
| 2 | Degradación sostenida (percentil 95 > 2 s por 30 min, o sincronización fallando en varias instalaciones) | 2 h hábiles | cada 4 h |
| 3 | Caso aislado o molestia sin urgencia | siguiente día hábil | al resolver |

## 1. Resumen

<Dos o tres frases: qué se vio, a quién afectó y cuánto duró.>

## 2. Impacto

- **Qué dejó de funcionar o funcionó mal:** <...>
- **Duración:** <...>
- **Datos:** ¿hubo pérdida o exposición? sí | no. Si «sí»: <qué, cuánto, y a quién se avisó>
- **Las apps:** la app sigue completa sin red y reintenta; ¿alguna instalación quedó con operaciones sin sincronizar? <sí | no>

## 3. Línea de tiempo (hora de Bogotá)

| Hora | Qué ocurrió |
|---|---|
| hh:mm | Detección (alarma o reporte) |
| hh:mm | Reconocimiento |
| hh:mm | Clasificación de severidad |
| hh:mm | Mitigación (reversión, recuperación u otra) |
| hh:mm | Comunicación a la Fundación |
| hh:mm | Resolución |

## 4. Causa raíz

<La causa de fondo, no el síntoma. Si hay varias causas contribuyentes, enuméreelas.>

## 5. Qué funcionó y qué no

- **Funcionó:** <...>
- **No funcionó o faltó:** <alarmas que no saltaron, pasos que no estaban en el manual, ...>

## 6. Acciones correctivas

| # | Acción | Responsable | Fecha límite | Estado |
|---|---|---|---|---|
| 1 | <...> | <nombre> | AAAA-MM-DD | abierta |

> Las acciones se siguen hasta cerrarse. Un cambio de código, de configuración o de infraestructura
> sale por su propio registro de cambio (`docs/cambios/`).

## 7. Cierre

- **Fecha de cierre:** AAAA-MM-DD
- **Revisado por:** <nombre>
