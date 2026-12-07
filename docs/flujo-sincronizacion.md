# Consumo del microservicio HPP desde la aplicación móvil

Esta guía describe cómo la app de hemorragia posparto (HPP) envía sus atenciones al microservicio `Back_FVL_HPP`. Las rutas de negocio usan `/backend/{ambiente}/v{version}/`; los ejemplos usan `/backend/dev/v1`. Los diagnósticos `GET /`, `GET /health` y `GET /health/ready` no llevan prefijo (también responden bajo el prefijo versionado).

El microservicio HPP **no emite credenciales**: la API Key (permiso `hpp:sync`) y el token de acceso los emite `Back_FVL_Login` (ver `Back_FVL_Login/docs/flujo-aplicacion-movil.md`). Aquí solo se verifican. Las respuestas tienen la misma forma que en login: `{"message","error","code","data"}`.

## 1. Envío de la atención (hemorragia posparto)

La app guarda cada atención en su base local y la envía al servidor cuando hay conexión. El envío es **un solo `PUT` por atención** con todos sus estados y eventos; el servidor solo agrega, nunca borra ni modifica lo ya registrado. Necesita la API Key con el permiso `hpp:sync` y el token de acceso de la persona que creó la atención.

```mermaid
sequenceDiagram
    autonumber
    participant App as Aplicación móvil
    participant Backend as Backend
    participant Base as SQL Server
    App->>App: Generar Idempotency-Key (UUID v4) para este envío
    App->>Backend: PUT /hpp/atenciones/{episodioId} con X-API-Key, Bearer, Idempotency-Key y cuerpo JSON
    Backend->>Backend: Límite por origen, API Key, Bearer, límite por instalación, cola de concurrencia
    Backend->>Backend: Leer cuerpo (máx. 1 MiB) y validar
    Backend->>Base: Transacción: bloquear la visita, comparar versión, agregar estados y eventos, guardar recibo
    alt Atención nueva
        Backend->>App: 201, data.version y estado APLICADA
    else Actualización o envío repetido con la misma clave
        Backend->>App: 200, data.version y estado APLICADA
    else La versión que la app conocía ya no es la actual
        Backend->>App: 409, data.versionServidor y data.resumen
        App->>App: Sincronizar de nuevo con la versión del servidor
    else Base ocupada o sin respuesta
        Backend->>App: 503 con Retry-After
        App->>App: Esperar lo que indica Retry-After y reintentar con la misma clave
    end
```

**Cuerpo.** `{"versionBase": <base64 de 8 bytes | null>, "atencion": {"episodioId", "visitaId", "abiertoEn", "cerradoEn", "pasoActual", "estados": [...], "eventos": [...], "auditoria": [...]}}`. `versionBase` es la `version` que devolvió el último envío aceptado (`null` en el primero). El identificador de la ruta debe ser el mismo `episodioId`. No hay ningún campo de identidad de la paciente. Un ejemplo completo está en `/api-docs.json` y en `tests/fixtures/hpp-sync-contract.json`, el archivo que comparten el backend y la app para probar el contrato.

**Datos básicos de la paciente y auditoría.** El detalle de cada evento de inicio (`inicio`) lleva `complejidad` (el nivel del hospital, igual en todos los eventos de inicio), `nacimientoFecha` (`YYYY-MM-DD`, entre 1900-01-01 y 2100-12-31) y `pesoKg` (número con un decimal, mayor que 0 y hasta 500,0); ambos pueden ser `null` mientras no se registren. El evento original no se modifica: registrar o cambiar la fecha o el peso agrega un evento de inicio **de corrección** (`corrigeEventoId` apunta al anterior; `motivoCorreccion` es `DATOS_INICIALES` la primera vez y `CAMBIO_DE_DATOS` después) y el valor vigente es el del último de la cadena. Cada cambio de un dato crítico agrega a `auditoria` un registro `{id, eventoId, campo, valorAnterior, valorNuevo, ocurridoEn}` (`campo` es `NACIMIENTO_FECHA` o `PESO_KG`; los valores van como texto, el peso con un decimal; `null` es «sin valor»; `eventoId` es el evento de corrección que lleva el cambio y debe viajar en el mismo cuerpo). El servidor toma el actor del token, guarda su propia hora de recepción y **solo agrega**: un registro ya guardado que llega con otro contenido responde 422 `HPP_AUDITORIA_MODIFICADA`. Las reglas de captura (fecha no futura, edad de 10 a 55 años y peso de 30,0 a 200,0 kg con confirmación) son de la pantalla: el servidor solo valida formato y plausibilidad. Ni la fecha ni el peso se escriben en los registros del servicio.

