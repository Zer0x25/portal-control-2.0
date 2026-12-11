# Plan 145: Cierre Ejes Contratos

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Tests primero**: agregar/ajustar aserciones de conformidad para export (JSON + CSV), KPI y dashboard; reproducir el drift de `employeeRut` no declarado antes de tocar schemas.
2. **Contrato**: declarar `employeeRut` nullable donde aplique, regenerar OpenAPI/SDK y verificar `check:sdk`.
3. **Query por ejes**: extender schemas/flows de records y export para aceptar `phase`, `absenceKind` y `reviewReason` (simple o múltiple según convención existente de query arrays), manteniendo `status` como alias legacy solo si ya hay clientes que lo envíen.
4. **UI por ejes**: reemplazar el filtro único de records por selectores de Fase, Tipo de ausencia y Motivo de revisión usando los enums del SDK; actualizar tests/stories afectadas.
5. **Cierre**: validaciones focalizadas, `spec:check`, `docs:check` si hay docs tocados y preflight.

## Archivos a tocar

| Archivo                                                                  | Cambio                                                                                                   |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `backend/src/platform/openapi/**` + schemas de rutas                     | Declarar `employeeRut` y query params por ejes donde aplique.                                            |
| `backend/src/modules/records/**` / `backend/src/modules/importExport/**` | Aceptar y propagar filtros `phase`, `absenceKind`, `reviewReason`.                                       |
| `backend/src/services/TimeRecordService.ts`                              | Mantener `employeeRut` en la vista export; filtrado por ejes sin N+1.                                    |
| `backend/src/services/export/StreamExportService.ts`                     | Conservar CSV/`employeeRut`; alinear el stream con los filtros por ejes.                                 |
| `backend/tests/fastify-integration/**`                                   | Conformidad runtime↔schema: export, KPI y dashboard.                                                     |
| `frontend/src/features/time-control/**` y pantallas de records           | Filtros visibles por Fase, Tipo de ausencia y Motivo de revisión.                                        |
| `frontend/src/features/supervisor-dashboard/**`                          | Solo si un filtro de records vive ahí; las categorías en vivo se documentan como derivación operacional. |
| `frontend/src/types/**` (generado)                                       | Regeneración SDK; no editar a mano.                                                                      |
| `specs/145-cierre-ejes-contratos/**`                                     | Esta spec, plan y tareas.                                                                                |

## Contratos afectados

- OpenAPI: campos de respuesta export (`employeeRut`) y query params de records/export por ejes.
- SDK frontend: regenerado con `api:sync`/`check:sdk`.
- Sin migración Prisma. `status` derivado permanece en respuestas durante esta spec.

## Riesgos y rollback

- Semántica de filtros con ejes nulos: definir y testear que null no coincide con un valor concreto; si se requiere "sin valor", debe ser explícito.
- Dashboard en vivo usa categorías como `en_jornada`/`sin_turno`: no confundirlas con el filtro de records por ejes.
- Consumidores de CSV pueden depender del orden de columnas: no reordenar `employeeRut`.
- Rollback: revertir el/los commits de la spec; no hay rollback de datos.

## Verificación

```bash
cd backend && npm run check && npm run check:sdk
cd backend && npm run test:api:integration -- recordsViewExport kpis
cd frontend && npm run check && npm run lint
npm run spec:check && npm run preflight -- --pr
```
