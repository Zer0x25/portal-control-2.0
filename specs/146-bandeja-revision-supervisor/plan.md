# Plan 146: Bandeja de revisión del supervisor

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Agrupador puro primero** (`reviewInboxGrouping`): clasifica cada registro en un grupo de revisión y devuelve grupos ordenados por conteo, con tests unitarios para física con motivo, virtual sin marcaje, anomalía manual sin motivo y abiertos.
2. **Tab "Revisión"**: nuevo id `reviews` en `SUPERVISOR_TABS`, tabs válidas, config con ícono y render lazy en el contenido del dashboard supervisor.
3. **Datos**: `useTimeRecordsQuery` con `showAnomalies: true` y rango rápido 7/30 días (por defecto 30), paginando hasta completar (`fetchNextPage`) igual que el panel de filtros de control horario.
4. **Resolución individual**: click en una fila abre el `AnomalyResolutionModal` existente (con `scheduleInfo: null` adaptado); confirmar usa `resolveAnomalyMutation` y la invalidación existente refresca la lista. "Editar manualmente" navega a `/time-control?startDate&endDate&show=anomalies` (mismo patrón que AccountingClosureTab).
5. **Estados y a11y**: loading, error con reintento, vacío; filas como botones con label descriptivo.

## Archivos a tocar

| Archivo                                                                                | Cambio                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `frontend/src/types/supervisor.ts`                                                     | Nuevo tab `reviews` en `SUPERVISOR_TABS`.                                                  |
| `frontend/src/features/supervisor-dashboard/hooks/useSupervisorDashboardTabs.ts`       | Agregar `reviews` a tabs válidas.                                                          |
| `frontend/src/features/supervisor-dashboard/hooks/useSupervisorDashboardTabsConfig.ts` | Tab "Revisión" con ícono de alerta.                                                        |
| `frontend/src/features/supervisor-dashboard/hooks/useSupervisorDashboardContent.tsx`   | Render lazy de la nueva tab.                                                               |
| `frontend/src/features/supervisor-dashboard/components/ReviewInboxTab.tsx`             | Bandeja: rangos, grupos, filas, estados y modal de resolución.                             |
| `frontend/src/features/supervisor-dashboard/utils/reviewInboxGrouping.ts` (+ test)     | Clasificación/agrupación pura por motivo.                                                  |
| `frontend/src/tests/features/supervisor-dashboard/ReviewInboxTab.test.tsx` (nuevo)     | Grupos visibles, apertura del modal y navegación de edición con mocks de queries/mutación. |
| `specs/146-bandeja-revision-supervisor/`                                               | Esta spec, plan y tareas.                                                                  |

## Contratos afectados

Ninguno: se consume `GET /api/records?showAnomalies=true` y `POST /api/records/:id/resolve-anomaly` existentes. Sin cambios en backend ni en SDK.

## Riesgos y rollback

- Volumen por período: con 30 días y paginación de 50, la tab pide todas las páginas de anomalías (ya acotado por `showAnomalies`); el rango 7 días reduce el costo inicial.
- Permiso de resolución: si el rol no tiene `records.write`, la mutación responde error y se muestra el toast existente; la bandeja no oculta la acción por rol en esta iteración.
- Rollback: revertir el commit; la tab desaparece sin efectos colaterales.

## Verificación

```bash
cd frontend && npm run check && npm run lint
cd frontend && npx vitest run src/features/supervisor-dashboard/utils/reviewInboxGrouping.test.ts src/tests/features/supervisor-dashboard/ReviewInboxTab.test.tsx
npx storybook tools stories changed
npm run spec:check && npm run preflight -- --pr
```
