# Plan 155: Endurecer la generación de auditoría

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Anti-duplicado (AC1, AC2):** agregar dependencia `withoutTriggers` a los
   flujos de usuarios (`modules/users`) y cablearla en `UserService` con
   `requestContext.run({skipTrigger:true})`, en espejo del patrón ya usado en
   employees. Envolver también `ensureEmployeeUser` (ruta no-transaccional) y
   el repositorio de feriados en la composición de `HolidayService`.
   `rotateAuditLogs` se ejecuta completo bajo `skipTrigger`. `Session` y
   `MonthlyEmployeeStats` entran a `auditIgnoredModels` (sesiones legadas y
   caché estadística derivada: bookkeeping).
2. **Taxonomía y retención (AC3, AC4):** nueva constante
   `backend/src/services/auditCategories.ts` con `AUDIT_CATEGORIES`, alias
   legado `SEGURIDAD`, y la política de retención declarativa. La usan la
   extensión Prisma (categoría por modelo tipada), `auditService`, y
   `maintenanceService` (buckets + catch-all desconocido/`null` >3 meses).
   `auditService.cleanup` respeta el piso de 5 años de `CTRL_HOURS`. Writers
   `SEGURIDAD` → `SECURITY` (pin de empleado, cierre contable). Frontend:
   unión `AuditLogCategory` y `CATEGORY_GROUPS` alineados a la misma lista.
3. **Acciones constantes (AC5):** `EMPLEADO_ESTADO_CAMBIADO: X` →
   `EMPLEADO_ESTADO_CAMBIADO` (el `newStatus` ya está en details);
   `Marcaje Exitoso: X` → `MARCAJE_EXITOSO` (el `action` ya está en details).
4. **Higiene e índice (AC6):** `auditService.log` deja `console.error`, usa
   `logger.error` y suma el contador `getAuditWriteFailureCount()`; índice
   `(action, timestamp DESC)` vía migración Prisma aditiva
   (`--create-only`, revisión de SQL, `migrate dev` local, `migrate deploy`
   en staging).
5. **Verificación (AC7):** suite unitaria, `check`, lint/prettier, budget;
   rebuild de backend en staging y script efímero con asserts sobre
   `audit_logs` (usuario temporal + rotación, conteos antes/después).

## Archivos a tocar

| Archivo                                                          | Cambio                                                                  |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `backend/src/services/db.ts`                                     | `Session`/`MonthlyEmployeeStats` ignorados; categoría tipada            |
| `backend/src/services/auditCategories.ts`                        | Nueva: taxonomía canónica + política de retención                       |
| `backend/src/services/auditService.ts`                           | `logger` + contador de fallos; piso 5 años en `cleanup`; tipo categoría |
| `backend/src/services/maintenanceService.ts`                     | Retención desde política única + catch-all, bajo `skipTrigger`          |
| `backend/src/modules/users/application/flows.ts`                 | Dep `withoutTriggers` alrededor de create/update/delete                 |
| `backend/src/services/UserService.ts`                            | Cablea `withoutTriggers`; envuelve `ensureEmployeeUser`                 |
| `backend/src/services/HolidayService.ts`                         | Repositorio de feriados bajo `skipTrigger`                              |
| `backend/src/modules/employees/application/flows.ts`             | Acción constante; `SEGURIDAD`→`SECURITY`                                |
| `backend/src/services/PunchService.ts`                           | Acción constante `MARCAJE_EXITOSO`                                      |
| `backend/src/services/closureValidationService.ts`               | `SEGURIDAD`→`SECURITY`                                                  |
| `backend/prisma/schema.prisma` + migración                       | Índice `(action, timestamp DESC)`                                       |
| `frontend/src/types/audit.ts`, `frontend/src/constants/audit.ts` | Taxonomía alineada                                                      |
| Tests unitarios                                                  | Cobertura de AC1–AC6                                                    |

## Contratos afectados

Sin cambios en rutas ni shapes HTTP (`category` sigue string libre en el
query schema). Cambian valores producidos: filas nuevas ya no usan
`SEGURIDAD` ni acciones con sufijo libre. Migración Prisma aditiva (índice).

## Riesgos y rollback

- `skipTrigger` por flujo podría ocultar mutaciones sin audit manual en rutas
  no inventariadas: se acota a users/holidays/rotación, donde el audit manual
  quedó verificado en código y en datos.
- `SEGURIDAD` histórico queda legible/filtrable por API (string libre); la UI
  deja de ofrecer ese chip a cambio de `SECURITY`.
- Rollback: revertir los commits; `DROP INDEX` si vuelve la migración. El
  índice no afecta datos.

## Verificación

- `cd backend && npx vitest run tests/unit/dbConnectionPool.test.ts tests/unit/userFlows.test.ts tests/unit/maintenanceRotation.test.ts tests/unit/employeeFlows.test.ts`
- `cd backend && npm run check && npm run test:unit`
- `cd frontend && npm run check`
- Rebuild staging + script de verificación con asserts (AC7); `npm run docs:check`.