**Mediciones clínicas (UoW-HU-03).** Cada confirmación de la evaluación clínica agrega un evento `HPP_MEDICION` con el detalle `medicion`: lo que la persona digitó y la versión de las reglas con que se confirmó. Los eventos de inicio no cambian de forma (`inicio`); un evento lleva `inicio` o `medicion` según su `clase`, nunca los dos.

| Clave de `medicion` | Tipo y valores |
| --- | --- |
| `sangradoMl` | entero de 0 a 10.000 |
| `metodo` | `BOLSA_GRADUADA`, `PESO_COMPRESAS`, `ESTIMACION_VISUAL` o `null` |
| `tiempoSangrado` | `MENOS_DE_2H` o `DOS_HORAS_O_MAS` (obligatorio) |
| `tonoAnormal` | booleano o `null` |
| `tas`, `tad` | enteros de 1 a 300; `tas` debe ser mayor que `tad` |
| `fc` | entero de 1 a 300 |
| `temperaturaC` | número de 25,0 a 45,0 con un decimal, o `null` |
| `sensorio` | `NORMAL`, `AGITADA`, `CONFUSA`, `LETARGICA_SIN_RESPUESTA` o `null` |
| `perfusion` | `NORMAL`, `PALIDA_SUDOROSA`, `CIANOTICA` o `null` |
| `llenadoCapilar` | `HASTA_3_SEG`, `MAS_DE_3_SEG` o `null` |
| `hemoglobinaEstado` | `MENOR_DE_10`, `NO_DISPONIBLE` o `null` |
| `hemoglobinaGdl` | número de 1,0 a 30,0 con un decimal, o `null` |
| `colapsoCoagulopatia` | booleano o `null` |
| `versionReglas` | texto de 1 a 60 caracteres (versión del conjunto de reglas usado) |

Todas las claves son obligatorias (las opcionales viajan como `null`) y no hay claves extra: el índice de shock, el resultado, el criterio y el estadio **no viajan**, se recalculan con las reglas de `versionReglas`. Los valores fuera de los techos o con más de un decimal responden 400 `VALIDACION_FALLIDA`; el mensaje nunca repite el valor recibido. Una medicion es un hecho: no se corrige (`corrigeEventoId` y `motivoCorreccion` van en `null`) ni lleva `parametroVersionId` o `contenidoVersionId` (el catálogo de versiones aún no se publica), y una ya guardada que llega con otro contenido responde 422 `HPP_EVENTO_MODIFICADO`. Una atención admite hasta 200 mediciones. La app envía siempre el cuerpo completo, con **todas** sus mediciones, en cada operación (también al cambiar los datos de la paciente). El servidor guarda la medición en `dbo.mat_hpp_medicion` (`db/init/11-hpp-medicion.sql`; el rol `hpp_app` solo tiene `SELECT` e `INSERT`).

**Activación del equipo (contrato versión 4, aditivo).** Un evento `clase: 'HPP_ACTIVACION'` lleva el detalle `activacion` con dos claves obligatorias:

| Clave | Valores |
|---|---|
| `equipoDefinido` | booleano: el «Hecho» de «Defina el Líder y establezca las posiciones» (P-07); la hora es la del evento |
| `lider` | texto de 1 a 40 caracteres en una línea (letras, dígitos, espacios y `. , ' ( ) / -`; empieza con letra o dígito, sin espacios al principio, al final ni dobles) o `null` si no se escribió |

