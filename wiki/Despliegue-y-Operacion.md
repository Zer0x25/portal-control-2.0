# Despliegue y Operación

## Topología de producción

`compose.yaml` es el manifiesto principal. No compila imágenes en el servidor: referencia imágenes preconstruidas de GHCR por digest.

| Servicio    | Rol                                                           |
| :---------- | :------------------------------------------------------------ |
| `gateway`   | Nginx interno; único punto de entrada desde el proxy externo. |
| `frontend`  | Build estático de React/Vite servido por Nginx.               |
| `backend`   | API Fastify; migraciones, seed y arranque.                    |
| `pgbouncer` | Pooler de conexiones en `POOL_MODE: transaction`.             |
| `db`        | PostgreSQL 18.4 con volumen `postgres_data`.                  |

`gateway`, `frontend` y `backend` comparten la red externa `proxy_net`. El proxy inverso (Caddy, Nginx, Traefik, Cloudflare Tunnel, etc.) debe estar conectado a esa red y apuntar al servicio `gateway`.

## Requisitos del host

- Docker Engine y plugin Compose (`amd64` o `arm64`).
- Red externa creada una vez:

```bash
docker network create proxy_net
```

- Variables de entorno en un `.env` junto a `compose.yaml` o en el gestor de secretos del orquestador.

## Variables críticas

| Variable              | Uso                                                                          |
| :-------------------- | :--------------------------------------------------------------------------- |
| `DB_PASSWORD`         | Clave de PostgreSQL.                                                         |
| `JWT_SECRET`          | Firma de tokens; mínimo 32 caracteres y sin default.                         |
| `DIRECT_URL`          | Conexión directa a `db` para migraciones, seed y transacciones interactivas. |
| `DATABASE_URL`        | Conexión vía PgBouncer para el runtime.                                      |
| `SEED_ADMIN_PASSWORD` | Requerido con base fresca; el seed falla si falta.                           |
| `ALLOWED_ORIGINS`     | Lista separada por comas para CORS. `*` abre sin credenciales.               |
| `BACKUP_HOST_PATH`    | Ruta persistente del host para respaldos (default `./data/backups`).         |
| `UPLOADS_HOST_PATH`   | Ruta persistente del host para uploads (default `./data/uploads`).           |

Opcionales: `EMAIL_*` (SMTP), `PORT` (default 4000), `PGB_MAX_CLIENT_CONN`, `PGB_DEFAULT_POOL_SIZE`, `PGB_RESERVE_POOL_SIZE`, `BACKEND_IMAGE`, `FRONTEND_IMAGE`, `GATEWAY_IMAGE`.

## Flujo de release

1. Un cambio entra a `main` con Conventional Commits.
2. `release-please` calcula versión, changelog y tag (`vX.Y.Z`).
3. El workflow CD (`deploy.yml`) construye las imágenes candidatas, las prueba contra staging y publica manifests multi-arch (`linux/amd64` y `linux/arm64`) en GHCR.
4. El job `pin-stack-images` actualiza `compose.yaml` con los digests validados y commitea con `[skip ci]`.
5. En el servidor: `docker compose pull && docker compose up -d`.

Las imágenes viven en `ghcr.io/zer0x25/portal-control-2-0-{backend,frontend,gateway}`. `BACKEND_IMAGE`, `FRONTEND_IMAGE` y `GATEWAY_IMAGE` permiten sobrescribir el digest pineado (por ejemplo, para un rollback puntual).

## Primer despliegue

```bash
docker network create proxy_net   # una sola vez
docker compose pull
docker compose up -d
docker compose ps
```

El backend ejecuta en su entrypoint, con `DATABASE_URL=$DIRECT_URL`:

1. `npx prisma migrate deploy`.
2. `npx prisma db seed` (idempotente).
3. `npm start` sobre PgBouncer.

`tini -s` es PID 1 para reap de procesos hijos. El healthcheck del backend consulta `http://127.0.0.1:4000/api/health` cada 30 s.

## Verificación

```bash
# Estado de contenedores y healthchecks
docker compose ps

# Logs del backend y del gateway
docker compose logs -f --tail=200 backend
docker compose logs -f --tail=200 gateway

# Salud a través del gateway (desde el host o el proxy)
curl -i http://<host-o-dominio>/api/health
curl -i http://<host-o-dominio>/api/health/ready
```

No publiques `backend`, `frontend` ni `db` directamente a Internet. El único borde es `gateway`.

## Rollback

El procedimiento vigente y verificable (release/CD, pin de digests, backup, despliegue, verificación y evidencia del restore drill del 2026-12-11) es el runbook canónico [Despliegue y rollback](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/despliegue-y-rollback.md). En resumen:

1. **Solo imágenes** (sin migración nueva incompatible): vuelve al commit anterior de `compose.yaml` (digests previos) o define las variables `*_IMAGE` con el digest anterior.
2. `docker compose pull`.
3. `docker compose up -d`.
4. Verifica `/api/health` y los logs.
5. **Con restauración de base** (si el rollback de imagen no alcanza): restaura el respaldo previo en ventana de mantenimiento según el runbook, que incluye la evidencia del drill (dump restaurado en PostgreSQL desechable con conteos idénticos).

Las migraciones de Prisma son hacia adelante; un rollback de imagen con una migración ya aplicada puede ser incompatible. Revisa el cambio de esquema antes de revertir.

## Backups y uploads

- `postgres_data` es el volumen de la base.
- Los backups se escriben en `BACKUP_HOST_PATH` (default `./data/backups`), fuera del ciclo de vida de los contenedores.
- Los uploads (incluida la política de empresa) se escriben en `UPLOADS_HOST_PATH` (default `./data/uploads`).
- `BACKUP_ENABLED=true` habilita el job de respaldo en producción; revisa la recencia y el espacio disponible.

## Logs y observabilidad

- Rotación de logs Docker: 10 MB por archivo, máximo 3.
- Señales mínimas: disponibilidad pública, `/api/health`, CPU/memoria de contenedores, presión de host y salud de `db`/`pgbouncer`.
- Si el gateway responde pero `/api/health` falla, revisa backend, migraciones y conexión a base. Si el health del backend está bien pero la ruta pública falla, revisa proxy/TLS/túnel.

## Seguridad operativa

- Cada digest publicado lleva attestations firmadas de provenance y SBOM (spec 154 / ADR-0044), generadas en el job multiarch de `deploy.yml`. Verifícalas antes de desplegar un digest nuevo:

  ```bash
  gh attestation verify \
    oci://ghcr.io/zer0x25/portal-control-2-0-backend@sha256:<digest> \
    --owner Zer0x25
  ```

- Sin `build:` en producción.
- Sin puertos publicados para `db`, `pgbouncer`, `frontend` o `gateway` (el gateway se expone solo por `proxy_net`).
- Secretos en el orquestador, nunca en el repositorio.
- CORS restringido por `ALLOWED_ORIGINS`.
- Migraciones y seed con `DIRECT_URL`; runtime con `DATABASE_URL`.
