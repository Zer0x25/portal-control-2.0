# Tareas — Spec 125: Matriz RBAC v2

- [x] T1: Tests unitarios de etiquetado de guards y lector defensivo de hooks (AC1, AC2)
- [x] T2: Store `routeIndex` + captura en `onRoute` de `buildFastifyApp` (AC1, AC2)
- [x] T3: `routes[]` en el payload de la matriz (servicio + wiring late-bound) y tests de servicio e integración (AC3, AC8)
- [x] T4: Tipos frontend del payload y derivados del controlador: búsqueda, filtros lectura/escritura/MFA, rutas y roles por permiso/ruta, conteos (AC4, AC5)
- [x] T5: Editor intuitivo en `PermissionMatrixView`: descripción primero, rutas expandibles, acciones por categoría, diff en línea, modal legible (AC4, AC5, AC6, AC8)
- [x] T6: Vista inversa "Rutas" con buscador y roles habilitados por ruta (AC7)
- [x] T7: Fixture de stories con rutas y tests de vista/controlador en verde (AC9)
- [ ] T8: Sync de contratos (`api:sync`, snapshot `api-contract`) y `check:sdk` sin drift (AC9)
- [ ] T9: `validate:ci` backend + frontend, staging reconstruido con verificación visual de ambas vistas, spec marcada Implementado (AC9)