El primer evento de activación no corrige a otro (`corrigeEventoId` y `motivoCorreccion` en `null`); cada cambio posterior del líder o el «Hecho» es un evento **nuevo** que corrige al anterior de la cadena con un motivo (`EQUIPO_DEFINIDO` o `CAMBIO_DE_LIDER`). No lleva `parametroVersionId` ni `contenidoVersionId` (el catálogo aún no se publica) y una atención admite hasta 100. Cada cambio del texto del líder queda en `auditoria` con `campo: 'LIDER'` y valores de la misma regla de texto. Un evento ya guardado que llega con otro contenido responde 422 `HPP_EVENTO_MODIFICADO`. El servidor guarda el evento en `dbo.mat_hpp_activacion` y el líder en la fila `LIDER` de `dbo.mat_hpp_equipo` (`db/init/12-hpp-activacion.sql`). Ese script cambia dos restricciones del esquema compartido: `CK_mat_evento_10` ya no exige `parametro_version_id` a `HPP_ACTIVACION` y `CK_mat_hpp_auditoria_dato_1` admite `LIDER`; la base real debe aplicar lo mismo antes de recibir el contrato 4.

**Contacto con el Hospital Padrino (contrato versión 5, aditivo).** Un evento `clase: 'CONTACTO'` lleva el detalle `contacto` con una clave obligatoria, `motivo`: `CONFIRMACION_HPP` (el «Hecho» del aviso de P-05 al confirmar la hemorragia) o `ESTADIO` (el «Hecho» del aviso de P-07 en estadio II o III de un hospital de baja complejidad). La hora del contacto es la del evento. No viaja ningún dato de la paciente ni el número marcado: la app solo deja constancia de la hora. Un contacto no corrige a otro evento (`corrigeEventoId` y `motivoCorreccion` en `null`), no lleva `parametroVersionId` ni `contenidoVersionId` y no se modifica: uno ya guardado que llega con otro contenido responde 422 `HPP_EVENTO_MODIFICADO`. Una atención admite varios (cada «Hecho» es un contacto nuevo), hasta 50. El servidor guarda el evento en `dbo.mat_contacto` (`db/init/13-hpp-contacto.sql`) con `realizado = 1`; ese script no cambia ninguna restricción del esquema compartido (`CONTACTO` ya está en `CK_mat_evento_2`). La app y el servidor se publican juntos: un servidor de la versión 4 responde 400 a la clase `CONTACTO`.

**Pasos A-B-C y medicamentos (contrato versión 6, aditivo).** Un evento `clase: 'ACTUACION'` lleva el detalle `actuacion` con cinco claves obligatorias: `dominio` (siempre `HPP_AB_CDE`), `codigo` del catálogo (`VIA_AEREA_PERMEABLE`, `OXIMETRIA_Y_VENTILACION`, `ACCESOS_VENOSOS`, `BOLO_DE_CRISTALOIDES`, `OXITOCINA`, `METILERGONOVINA`, `MISOPROSTOL`, `ACIDO_TRANEXAMICO`, `SOLICITUD_DE_PARACLINICOS`, `MASAJE_UTERINO`; el servidor acepta además `DIAGNOSTICO_4T` y `EVITAR_HIPOTERMIA` para HU-15), `realizada`, `via` (solo el misoprostol: `SUBLINGUAL` o `INTRARRECTAL`; en `null` en los demás) y `dosisOrdinal` (solo los medicamentos: el número de la administración, 1, 2, …; en `null` en los pasos). La hora es la del evento y la dosis es la del protocolo: no viaja ni se guarda. Un registro lleva `realizada: true` y no corrige a otro evento. Un error no se borra ni se edita: se anula con un evento nuevo `realizada: false` que lleva `corrigeEventoId` (el registro equivocado, que debe venir en el mismo envío —la app siempre manda el cuerpo completo— con el mismo código, vía y número) y el motivo fijo `ERROR_DE_REGISTRO`; cada registro se anula a lo más una vez y una anulación no se anula. Un evento de actuación no lleva `parametroVersionId` ni `contenidoVersionId` y no se modifica: uno ya guardado que llega con otro contenido responde 422 `HPP_EVENTO_MODIFICADO`. Una atención admite hasta 200. El servidor guarda el evento en `dbo.mat_actuacion` (`db/init/14-hpp-actuacion.sql`) con `dosis`, `unidad` y `detalle` vacíos; el script no cambia ninguna restricción del esquema compartido (`ACTUACION` ya está en `CK_mat_evento_2`). La app y el servidor se publican juntos y el servidor primero, con `npm run db:init` aplicado: un servidor de la versión 5 responde 400 a la clase `ACTUACION`.

