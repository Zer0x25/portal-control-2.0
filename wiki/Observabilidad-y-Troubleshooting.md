# Observabilidad y Troubleshooting

## Principio

La observabilidad se apoya en cuatro capas: salud de la aplicación, logs estructurados, telemetría de jobs y monitoreo externo de disponibilidad. Esta página no replica IPs, dominios productivos ni valores de infraestructura; el documento [OBSERVABILITY.md](https://github.com/Zer0x25/portal-control-2.0/blob/main/OBSERVABILITY.md) del repositorio describe las señales operativas.

## Endpoints de salud

| Endpoint            | Acceso                                              | Contenido                                                            |
| :------------------ | :-------------------------------------------------- | :------------------------------------------------------------------- |
| `/api/health`       | Público; detalle con token de `Super_Administrador` | Estado, instancia, base, uptime, sistema, backups, integridad y jobs |
| `/api/health/ready` | Público                                             | Readiness: responde 503 si la base no está disponible                |

Sin token, `/api/health` devuelve el mínimo público: estado `healthy`/`degraded`, instancia, timestamp y estado de la base. El detalle completo incluye:

- Latencia y tamaño de la base.
- Uso de CPU, memoria y load average del host.
- Estado de backups: habilitado, último éxito, staleness y último error.
- Integridad: última verificación y anomalías.
- Jobs: última corrida, duración, resultado y muestras recientes.

`/api/health/ready` ejecuta una comprobación real contra la base y responde `NOT_READY` (503) cuando no puede consultarla.

## Healthchecks de Docker

| Servicio    | Comprobación                                                                 |
| :---------- | :--------------------------------------------------------------------------- |
| `db`        | `pg_isready` contra el usuario y base configurados                           |
| `pgbouncer` | `pg_isready` contra `127.0.0.1:5432`                                         |
| `backend`   | `wget --spider http://127.0.0.1:4000/api/health`, con `start_period` de 80 s |
| `frontend`  | `wget` contra el Nginx interno                                               |

El `start_period` del backend cubre migraciones y seed. Un contenedor que reinicia en bucle antes de ese plazo suele indicar fallo de arranque, no del healthcheck.

## Logs

- El backend emite **JSON a stdout** con `timestamp`, `level`, `message`, `requestId` y `actorUsername`.
- Los jobs usan `logTask` con `eventType` (`TASK_START`, `TASK_END`, `TASK_SKIP`, `TASK_ERROR`), `taskName`, `durationMs` y contexto.
- `requestId` viaja por `AsyncLocalStorage`, por lo que se puede correlacionar una petición con sus logs y con la auditoría de errores.
- Fastify redacta `req.headers.authorization`; los errores 5xx se registran con código y categoría, sin filtrar stacks al cliente.
- `console.log` está prohibido en producción; se usa `backend/src/utils/logger.ts`.
- Docker rota los logs con `json-file` y límite de 10 MB por archivo.

## Errores y Sentry

- `SENTRY_DSN` es opcional. Si está definido, `initSentry` inicializa Sentry con trazas y profiling; si falta en producción, solo se advierte y se continúa.
- Los errores inesperados pasan por `setErrorHandler` y `mapHttpError`: respuesta genérica 500, detalle en logs.
- Los errores HTTP 5xx de rutas `/api/*` se auditan con método, ruta, usuario, IP, query y body.
- Sentry no reemplaza la auditoría ni los logs: es una capa adicional.

## Telemetría de jobs

`jobTelemetryService` mantiene en memoria un snapshot por job:

- Total de corridas, éxitos, fallos, skips y reintentos.
- `successRate`, `p95DurationMs`, última corrida, último éxito y último error.
- Muestras recientes y duraciones.

Se expone en `/api/health` para administradores y en la pestaña de salud de gobernanza. El historial en memoria se reinicia con el proceso; los logs y la auditoría conservan la evidencia de las acciones registradas.

## Monitoreo externo

El stack de monitoreo compartido usa:

- **Uptime Kuma** para disponibilidad de la ruta pública y de la salud del backend.
- **cAdvisor** para CPU y memoria por contenedor.
- **Prometheus + node-exporter** para presión de CPU, memoria y disco del host.

La interpretación operativa es por capas:

| Síntoma                                         | Sospecha principal                   |
| :---------------------------------------------- | :----------------------------------- |
| Ruta pública caída, salud del backend OK        | Cloudflare, túnel, proxy o gateway   |
| Salud del backend caída, host estable           | Arranque, migraciones, Prisma o base |
| Ambos caídos                                    | Host, red o base                     |
| Reinicios repetidos en backend/gateway/frontend | Crash loop, configuración o recurso  |
| Memoria del backend creciendo sostenidamente    | Fuga o acumulación de trabajo        |
| Disco alto                                      | Backups, uploads o `postgres_data`   |

## Runbook de diagnóstico

### 1. Confirmar alcance

```bash
docker compose ps
docker compose logs --tail=200 backend
docker compose logs --tail=200 gateway
docker compose exec backend curl -fsS http://127.0.0.1:4000/api/health/ready
```

Si el gateway responde pero el backend no, el problema está en la capa de aplicación. Si el backend responde pero la ruta pública no, revisar proxy, túnel o DNS.

### 2. Revisar arranque y base

```bash
docker compose logs backend | grep -iE "migrate|seed|prisma|error"
docker compose exec backend npx prisma migrate status
docker compose exec pgbouncer pg_isready -h 127.0.0.1 -p 5432
```

- Migración fallida: revisar `DIRECT_URL`, permisos y compatibilidad del schema.
- PgBouncer no listo: revisar credenciales y `POOL_MODE`.
- Base lenta: revisar locks, conexiones y tamaño.

### 3. Revisar jobs y backups

```bash
docker compose exec backend curl -fsS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4000/api/health
ls -lh "${BACKUP_HOST_PATH:-./data/backups}"
```

- Job con error repetido: revisar el mensaje, el lock y el modo mantenimiento.
- Backup stale: revisar espacio, permisos, `BACKUP_MODE` y `BACKUP_DOCKER_CONTAINER`.
- Restauración: solo en ventana de mantenimiento y con respaldo previo.

### 4. Revisar integridad y auditoría

- Panel de gobernanza → Integridad, o `GET /api/audit-logs/integrity-status`.
- Verificación global: `GET /api/audit-logs/verify-integrity`.
- Si hay registros rotos, **no** reencadenar ni restaurar sin respaldo reciente.
- Revisar `DISABLE_INTEGRITY_AUDIT` y los umbrales de alerta.

### 5. Revisar autenticación

- 401: token vencido, sesión revocada o rol inválido.
- 403: rol sin permiso; el backend es la frontera real.
- 429: esperar `Retry-After`; no reintentar en bucle.
- Sesiones: `purge-sessions` o invalidación global si hay compromiso.
- MFA: tras 5 fallos, la cuenta queda bloqueada 5 minutos.

## Problemas frecuentes

| Problema                         | Causa probable                                   | Acción                                              |
| :------------------------------- | :----------------------------------------------- | :-------------------------------------------------- |
| 502/504 en el gateway            | Backend no listo o reiniciando                   | Revisar logs y healthcheck del backend              |
| Login responde 429               | Rate limit o bloqueo temporal                    | Esperar `Retry-After`; revisar intentos fallidos    |
| «Sesión expirada» en el frontend | Token vencido o sesión revocada                  | Volver a iniciar sesión; revisar cupo de sesiones   |
| Datos no se actualizan en la UI  | Caché de TanStack Query o WebSocket desconectado | Invalidar query, revisar `/socket.io` y reconexión  |
| Reporte programado no se envía   | `isActive`, `nextRunAt`, SMTP o scheduler        | Revisar configuración y logs del scheduler          |
| Correo de prueba falla           | Host, puerto, TLS o credenciales                 | Probar `POST /api/email/verify`                     |
| Backup marcado como stale        | Espacio, permisos o ruta del host                | Revisar `BACKUP_HOST_PATH` y ejecutar backup manual |
| Job de auto-cierre no corre      | Modo mantenimiento, seeding Fase 2 o lock        | Revisar `/api/health` y logs del job                |
| Migración bloqueada              | `DIRECT_URL` incorrecta o base no disponible     | Corregir URL y reintentar `migrate deploy`          |
| Anomalía de integridad           | Mutación fuera de la aplicación o cadena rota    | Preservar evidencia, revisar auditoría y respaldo   |

## Qué no hacer

- No usar `docker compose down -v` para «arreglar» un problema: elimina el volumen de datos.
- No ejecutar `db push --accept-data-loss` en producción.
- No restaurar un backup sin respaldar el estado actual.
- No desactivar la auditoría de integridad en producción.
- No publicar IPs, dominios, tokens ni rutas de host en issues o wiki.
- No reiniciar en bucle esperando que el problema se resuelva solo.

## Referencias

- [ADR-0009: observabilidad mínima](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0009-observabilidad-minima.md)
- [ADR-0011: endurecimiento runtime](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0011-runtime-hardening.md)
- [OBSERVABILITY.md](https://github.com/Zer0x25/portal-control-2.0/blob/main/OBSERVABILITY.md)
- [Administración y Gobernanza](Administracion-y-Gobernanza.md)
- [Despliegue y Operación](Despliegue-y-Operacion.md)
