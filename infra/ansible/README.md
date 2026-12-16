# Ansible: anfitriones de HPP (`qas` y `prd`)

Deja los anfitriones listos para correr el servicio, igual en `qas` y en `prd` (cambia solo el
inventario). **No instala la imagen ni crea secretos**: eso es del agente de despliegue
(`infra/deploy/`) y del gestor de secretos de la Fundación.

> **Estado:** escrito sin acceso a servidores ni a Ansible. Solo se comprobó que el YAML sea válido y
> que las plantillas Jinja2 tengan sintaxis correcta. Lo demás (`ansible-lint`, `--syntax-check`,
> `--check`) lo hace quien administra los anfitriones (sección 4).
> **Supuesto:** anfitriones Linux de la familia RHEL (`dnf`, `systemd`, `podman`). Si la Fundación usa
> otra distribución, cambian los módulos de paquetes y poco más.

## 1. Qué hay

| Ruta | Qué es |
|---|---|
| `inventories/qas`, `inventories/prd` | Inventario y variables por ambiente. **Solo marcadores `REEMPLAZAR-*`**: sin direcciones, usuarios ni secretos reales |
| `playbooks/site.yml` | Anfitriones de aplicación (base, contenedor, proxy, registros) y de SQL Server (base, respaldos) |
| `roles/base_host` | Reloj sincronizado, usuario de despliegue con `sudo` acotado y límites del sistema |
| `roles/hpp_container` | Podman, configuración no secreta del servicio, unidad `hpp-api` y el ayudante `hpp-set-image` |
| `roles/nginx` | Proxy de cada dominio: configuración de `nginx/nginx.conf`, certificados, sondas internas |
| `roles/fluent_bit` | Envío de registros al servicio central, con cola en disco |
| `roles/backup_jobs` | Temporizadores de respaldo completo, del registro y de comprobación (`infra/backup/`) |

## 2. Reglas

- **Ningún secreto pasa por Ansible.** la llave pública de los tokens (`hpp_jwt_public_key`), `DB_USER` y `DB_PASSWORD` se crean como secretos de Podman (`infra/deploy/README.md`, sección 4); el token
  del colector de registros y la contraseña del rol de respaldo viven en archivos `0600` que crea
  el gestor de secretos.
- **No se escriben valores reales en el repositorio.** Haga una copia privada del inventario con los
  valores reales (nombres de anfitriones, rutas, certificados) o páselos con `-e`; el inventario del
  repositorio conserva los marcadores.
- **El servicio no se inicia aquí:** `hpp-api` queda habilitado, pero arranca cuando el agente instala
  la imagen y existen los secretos.
- **El certificado y la llave de TLS los entrega la Fundación** (`hpp_tls_certificate_src` y
  `hpp_tls_key_src`); no se versionan.

## 3. Uso, paso a paso

Desde cero, en una terminal de la máquina de administración (con Ansible instalado):

1. Entre a la carpeta del repositorio `Back_FVL_HPP` y luego a `infra/ansible`.
2. Instale las colecciones que usa el playbook:
   ```
   ansible-galaxy collection install ansible.posix community.general
   ```
3. Copie el inventario del ambiente a una carpeta **fuera del repositorio** y reemplace los
   marcadores `REEMPLAZAR-*` (anfitriones, rutas de certificados, direcciones del WAF, alias del
   grupo de disponibilidad):
   ```
   cp -r inventories/qas ~/hpp-inventario-qas
   ```
4. Compruebe la sintaxis y haga una pasada **sin cambios** que muestre qué cambiaría:
   ```
   ansible-playbook -i ~/hpp-inventario-qas/hosts.yml playbooks/site.yml --syntax-check
   ansible-playbook -i ~/hpp-inventario-qas/hosts.yml playbooks/site.yml --check --diff
   ```
5. Si lo que muestra es lo esperado, aplíquelo en `qas` primero:
   ```
   ansible-playbook -i ~/hpp-inventario-qas/hosts.yml playbooks/site.yml
   ```
6. Repita con el inventario de `prd` solo cuando `qas` esté validado, y registre el cambio en
   `docs/cambios/`.

## 4. Qué valida quien administra los anfitriones

- [ ] `ansible-lint playbooks/site.yml` sin errores.
- [ ] `--check --diff` en `qas` solo propone cambios esperados.
- [ ] Tras aplicar: `systemctl is-enabled hpp-api` dice `enabled`; `nginx -t` pasa; `chronyc tracking` muestra
      el reloj sincronizado.
- [ ] El usuario de despliegue solo puede ejecutar lo permitido: `sudo -l -U hppdeploy` lista
      `hpp-set-image`, `systemctl restart hpp-api` y `systemctl is-active hpp-api`, y nada más.
- [ ] En el anfitrión de SQL Server: `systemctl list-timers 'hpp-backup-*'` muestra los tres
      temporizadores.
- [ ] Idempotencia: una segunda ejecución no reporta cambios.
