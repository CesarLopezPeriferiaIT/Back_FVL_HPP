# Registro de pruebas de resiliencia

Una fila por prueba ejecutada. **Es la evidencia** de que el servicio se recupera como dice
`plan-de-resiliencia.md`; la fecha de la última restauración de prueba alimenta la alarma AL-09
(vencida a los 100 días).

> **No escriba aquí** datos de pacientes, contraseñas, llaves, direcciones reales ni nombres de
> servidores. Este archivo se versiona.

**Resultado:** `pasó` | `no pasó` | `parcial`. Una prueba que no pasó abre un incidente
(`docs/incidentes/plantilla.md`) o una acción correctiva con responsable y fecha.

## 1. Pruebas requeridas antes de abrir `prd`

| Prueba | Escenario | Ambiente | Estado | Fecha | Resultado | Registro |
|---|---|---|---|---|---|---|
| Restauración de prueba (RTO < 8 h, RPO < 4 h) | — | Entorno aislado de restauración | pendiente | | | |
| Despliegue y reversión completos con imagen defectuosa | S2 | qas | pendiente | | | |
| Base caída y recuperación | S1 | qas | pendiente | | | |
| Caída de un proceso y reinicio | — | qas | pendiente | | | |
| Sistema de archivos de solo lectura | — | qas | pendiente | | | |
| Rotación de un secreto | S6 | qas | pendiente | | | |
| Certificado de vigencia corta y alarma AL-12 | S4 | qas | pendiente | | | |
| Respaldo dañado a propósito rechazado por la verificación | S5 | qas | pendiente | | | |
| Reglas de red (solo los flujos previstos) | — | qas y prd | pendiente | | | |
| Caída de un dominio de falla completo | — | prd (ventana) | pendiente | | | |
| Caída del perímetro | S7 | prd (ventana) | pendiente | | | |
| Carga de 50 sincronizaciones simultáneas | — | prd (ventana) | pendiente | | | |
| Canario externo y alarma AL-06 | — | prd | pendiente | | | |

## 2. Pruebas periódicas

| Prueba | Frecuencia | Última | Próxima | Resultado | Registro |
|---|---|---|---|---|---|
| Restauración de prueba | Trimestral | — | | | |
| Caída de un dominio de falla | Semestral | — | | | |
| Base caída (S1) | Semestral | — | | | |
| Rotación de un secreto (S6) | Semestral | — | | | |
| Caída del perímetro (S7) | Anual | — | | | |
| Reconstrucción desde el código | Anual | — | | | |

## 3. Detalle de cada ejecución

> Copie este bloque por cada prueba ejecutada y quite la fila «pendiente» de arriba.

### AAAA-MM-DD — <prueba> (<escenario>)

- **Ambiente:**
- **Quién la hizo / quién verificó:**
- **Respaldo o versión usada** (nombre de archivo o resumen, no su contenido):
- **Tiempo total** (si aplica, contra el RTO de 8 h):
- **Dato más reciente recuperado frente al último respaldo** (si aplica, contra el RPO de 4 h):
- **Resultado:** pasó | no pasó | parcial
- **Hallazgos:**
- **Acciones correctivas** (responsable y fecha):
