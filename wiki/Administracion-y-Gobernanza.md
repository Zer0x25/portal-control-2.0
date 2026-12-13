# Administración y Gobernanza

El centro de gobernanza es `#/admin/governance`. Reúne integridad, seguridad, auditoría, operaciones de sistema y salud. El detalle canónico está en el flujo de [gobernanza, auditoría, mantenimiento y seeding](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/gobernanza-auditoria-mantenimiento-y-seeding.md).

## Acceso

| Rol                   | Acceso                                                        |
| :-------------------- | :------------------------------------------------------------ |
| `Super_Administrador` | Todas las pestañas y acciones administrativas                 |
| `Administrador`       | Gobernanza y operación, sin acciones exclusivas de superadmin |
| `Fiscalizador`        | Lectura de auditoría, integridad y salud                      |

Las rutas `/api/admin/*` y `/api/maintenance/*` exigen `Super_Administrador`. La UI oculta acciones según rol, pero el backend es la frontera real.

## Pestañas

| Pestaña    | Qué muestra                                                                 |
| :--------- | :-------------------------------------------------------------------------- |
| Integridad | Cadena de hashes, anomalías, última verificación y estado general           |
| Seguridad  | Sesiones, intentos fallidos, bloqueos y señales de riesgo                   |
| Auditoría  | Logs filtrables, detalle, exportación y limpieza por antigüedad             |
| Sistema    | Diagnóstico, auto-cierre, cierre contable, backups, seeding y mantenimiento |
| Salud      | Health detallado, jobs, backups y estado de base                            |

## Auditoría

- `AuditLog` guarda timestamp, actor, acción, categoría, severidad, resultado, IP y detalles JSON.
- Se alimenta por tres vías: aplicación (`auditService`), extensión Prisma y triggers PostgreSQL (`SYSTEM_DB_TRIGGER`), con **fuente única por evento**: los flujos que ya auditan manual con detalle rico corren bajo `skipTrigger`/`withoutTriggers` para no duplicar filas con la extensión ni con los triggers.
- La extensión Prisma solo auto-audita una allowlist de dominio (`TimeRecord`, `Employee`, `ShiftPattern`, `AssignedShift`, `CorrectionRequest`, `LeaveRecord`, `ShiftReport`, `MeterReading`); todo lo demás audita manual o no audita. El bookkeeping interno nunca genera filas: `PermissionUsage` (su volcado cada 60 s disparaba el evento de socket, un refetch de `/api/audit-logs` y un nuevo registro en bucle), `Session`, `MonthlyEmployeeStats`, `AuditLog` y seeds.
- Las categorías de auditoría son un conjunto cerrado (`AUTH`, `OPERATIONS`, `USER_MGMT`, `DATA`, `CONFIG`, `SECURITY`, `SHIFT_MGMT`, `CTRL_HOURS`, `CTRL_INTERNO_DB`, `SYSTEM`, `API`, `SYSTEM_ERROR`, `AUTH_ERROR`; definido en `backend/src/utils/auditCategories.ts`).
- Las denegaciones del guard de permisos (403 o MFA exigido) quedan auditadas como `PERMISSION_DENIED` (`SECURITY`/`WARNING`/`BLOCKED`, solo usuarios autenticados) y exportar el log genera `AUDIT_EXPORT` con actor, formato y filtros (`SECURITY`/`WARNING`).
- El evento de socket `auditLog:created` transporta la categoría y el frontend solo invalida los indicadores de marcajes ante filas `CTRL_HOURS`.
- `GET /api/audit-logs` filtra por fecha, actor, categoría, severidad y texto.
- `GET /api/audit-logs/export` exporta el resultado filtrado.
- `POST /api/audit-logs/cleanup` rota logs antiguos por meses según la política de retención por categoría (spec 155): `CTRL_HOURS` tiene piso legal de 60 meses aunque se pida una ventana menor; categorías administrativas 3 meses, de infraestructura 2 meses, catch-all de 3 meses para categorías desconocidas o nulas.
- Los cambios de turnos, patrones, usuarios, configuración y registros de tiempo quedan auditados.
- Los errores HTTP 5xx también se registran con `requestId`.

## Integridad

- Cada `TimeRecord` tiene un hash encadenado por empleado.
- La propia tabla de auditoría tiene una cadena SHA256 única (`audit_logs`, spec 157/ADR-0047): cada fila estampa su hash al commit y el snapshot de integridad expone su verificación por segmentos en el campo `auditChain` (los anchors que deja la purga de retención se aceptan como puntos de reinicio; cerrarlos con un digest externo anclado fuera de la BD es un follow-up documentado). Alterar el contenido de una fila histórica se detecta al verificar, con el `id` de la primera fila rota.
- `GET /api/audit-logs/integrity-status` entrega el snapshot actual.
- `GET /api/audit-logs/verify-integrity` ejecuta la verificación global.
- `GET /api/records/integrity/verify` verifica la cadena desde el módulo de registros.
- El mantenimiento nocturno ejecuta la auditoría de integridad y la validación de cierres.
- Variables relevantes:

