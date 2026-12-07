# Alarmas del servicio HPP (AL-01 a AL-16)

> Definición de las alarmas que el servicio y su plataforma deben tener activas antes de pasar a
> producción. La herramienta de monitoreo la elige la Fundación; este documento fija **qué** se
> vigila, **desde dónde** y **qué se hace**, para que se traduzca a esa herramienta sin perder
> nada. El tablero se mantiene como código en la herramienta de la Fundación.
>
> Origen del diseño: `aidlc-docs/construction/uow-hu-01/nfr-design/nfr-design-patterns.md` (AL-01 a
> AL-14) e `infrastructure-design/infrastructure-design.md` (AL-15 y AL-16).
> Responsable de mantener este archivo: equipo de backend de Periferia IT.

## 1. Cómo leer la tabla

- **Severidad** 1, 2 o 3 según el proceso de incidentes (`docs/runbooks/` y
  `docs/incidentes/plantilla.md`): 1 = servicio caído o riesgo de pérdida de datos, atención
  inmediata y aviso a la Fundación; 2 = degradación, el mismo día; 3 = riesgo futuro, dentro de la
  semana.
- **Fuente**: de dónde sale la señal. Los campos citados son los del registro del servicio
  (`mensaje`, `estado`, `ruta`, `duracionMs`, `uuidUsuario`, …) o del proxy (`status`, `path`,
  `request_time`, `remote_addr`, …); ambos llegan al servicio central con `ambiente` y `anfitrion`.
- **Destinatarios**: correo del equipo y canal de guardia designados por la Fundación y Periferia IT
  (**pendiente de confirmar**; ver `infrastructure-design.md`, sección 9). Toda alarma entra por el
  proceso de incidentes.
- Ninguna alarma lleva datos de pacientes: el servicio no los recibe ni los registra.

## 2. Alarmas

| ID | Qué vigila | Umbral y ventana | Sev. | Fuente | Primera respuesta |
|---|---|---|---|---|---|
| AL-01 | Fallos de autenticación | 5 fallos en 5 min por usuario (`uuidUsuario`) o por origen (`remote_addr`) | 2 | Registro por solicitud: `mensaje = http.peticion`, `estado = 401` en rutas de autenticación | Revisar si es una prueba de adivinación de PIN o un fallo de la app; bloquear el origen en el WAF si es ataque |
| AL-02 | Rechazos por permisos | 10 respuestas `403` en 5 min | 2 | Registro por solicitud: `estado = 403` | Revisar la clave de API de la app y las cuentas desactivadas |
| AL-03 | Errores del servidor | 2 % de respuestas `5xx` sobre el total en 5 min | 2 | Proxy: `status >= 500` sobre todas | Mirar `hpp.base_no_disponible` y `Error interno`; si hay una versión nueva, **revertir** (`docs/runbooks/reversion.md`) |
| AL-04 | Lentitud | Percentil 95 de `duracionMs` mayor de 2 s durante 10 min | 2 | Registro por solicitud: `duracionMs` | Revisar el grupo de conexiones (AL-11) y la base |
| AL-05 | Servicio no listo | `/health/ready` fallando 2 veces seguidas | 1 | Sondas del WAF y la interna (`/health/ready` en la raíz del proxy) | Revisar base y grupo de disponibilidad (AL-15); `docs/runbooks/` |
| AL-06 | Servicio no visible desde fuera | Vigilancia sintética (`/backend/prd/v1/health/ready`) fallando 2 min seguidos | 1 | Canario externo de CloudWatch Synthetics (`canary/`) | Distinguir caída real de caída del WAF o del enlace; avisar a la Fundación |
| AL-07 | Respaldo completo vencido | Respaldo completo diario sin ejecutarse en 26 h | 1 | Trabajo `hpp-backup@full` (estado de la unidad y registro de respaldos de SQL Server) | Ejecutar el respaldo a mano y revisar el espacio (AL-10) y el rol de respaldo |
| AL-08 | Respaldo del registro de transacciones vencido | Sin ejecutarse en 2 h (la mitad del RPO de 4 h) | 1 | Trabajo `hpp-backup@log` | Igual que AL-07; si el registro no se respalda, crece y llena el disco |
| AL-09 | Restauración de prueba vencida | Restauración de prueba trimestral sin acta en 100 días | 3 | `docs/resiliencia/registro-pruebas.md` (fecha de la última acta) | Programar la prueba con la Fundación (`infra/dr/README.md`) |
| AL-10 | Espacio en disco | Espacio libre del volumen de datos o de respaldos bajo 20 % | 2 | Agente de monitoreo del anfitrión y de la base | Liberar o ampliar; revisar la retención de respaldos |
| AL-11 | Grupo de conexiones | Uso del grupo de conexiones al 80 % (`grupoEnUso` / `grupoTamano`) | 2 | `mensaje = runtime.stats` | Revisar consultas lentas; subir `DB_POOL_MAX` solo con visto bueno del DBA |
| AL-12 | Certificado TLS | Menos de 30 días para vencer | 2 | Vigilancia de fecha de vencimiento del certificado (WAF y proxy) | Pedir la renovación a la Fundación |
| AL-13 | Rotación de secretos | Secreto con rotación vencida | 3 | Calendario de rotación del gestor de secretos | Rotar según el calendario y anotar el cambio en `docs/cambios/` |
| AL-14 | Redundancia perdida | Un solo nodo de servicio sano en el WAF | 3 | Conteo de instancias sanas en el WAF | Reponer la instancia caída; mientras tanto no desplegar |
| AL-15 | Grupo de disponibilidad | Grupo **no sincronizado** o conmutó a la secundaria | 1 | Estado del grupo de disponibilidad de SQL Server (réplicas y sincronización) | Incidente severidad 1; revisar el nodo caído o el desfase; **no** hacer conmutación manual sin el DBA |
| AL-16 | Copia de respaldos | La copia de respaldos fuera del servidor falló | 1 | Registro del trabajo de copia al repositorio de respaldos | Reintentar; un respaldo que no sale del servidor no sirve ante la pérdida del anfitrión |

## 3. Reglas comunes

1. **Una alarma sin silenciar un día completo es un incidente**: se registra en `docs/incidentes/`.
2. **Ninguna alarma se desactiva por ruido**: se ajusta el umbral con un cambio registrado en
   `docs/cambios/`.
3. **Las alarmas 5 y 6 no dependen del servicio vigilado**: salen de sondas externas al proceso
   (WAF, sonda interna y canario) para que se disparen aunque el servicio esté muerto.
4. **Las alarmas 7, 8 y 16 vigilan que algo ocurra**, no que algo falle: se evalúan por ausencia de
   la señal esperada en su ventana.
5. **Durante la ventana de despliegue** (domingo 02:00–04:00, hora de Bogotá, avisada 48 h antes) no
   se silencia ninguna alarma de severidad 1; el despliegue se revisa contra AL-03, AL-04 y AL-05
   durante 30 minutos después de cada dominio.

## 4. Lo que falta por confirmar con la Fundación

- Herramienta de monitoreo y de registros (define cómo se escriben estas consultas).
- Destinatarios y canal de guardia.
- Si se admiten sondas externas (AL-06). Si no, queda solo la sonda interna y se documenta.
