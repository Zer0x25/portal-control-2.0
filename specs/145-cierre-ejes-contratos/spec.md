# Spec 145: Cierre Ejes Contratos

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: ADR-0038 (ejes canónicos); sin ADR nuevo salvo que la implementación introduzca una decisión permanente adicional.

## Problema

Las specs 129–143 dejaron los ejes `phase`, `absenceKind` y `reviewReason` como fuente de verdad en backend y en los tipos del frontend, pero quedan tres cierres pendientes:

- La exportación de records emite `employeeRut` en CSV y en la vista JSON sin declararlo en el contrato OpenAPI/SDK (`StreamExportService.ts`, `TimeRecordService.ts`); hoy solo tests puntuales lo esperan.
- Las pantallas de records todavía filtran por el `status` legacy derivado o por categorías operacionales, no por los ejes; los ejes viajan en el payload pero no son la entrada de filtrado.
- La conformidad runtime↔contrato de la spec 139 cubre records, pero no export, KPI ni dashboard.

## Alcance

Dentro:

- Declarar `employeeRut` en el contrato de exportación/vista de records y regenerar OpenAPI/SDK, manteniendo el CSV actual.
- Exponer filtrado por ejes (`phase`, `absenceKind`, `reviewReason`) en backend para listados/exportación de records, sin migración de base de datos.
- Migrar los filtros visibles de records en frontend a Fase, Tipo de ausencia y Motivo de revisión; `status` queda solo como campo derivado de lectura.
- Agregar tests de conformidad runtime↔schema para export, KPI y dashboard, corrigiendo o declarando cualquier drift encontrado.

Fuera (explícito):

- Cambios a la semántica de marcación de las specs 141–143.
- Eliminar el campo derivado `status` de las respuestas en esta spec.
- Resolver el registro histórico con integridad rota conocido (`MISSING-EMP-1001-2026-12-08`), que queda documentado sin tocar.
- Migraciones Prisma o backfill de ejes históricos nulos.

## Criterios de aceptación

- [x] AC1: `employeeRut` está declarado en el contrato de records export/view, viaja en runtime igual que hoy y el header/orden del CSV no cambia.
- [x] AC2: Los listados/exportación de records aceptan filtros por `phase`, `absenceKind` y `reviewReason`; los tests prueban al menos un caso por eje y el comportamiento con valores nulos heredados.
- [x] AC3: La UI de records filtra por Fase, Tipo de ausencia y Motivo de revisión sin depender del filtro `status`; `status` solo se muestra como derivado si el payload lo trae.
- [x] AC4: Existen aserciones de conformidad runtime↔schema para export, KPI y dashboard; todo drift detectado queda corregido o declarado en el contrato.
- [x] AC5: OpenAPI y SDK frontend quedan sincronizados (`npm run check:sdk` en verde) tras cualquier cambio de contrato.
- [x] AC6: Gates afectadas en verde: backend `check` + API-integration focalizada, frontend `check` + tests focalizados, `spec:check` y preflight según aplique.

## Restricciones

- Compatibilidad: no romper consumidores actuales de export; `employeeRut` se declara, no se elimina.
- Sin migración de datos: los ejes nulos históricos se tratan como no-coincidentes salvo que un filtro se defina explícitamente para nullables.
- Rollback: revertir commits de la spec; no hay cambios de esquema que revertir en base de datos.
- Constitución I–V: spec previa al código, tipos del SDK como fuente, batch-fetch donde aplique y cero `any` nuevo en `src/`.

## Trazabilidad

- Tests que lo probarán: `backend/tests/fastify-integration/recordsViewExport.test.ts`, suite de KPI/dashboard en `backend/tests/fastify-integration/`, tests de servicios de export y tests de componentes de filtros en frontend.
- Docs a actualizar: `swagger.json` y SDK generados; notas en esta spec si el filtro `status` legacy se mantiene como alias temporal deprecado.
