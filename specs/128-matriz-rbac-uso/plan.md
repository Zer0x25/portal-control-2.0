# Plan 128: Analítica de uso de permisos

Spec: `./spec.md`. Constitución: `../constitution.md`. ADR: `docs/adr/0037-matriz-rbac-uso.md`.

## Estrategia

1. Modelo `PermissionUsage` + migración aditiva (`permission_usage`).
2. `permissionUsageTracker` (servicio): buffer en memoria, `record()`,
   `flush()` con restauración ante error, timer `unref` cada
   `PERMISSION_USAGE_FLUSH_MS` (def. 60 000) y flush al cerrar (hook
   `onClose` de la app). Sink: upsert masivo vía transacción acotada al
   catálogo (≤60 claves).
3. Guards: tras autorizar (+MFA), registrar los permisos satisfechos.
4. Matriz: batch-fetch de `permission_usage` y merge en cada permiso
   (`usage: { lastUsedAt, useCount }`), también en el fallback `code`.
5. Contrato: resumen OpenAPI de la matriz actualizado;
   `docs:generate` + `sdk:generate` + `check:sdk`.
6. Frontend: tipo `usage`, helper puro de badge/filtro por antigüedad
   (excluye categoría `pages`), badge + línea de último uso en la fila,
   filtro «Sin uso (+90d)» y columnas CSV nuevas.
7. Docs (ADR-0037, flujo §5, wiki) y verificación en staging: golpear una
   ruta con permiso, esperar el flush y ver el uso en la matriz.

## Archivos a tocar

| Archivo                                                                        | Cambio                                  |
| ------------------------------------------------------------------------------ | --------------------------------------- |
| `backend/prisma/schema.prisma` + migración                                     | Modelo `PermissionUsage`                |
| `backend/src/services/permissions/permissionUsageTracker.ts`                   | Buffer + flush (nuevo)                  |
| `backend/src/platform/fastify/permissions/guard.ts`                            | Registro tras autorizar                 |
| `backend/src/platform/fastify/app.ts`                                          | Arranque/parada del tracker             |
| `backend/src/services/permissions/permissionMatrixService.ts`                  | `usage` en el payload                   |
| `backend/src/platform/openapi/operations.ts`                                   | Resumen del endpoint de matriz          |
| `backend/docs/swagger.json`, `frontend/src/types/api-schema.ts`                | Regenerados                             |
| `backend/tests/...`, `frontend/src/tests/...`                                  | Tests nuevos/actualizados               |
| `frontend/src/services/permissionMatrixService.ts`                             | Tipo `usage`                            |
| `frontend/src/features/governance/hooks/usePermissionMatrixController.ts`      | Badge/filtro/CSV                        |
| `frontend/src/features/governance/components/PermissionMatrixView.tsx`         | Badge y línea de uso                    |
| `frontend/src/features/governance/components/PermissionMatrixView.stories.tsx` | Fixtures con `usage` + story de sin uso |
| `docs/adr/0037-*`, flujo §5, wiki                                              | Documentación                           |

## Contratos afectados

`GET /api/admin/permissions/matrix`: cada permiso suma
`usage: { lastUsedAt: string|null, useCount: number }` (aditivo).
Sin rutas nuevas: el `routeManifest` no cambia.

## Riesgos y rollback

- Riesgo: pérdida de conteos ante crash antes del flush (≤60 s de uso):
  aceptado en ADR-0037 (analítica, no auditoría).
- Riesgo: ruido de badges en permisos nuevos. Mitigación: la alerta exige
  > 90 días desde el último uso **registrado**; los permisos sin registro se
  > distinguen («Sin uso registrado») y `pages` queda excluido.
- Rollback: revertir PR; la tabla queda inerte.

## Verificación

- Backend: tests unitarios del tracker y del guard; integración de la
  matriz; `npm run check`, `check:sdk`, `validate:ci`.
- Frontend: tests del controlador, stories, `validate:ci`.
- Staging: request autenticada a ruta con permiso → flush → `usage` visible
  en `GET /api/admin/permissions/matrix` y badge en la UI.
