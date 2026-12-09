# Plan técnico — Spec 125: Matriz RBAC v2

## Estrategia

### Fase 1 — Backend: índice de rutas derivado de los guards

1. **Etiquetado de guards** (`platform/fastify/permissions/guard.ts`): `requirePermission`
   y `requireAnyPermission` adjuntan `requiredPermissions: PermissionKey[]` a la
   función devuelta (propiedad tipada vía intersección). Sin cambio de comportamiento.
2. **Lector defensivo** (`getHookPermissions(hook)`): extrae el arreglo desde un
   `unknown` sin `any`; devuelve `[]` para hooks sin etiquetar (p. ej. `authenticate`).
3. **Store del índice** (`platform/fastify/permissions/routeIndex.ts`): holder en
   memoria `{ routes: PermissionRouteEntry[] }` con `resetPermissionRouteIndex()` y
   `recordPermissionRoute()`. Se resetea en cada `buildFastifyApp` (los tests
   construyen múltiples apps por proceso; el último build es la fuente vigente).
4. **Captura en `onRoute`** (`platform/fastify/app.ts`): el hook existente ya
   construye el `routeManifest`; ahí mismo, antes de sobreescribir `route.onRequest`,
   se extraen los permisos de los hooks originales y se registra la entrada
   `{method, url, authenticated, permissions}` por método.
5. **Servicio de matriz** (`services/permissions/permissionMatrixService.ts`): nueva
   dep opcional `routeIndex?: () => PermissionRouteEntry[]`; `PermissionMatrixView`
   gana `routes[]` (default `[]` en tests que no la inyectan). `catalogMatrix()`
   (fallback BD vacía) incluye también `routes` (puede venir vacío si no hay app).
6. **Wiring** (`services/adminFlows.ts`): `routeIndex: () => permissionRouteIndex.routes`.
   Es late-bound porque el singleton de servicio se crea antes que la app Fastify.

### Fase 2 — Frontend: servicio, controlador y vista

1. **Servicio** (`permissionMatrixService.ts` frontend): `PermissionMatrixData.routes:
PermissionRouteEntry[]` con `{method, url, authenticated, permissions}`.
2. **Controlador** (`usePermissionMatrixController.ts`): estado `query`, `filter`
   (`all|read|write|sensitive`), `category` bulk toggle, derivados
   `routesByPermission`, `rolesByPermission`, `rolesByRoute`, clasificación de método
   (`read` GET/HEAD/OPTIONS, `write` resto), conteos por rol/categoría y diff con
   descripciones para el modal.
3. **Vista** (`PermissionMatrixView.tsx`): descripción primero; clave y badges
   (MFA, Ver/Escribir por sus rutas) secundarios; rutas expandibles por permiso;
   buscador y chips de filtro; conteos; selector de categoría; diff en línea;
   barra de guardado fija; modal agrupado por descripción con conteo de rutas.
4. **Vista "Rutas"**: toggle interno `Matriz | Rutas` dentro de la pestaña Permisos.
   Tabla con método (Ver/Escribir), URL, permiso requerido, roles habilitados,
   buscador propio y enlace que posiciona el permiso en el editor.

### Fase 3 — Stories, contratos y cierre

- Fixture de stories con `routes` representativas (incl. ruta pública y solo-auth).
- `api:sync` (swagger + SDK) y regenerar snapshot `api-contract` si aplica.
- Docs: flujo de gobernanza §5 y wiki de autenticación (solo si el texto queda inexacto).
- Verificación en staging reconstruido: login SA → pestaña Permisos → ambas vistas.

## Archivos a tocar

| Archivo                                                                        | Cambio                                                    |
| :----------------------------------------------------------------------------- | :-------------------------------------------------------- |
| `backend/src/platform/fastify/permissions/guard.ts`                            | Etiqueta `requiredPermissions` en ambos factories         |
| `backend/src/platform/fastify/permissions/routeIndex.ts`                       | Nuevo: tipo, store, lector de hooks                       |
| `backend/src/platform/fastify/permissions/index.ts`                            | Exportar el nuevo módulo                                  |
| `backend/src/platform/fastify/app.ts`                                          | Capturar permisos en `onRoute`; reset del store por build |
| `backend/src/services/permissions/permissionMatrixService.ts`                  | `routes` en el payload vía dep inyectada                  |
| `backend/src/services/adminFlows.ts`                                           | Inyectar `routeIndex` late-bound                          |
| `backend/tests/unit/permissionsGuard.test.ts` (nuevo)                          | Etiquetado y lector defensivo                             |
| `backend/tests/unit/permissionMatrixService.test.ts`                           | `routes` presente con y sin inyección                     |
| `backend/tests/fastify-integration/permissionsMatrix.test.ts`                  | Índice coincide con rutas reales                          |
| `frontend/src/services/permissionMatrixService.ts`                             | Tipo `routes`                                             |
| `frontend/src/features/governance/hooks/usePermissionMatrixController.ts`      | Búsqueda, filtros, derivados, diff legible                |
| `frontend/src/features/governance/components/PermissionMatrixView.tsx`         | Editor intuitivo + vista Rutas                            |
| `frontend/src/features/governance/components/PermissionMatrixView.stories.tsx` | Fixture con rutas                                         |
| `frontend/src/tests/...`                                                       | Tests de controlador y vista                              |
| `backend/src/platform/openapi/operations.ts`                                   | Descripción de la operación GET matriz (incluye rutas)    |

## Contratos afectados

- `GET /api/admin/permissions/matrix`: aditivo — nuevo campo `data.routes[]`.
  Sin cambios en PUT ni en guards de acceso (AC8).
- `routeManifest` de Fastify: sin cambios de forma (la captura es paralela en el store).

## Riesgos y rollback

- **Multi-build en tests**: el store es de proceso; se resetea al inicio de cada
  `buildFastifyApp`. Si dos apps coexistieran, ganaría la última — aceptable hoy
  (nadie consulta el índice de una app anterior en el mismo proceso).
- **`onRoute` encapsulado**: el hook raíz ya captura >100 rutas del proceso
  protegido (evidencia: suite runtime); el índice hereda esa cobertura.
- **Hooks compuestos** (`requireAnyPermission`): la etiqueta guarda el arreglo
  completo; la UI lo presenta como "alguno de estos permisos".
- Rollback: revert de commits por fase; el índice no persiste datos.