**Causas 4T, pasos D y E y segunda línea (contrato versión 7).** El detalle `actuacion` pasa a tener **seis** claves obligatorias: se suma `causas` y el dominio puede ser también `HPP_SEGUNDA_LINEA`. El paso D es `DIAGNOSTICO_4T` y el paso E `EVITAR_HIPOTERMIA` (dominio `HPP_AB_CDE`); el TANN, la compresión externa de la aorta y el balón hemostático son `TANN`, `COMPRESION_EXTERNA_DE_LA_AORTA` y `BALON_HEMOSTATICO` (dominio `HPP_SEGUNDA_LINEA`, con `via` y `dosisOrdinal` nulos). Un código solo vale en su dominio. `causas` es `null` en todo evento salvo en la **selección de causas** del diagnóstico 4T, donde es la lista de las causas marcadas (`TONO`, `TRAUMA`, `TEJIDO`, `TROMBINA`, sin repetir; `[]` si se desmarcaron todas). Cada cambio de la selección es un evento nuevo y vale la última por hora; una selección no se anula, pero sí el «Hecho» del paso D (`causas: null`). Una selección no es una anulación (`realizada: true`). La huella ordena las causas como el catálogo, de modo que dos envíos con las mismas causas en otro orden son el mismo evento. El servidor guarda las causas en `dbo.mat_seleccion` (dominio `HPP_4T`, una fila por causa con su respuesta: 1 marcada, 0 no, de modo que una selección vacía se distingue del «Hecho» del paso D, que no tiene filas) y las devuelve en el orden del catálogo. Requiere el script `db/init/15-hpp-seleccion.sql` (`npm run db:init`) **antes** de abrir la app nueva; la app y el servidor se despliegan juntos: un servidor de la versión 6 rechaza `causas` y el dominio `HPP_SEGUNDA_LINEA` con 400, y uno de la versión 7 rechaza un envío de la versión 6 (sin `causas`) con 400.

**Compatibilidad (contrato versión 3, aditivo).** Un cuerpo de la versión 2 (solo eventos de inicio) sigue siendo válido y tiene la misma huella. Una app de la versión 3 que envíe una medición a un servidor de la versión 2 recibe 400: se publican juntos.

**Idempotencia.** La app genera una `Idempotency-Key` por envío y la **reutiliza en cada reintento del mismo contenido**. Si el servidor ya lo aplicó, responde 200 con la misma versión sin volver a escribir. Si la misma clave llega con otro contenido, responde `422 HPP_CLAVE_REUTILIZADA`. Si cambió el contenido, se usa una clave nueva.

**Huella del contenido.** El servidor calcula el SHA-256 del JSON canónico de la atención (claves en orden alfabético, estados por `orden`, eventos por `sucedidoEn` e `id`, fechas ISO con desfase y tres decimales, sin espacios; los números como los escribe `JSON.stringify`: `36.5`, `37` y no `37.0`). La app debe serializar igual; `tests/fixtures/hpp-sync-contract.json` trae ejemplos con su JSON canónico y su huella.

**Qué hacer con cada respuesta.**

