# Spec 156: Auditoría P1 — allowlist del auto-audit, denegaciones, exportaciones y socket selectivo

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-13
- ADR relacionado: `docs/adr/0046-auditoria-generacion-p1.md`
- Predecesor: spec 155 / ADR-0045 (P0)

## Problema

Quedan tres deudas de la taxonomía de generación relevadas en la spec 155:
(1) la extensión Prisma auto-audita **todo** modelo no ignorado — criterio
invertido al deseado, cualquier mutación nueva por cliente extendido genera
filas aunque el servicio ya audite manual; (2) eventos de seguridad
relevantes no dejan rastro: las denegaciones 403 del guard de permisos
(`backend/src/platform/fastify/permissions/guard.ts` lanza sin registrar) y
quién exporta el log (`/api/audit-logs/export`); (3) el socket
`auditLog:created` no transporta categoría y el frontend invalida
`recordIndicators` ante **cualquier** fila de auditoría (login, configs),
acoplando tráfico innecesario que la spec 155 ya sufrió en forma de bucle.

El inventario por modelo (writers en `backend/src`, evidencia staging/local)
muestra que tras el P0 la auto-auditoría empírica casi no dispara y que hay
dependencia real de ella en patrones de turno: `logShiftPatternChange` tiene
**cero callers** y `shiftService` muta `ShiftPattern`/`AssignedShift` por el
cliente extendido sin audit manual en create/update/delete de patrones.

## Alcance

Dentro:

- **Allowlist del auto-audit:** la extensión solo emite fila automática para
  modelos de `auditAutoModels` (red de seguridad de dominio) y nunca para
  `auditIgnoredModels`. Fuera de la lista: `User`, `Holiday`, `QuickNote`,
  `ScheduledReport`, `Account`, `Verification`, `TwoFactor`, `Permission`,
  `Role`, `RolePermission`, `UserRoleAssignment`, `PermissionRevision`,
  `SystemLock`, `KpiSourceRevision` (todos con audit manual garantizado,
  bookkeeping, o sin writers). Dentro: `TimeRecord`, `Employee`,
  `ShiftPattern`, `AssignedShift`, `CorrectionRequest`, `LeaveRecord`,
  `ShiftReport`, `MeterReading`.
- **Denegaciones auditadas:** el guard registra `PERMISSION_DENIED`
  (categoría `SECURITY`, severidad `WARNING`, outcome `BLOCKED`) ante
  permiso faltante, permiso parcial (any) y exigencia MFA incumplida, con
  actor autenticado, permiso(s), método y ruta. Solo usuarios autenticados.
- **Exportaciones auditadas:** `AUDIT_EXPORT` (categoría `SECURITY`,
  severidad `WARNING`) con actor (ALS), formato, filtros aplicados (solo
  claves de filtro) y conteo en formato JSON.
- **Socket selectivo:** la proyección de `auditLog:created` incluye
  `category` (sin otros campos); el frontend solo invalida
  `recordIndicators` cuando la categoría es `CTRL_HOURS` (sin categoría,
  comportamiento previo por compatibilidad).

Fuera (explícito):

- Hash-chain/append-only y particionado de `audit_logs` (P2), triggers con
  diff acotado (P2), cablear `logShiftPatternChange` (la allowlist lo cubre;
  queda como deuda menor registrada), push/publicación de commits.

## Criterios de aceptación

- [ ] AC1: Mutar un modelo fuera de `auditAutoModels` por el cliente extendido
      no genera fila automática; mutar uno dentro de la lista (sin skip ni audit
      manual) sí genera exactamente una.
- [ ] AC2: Un usuario autenticado sin el permiso (o sin MFA para un permiso
      `requiresMfa`) recibe 403 y queda una fila `PERMISSION_DENIED` con su
      actor, `outcome=BLOCKED` y el permiso intentado; el camino permitido no
      genera esa fila.
- [ ] AC3: Exportar el log (JSON o stream) genera una fila `AUDIT_EXPORT`
      con el actor exportador, formato y filtros; el conteo va en JSON.
- [ ] AC4: El frame de socket para visores incluye `category` y ningún otro
      campo del payload original; el frontend invalida indicadores solo ante
      `CTRL_HOURS` o payload sin categoría.
- [ ] AC5: Verificación en staging: denegación real (usuario temporal sin
      permiso) y exportación real dejan sus filas; crear/borrar usuario temporal
      sigue sin filas automáticas (regresión P0 intacta).

## Restricciones

- Socket: el payload proyectado sigue sin `details` ni datos de negocio; solo
  se agrega la categoría gruesa, y solo a roles visores de auditoría.
- Sin cambios de contrato HTTP (mismas rutas y shapes; `PERMISSION_DENIED` y
  `AUDIT_EXPORT` son valores nuevos de `action`, categoría ya existente).
- Guard: el audit de denegación nunca debe convertir un 403 en 500
  (`auditService.log` ya es no-propague; se aguarda el resultado).
- Constitución: sin `any` nuevo en `src/`, sin `console.*`, commits
  convencionales sin emojis, rollback por revert (la allowlist es una
  constante en `db.ts`).

## Trazabilidad

- Tests: `dbConnectionPool` (allowlist), `permissionsGuard` (denegación),
  `realtimePolicy`/`socketSecurity` (proyección con categoría),
  `useSocketEvents` frontend (invalidación selectiva), integración
  `audit` (exportación) si aplica.
- Docs: ADR-0046; esta spec.
