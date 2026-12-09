# Plan 127: Simulador SoD CSV

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. Funciones puras en `usePermissionMatrixController.ts`:
   `buildAccessSimulation(permissions, routes, rolePermissions)` (páginas,
   rutas accesibles por tipo, rutas sin permiso),
   `buildSeparationOfDutiesWarnings(roleKey, draft, permissionMeta)` y
   `buildMatrixCsv(matrix, routesByPermission, kinds)`.
2. Estado en el controller: `simulatorRoleKey` (default: rol en edición),
   permisos efectivos del simulador (borrador si coincide con el rol en
   edición, si no los guardados), `sodWarnings` sobre el borrador y
   `exportMatrixCsv()` (descarga Blob).
3. Vista: tercer modo «Simulador» en el toggle, panel de simulación
   (resumen, páginas, permisos por categoría, rutas accesibles), bloque de
   alertas SoD en la vista Matriz y en el modal de confirmación, botón
   «Exportar CSV».
4. Cableado en el contenedor, stories nuevas y tests de las funciones puras.
5. Docs y verificación en staging (`PERMISSIONS_SOURCE=db`).

## Archivos a tocar

| Archivo                                                                        | Cambio                                               |
| ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `frontend/src/features/governance/hooks/usePermissionMatrixController.ts`      | Funciones puras + estado del simulador, SoD y export |
| `frontend/src/features/governance/components/PermissionMatrixView.tsx`         | Vista Simulador, alertas SoD, botón CSV              |
| `frontend/src/features/governance/containers/PermissionMatrix.container.tsx`   | Cableado de props nuevas                             |
| `frontend/src/features/governance/components/PermissionMatrixView.stories.tsx` | Stories de simulador y alertas                       |
| `frontend/src/tests/features/governance/usePermissionMatrixController.test.ts` | Tests de funciones puras (AC1–AC5)                   |
| `docs/flows/gobernanza-...md`, `wiki/Autenticacion-y-Seguridad.md`             | Documentación operativa                              |

## Contratos afectados

Ninguno: sin rutas nuevas ni cambios de esquema. El CSV se genera en cliente
desde el payload existente.

## Riesgos y rollback

- Riesgo: alertas SoD ruidosas (falsos positivos) que erosionen la confianza
  en el editor. Mitigación: reglas acotadas a combinaciones concretas y test
  de «administrador completo sin alertas».
- Rollback: revertir el PR; no hay estado persistido.

## Verificación

- `npx vitest run src/tests/features/governance/usePermissionMatrixController.test.ts`
- Stories del proyecto storybook para `PermissionMatrixView` + `stories changed`.
- `npm run validate:ci` en frontend, `npm run spec:check`, `npm run docs:check`.
- Staging: guardar un cambio con alerta SoD (debe permitirlo) y restaurar.