| Estado | Código                                                        | Acción de la app                                                                                                   |
| ------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 201    | —                                                             | Marcar la atención como sincronizada y guardar `data.version`.                                                     |
| 200    | —                                                             | Igual que 201 (actualización o envío repetido).                                                                    |
| 409    | `HPP_VERSION_CONFLICTO`                                       | Bajar la atención del servidor, unir los cambios y reenviar con `versionBase = data.versionServidor` y clave nueva. |
| 409    | `HPP_CONFLICTO_ESCRITURA`                                     | Otra escritura chocó mientras se guardaba: reintentar el mismo envío.                                              |
| 400    | `VALIDACION_FALLIDA`, `HPP_IDENTIFICADOR_INCONSISTENTE`, `JSON_INVALIDO`, `CUERPO_ILEGIBLE`, `CUERPO_INCOMPLETO` | Error de la app: no reintentar; registrar el fallo sin datos clínicos.                  |
| 401    | `API_KEY_*`, `TOKEN_REQUERIDO`, `TOKEN_INVALIDO`              | Renovar la sesión o la instalación (ver errores generales) y reintentar.                                           |
| 403    | `API_KEY_SIN_PERMISO`, `HPP_ATENCION_AJENA`                   | No reintentar: la clave no tiene el permiso o la atención es de otra persona.                                      |
| 413    | `CUERPO_DEMASIADO_GRANDE`                                     | No reintentar: el envío supera 1 MiB.                                                                              |
| 415    | `TIPO_DE_CONTENIDO_INVALIDO`                                  | Error de la app: enviar `Content-Type: application/json`.                                                          |
| 422    | `HPP_CLAVE_REUTILIZADA`, `HPP_EVENTO_MODIFICADO`, `HPP_ESTADO_MODIFICADO`, `HPP_AUDITORIA_MODIFICADA`, `HPP_ATENCION_INCONSISTENTE`, `HPP_REFERENCIA_INVALIDA` | No reintentar el mismo envío: el contenido contradice lo ya registrado; marcar para revisión. |
| 429    | `RATE_LIMIT_EXCEDIDO`                                         | Esperar y reintentar con espera creciente.                                                                         |
| 503    | `SERVIDOR_OCUPADO`, `BASE_NO_DISPONIBLE`                      | Esperar los segundos de `Retry-After` (más un poco de azar) y reintentar **con la misma clave**.                   |

**Límites.** Cuerpo de hasta 1 MiB; 60 envíos por minuto por instalación (y un tope mayor por origen); el servicio atiende 25 envíos a la vez y deja 50 esperando, y por encima de eso responde 503 con `Retry-After`. Los valores salen de `HPP_SYNC_MAX_BODY_BYTES`, `RATE_LIMIT_SYNC_PER_INSTALLATION`, `HPP_SYNC_MAX_INFLIGHT`, `HPP_SYNC_QUEUE_MAX`, `RETRY_AFTER_BASE_SECONDS` y `RETRY_AFTER_JITTER_SECONDS`; las sondas, de `READY_TIMEOUT_MS` y `READY_CACHE_MS`.

**Sondas.** `GET /health` responde si el proceso vive. `GET /health/ready` consulta la base (tope de 2 s, resultado reutilizado 5 s) y responde solo `{"estado":"ok"}`, o 503 si no puede atender o el servicio se está apagando. Cada petición lleva `X-Request-Id` en la respuesta (la app puede enviar el suyo, de 8 a 64 caracteres seguros) para hablar del mismo envío en los registros.

## 2. Referencia de endpoints

Las rutas son relativas a `/backend/dev/v1`.

| Método | Ruta                           | Alcance    | Cuándo se invoca                           | Cuerpo o consulta                                                     | Respuesta resumida                                            |
| ------ | ------------------------------ | ---------- | ------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------- |
| PUT    | `/hpp/atenciones/{atencionId}` | `hpp:sync` | Enviar una atención de hemorragia posparto | Cabecera `Idempotency-Key`; cuerpo `versionBase` y `atencion`; Bearer | 201 o 200 con `data.version`; 409 con `data.versionServidor`. |

Las API Key emitidas por login antes de que existiera este permiso no lo tienen: reemitirlas en `/installations/register` de login o aplicar `db/scripts/grant-hpp-sync.sql` (de `Back_FVL_Login`) a cada instalación.
