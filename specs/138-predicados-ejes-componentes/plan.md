# Plan 138: Predicados Ejes Componentes

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Helpers** (`utils/calculations.ts`, junto a `deriveRecordPhase`):
   - `isOpenRecord(record)`: `deriveRecordPhase(record) === "Laborando"`
     (cubre fase persistida y fallback `status` Laborando/Colacion).
   - `isAnomalyRecord(record)`: si el registro trae ejes
     (`phase !== undefined`): fase `AnomaliaManual`, o
     (`phase === null && absenceKind == null && !resolvedAt && Boolean(entrada)`).
     Si no trae ejes: fallback `status` AnomaliaManual/SinMarcajeTurnoAsignado.
   - `deriveRecordPhase` pasa a aceptar forma estructural mínima
     (`Pick<DailyTimeRecord, "phase" | "status">`) para servir también a
     `TeamAnomalyRecord`.
2. **Migración de sitios** (sin tocar props ni markup):
   - `QuickActionModal.view.tsx`: condición de la sección resolver →
     `isAnomalyRecord(record)`.
   - `useQuickActionModalController.ts`: `isShiftOpen` → `isOpenRecord(record)`.
   - `TimeRecordRow.tsx`: barra de progreso → `isOpenRecord(record)`.
   - `AnomaliesModal.tsx`: `describeAnomaly` jornada abierta →
     `isOpenRecord(anomaly)`.
3. **Tests**: casos nuevos en `calculations.test.ts` para ambos predicados
   (ejes/fallback/resuelto/justificado). Correr suites de componentes
   afectados y `npx storybook tools stories changed` (deben ser ninguna o
   solo smoke sin cambios visuales).
4. Puertas frontend completas + raíz.

## Archivos a tocar

| Archivo                                                                     | Cambio                                                                      |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `frontend/src/utils/calculations.ts`                                        | `isOpenRecord`, `isAnomalyRecord`; firma estructural de `deriveRecordPhase` |
| `frontend/src/utils/calculations.test.ts`                                   | Casos de predicados por ejes                                                |
| `frontend/src/features/time-control/components/QuickActionModal.view.tsx`   | Sección anomalía vía `isAnomalyRecord`                                      |
| `frontend/src/features/time-control/hooks/useQuickActionModalController.ts` | `isShiftOpen` vía `isOpenRecord`                                            |
| `frontend/src/features/time-control/components/TimeRecordRow.tsx`           | Barra de progreso vía `isOpenRecord`                                        |
| `frontend/src/features/dashboard/components/AnomaliesModal.tsx`             | Clasificación jornada excedida vía `isOpenRecord`                           |
| `specs/138-predicados-ejes-componentes/*`                                   | Spec, plan y tareas                                                         |

## Contratos afectados

Ninguno: sin cambios de props, backend ni API. Cambio de comportamiento
acotado: registros reales sin marcaje (ejes null + entrada, sin resolver)
vuelven a mostrar la acción de resolver anomalía en el modal, coherente con
`showAnomalies` del backend.

## Riesgos y rollback

- Un registro de ausencia injustificada con `entrada: "SIN REGISTRO"` caería
  en la rama SinMarcaje (igual que en `showAnomalies` backend, que lo lista
  como anomalía): las acciones del modal son las de resolución de anomalía,
  apropiadas para ese caso.
- Rollback: revertir el commit restaura los predicados por `status`.

## Verificación

```bash
# frontend/
npm run check && npm run lint
npx vitest run src/utils/calculations.test.ts src/tests/features/time-control/useQuickActionModalController.test.ts src/tests/components/time_control/TimeRecordRow.spec.tsx src/tests/features/dashboard/AnomaliesModal.test.tsx
npx storybook tools stories changed
npm run validate:ci:coverage
# raíz/
npm run preflight
```