| Variable                                  | Uso                                    |
| :---------------------------------------- | :------------------------------------- |
| `DISABLE_INTEGRITY_AUDIT`                 | Pausa la auditoría automática          |
| `INTEGRITY_BROKEN_LOG_THRESHOLD`          | Umbral para alertas de registros rotos |
| `INTEGRITY_BROKEN_SAMPLE_SIZE`            | Muestra incluida en la alerta          |
| `INTEGRITY_BULK_ALERT_COOLDOWN_MINUTES`   | Enfriamiento de alertas                |
| `INTEGRITY_BACKFILL_ENABLED`              | Habilita backfill de hashes            |
| `INTEGRITY_BACKFILL_BATCH_SIZE`           | Tamaño de lote                         |
| `INTEGRITY_BACKFILL_WORKERS`              | Workers concurrentes                   |
| `INTEGRITY_BACKFILL_MAX_PER_RUN`          | Máximo por corrida (`-1` = ilimitado)  |
| `INTEGRITY_AUTO_RECHAIN_ENABLED`          | Reencadena automáticamente             |
| `INTEGRITY_RECHAIN_MAX_EMPLOYEES_PER_RUN` | Empleados por corrida                  |
| `INTEGRITY_RECHAIN_VERIFY_LIMIT`          | Límite de verificación                 |

## Acciones de sistema

| Acción                     | Endpoint                                           | Riesgo   |
| :------------------------- | :------------------------------------------------- | :------- |
| Diagnóstico de auto-cierre | `GET /api/admin/diagnose-autoclose`                | Bajo     |
| Disparar auto-cierre       | `POST /api/admin/trigger-autoclose`                | Medio    |
| Disparar cierre contable   | `POST /api/admin/trigger-accounting-autoclose`     | Alto     |
| Respaldo manual            | `POST /api/admin/trigger-backup`                   | Bajo     |
| Listar respaldos           | `GET /api/admin/backups`                           | Bajo     |
| Restaurar respaldo         | `POST /api/admin/restore`                          | Muy alto |
| Purgar sesiones            | `POST /api/admin/purge-sessions`                   | Medio    |
| Reset de contraseña        | `POST /api/admin/reset-password`                   | Alto     |
| Reiniciar runtime          | `POST /api/admin/restart`                          | Alto     |
| Limpiar base               | `DELETE /api/maintenance/clear-database`           | Muy alto |
| Seeding Fase 1             | `POST /api/maintenance/seed/phase1`                | Alto     |
| Seeding Fase 2             | `POST /api/maintenance/seed/phase2/start`          | Alto     |
| Estado / logs de Fase 2    | `GET /api/maintenance/seed/phase2/status`, `/logs` | Bajo     |

`clear-database` trunca datos y recrea usuarios administrativos; solo debe usarse en entornos controlados. La restauración reemplaza la base y requiere ventana de mantenimiento.

El **cierre contable automático** corre a diario de forma idempotente y expira atómicamente las correcciones `pending` del periodo que cierra (quedan `rejected` con motivo de cierre contable); el corte que muestra Gobernanza es el **efectivo** (máximo entre el lock configurado y el piso rolling) y el lock manual no puede retroceder ni limpiarse una vez fijado. Detalle y garantías en [Autenticación y Seguridad](Autenticacion-y-Seguridad.md#cierre-contable) (specs 149–150).

## Seeding

- **Fase 1:** asegura configuración inicial, usuario admin y datos base.
- **Fase 2:** carga masiva de datos demo/operativos con job persistido, progreso, pausa y logs.
- El job se reanuda al arrancar si quedó pendiente.
- Mientras Fase 2 corre, los jobs de auto-cierre y rotación se omiten para evitar contención.
- `SEED_ADMIN_PASSWORD` es obligatorio en producción con base fresca.
- `SEED_E2E_USERS=1` solo aplica a staging local.

## Mantenimiento

Hay dos programaciones complementarias, ambas con lock distribuido:

| Programación               | Cuándo                                                    | Qué ejecuta                                                                                                                                                |
| :------------------------- | :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mantenimiento de sistema   | Al arrancar y luego cada día de negocio a medianoche      | `instanceId`, rotación de auditoría, refresco de la vista materializada, integridad nocturna y backfill, auditoría de cierres y sincronización de feriados |
| Ventana diaria de respaldo | A la hora configurada (`BACKUP_SCHEDULE_HOUR`, default 2) | Backup si `BACKUP_ENABLED=true` (3 reintentos) y rotación de auditoría                                                                                     |

Si el modo mantenimiento está activo, los jobs se saltan. Si el seeding Fase 2 está corriendo, el mantenimiento se difiere y los jobs de auto-cierre y rotación se omiten para evitar contención. El backend expone el estado en `/api/health` y emite `system:maintenance` por Socket.IO.

## Salud

La pestaña de salud consume `/api/health` con token de `Super_Administrador` y muestra:

- Estado y latencia de base, tamaño y instancia.
- Uso de CPU, memoria y carga del sistema.
- Estado de backups: habilitado, último éxito, staleness y último error.
- Integridad: última verificación y conteo de anomalías.
- Jobs: última ejecución, duración y resultado.

Sin token, `/api/health` devuelve solo el estado público mínimo.

## Runbook de incidentes

1. Confirmar alcance en salud y logs antes de mutar datos.
2. Si hay anomalía de integridad, no restaurar ni reencadenar sin respaldo reciente.
3. Si el backup está stale, revisar espacio, ruta y permisos del host.
4. Si un job falla repetidamente, revisar lock, base y modo mantenimiento.
5. Cualquier acción destructiva se registra y se comunica en la ventana de mantenimiento.

## Referencias

- [ADR-0009: observabilidad mínima](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0009-observabilidad-minima.md)
- [ADR-0011: endurecimiento runtime](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0011-runtime-hardening.md)
- [ADR-0012: gobernanza robusta](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0012-rock-solid-governance.md)
- [Flujo de gobernanza, auditoría, mantenimiento y seeding](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/gobernanza-auditoria-mantenimiento-y-seeding.md)
- [Observabilidad y Troubleshooting](Observabilidad-y-Troubleshooting.md)
