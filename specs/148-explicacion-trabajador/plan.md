# Plan 148: Explicación al trabajador

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Util pura primero**: `explainDayState` en `utils/recordState.ts` reusando `deriveRecordPhase`/`deriveRecordAbsenceKind`; prioridad: virtual sin marcaje -> resuelto -> ausencia -> `reviewReason` -> anomalía manual -> fase Laborando (colación/jornada) -> Completado -> fallback `Ausente`. Tests en `calculations.test.ts` junto a los predicados existentes.
2. **Estado actual**: en `useWorkerPortalData`, derivar `statusExplanation` desde el registro abierto (`findOpenRecord` sobre último + mes) o el último registro; `null` mientras el estado es incierto. Expuesto como prop nueva de la vista.
3. **Vista**: bajo la insignia de identidad, bloque con título + detalle (`data-testid="worker-status-explanation"`); en historial, línea por registro en tarjeta móvil y bajo la fecha en escritorio, derivada en la vista desde cada `record` (función pura, sin estado).
4. **Cierre**: tests focalizados, `stories changed`, format/lint, preflight.

## Archivos a tocar

| Archivo                                                                     | Cambio                                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `frontend/src/utils/recordState.ts`                                         | `explainDayState` + tipo `DayStateExplanation`.                    |
| `frontend/src/utils/calculations.test.ts`                                   | Tests de la util por eje y fallback legacy.                        |
| `frontend/src/features/worker-portal/hooks/useWorkerPortalData.ts`          | `statusExplanation` derivada del registro relevante.               |
| `frontend/src/features/worker-portal/views/WorkerPortal.view.tsx`           | Bloque de estado actual + línea por registro (móvil y escritorio). |
| `frontend/src/features/worker-portal/containers/WorkerPortal.container.tsx` | Pasar la prop nueva si el cableado lo requiere.                    |
| Tests de vista/hook del portal (existentes)                                 | Ajustar fixtures y aserciones de explicación.                      |
| `specs/148-explicacion-trabajador/`                                         | Esta spec, plan y tareas.                                          |

## Contratos afectados

Ninguno. Sin backend, sin SDK, sin migraciones.

## Riesgos y rollback

- Texto que contradiga el backend: la prioridad espeja los predicados existentes (`deriveRecordPhase`/`deriveRecordAbsenceKind`, specs 137/138) y se cubre con tests por eje.
- Vista UI-PROTECTED: edición mínima y acotada a los dos puntos de las AC, aprobada por esta spec.
- Rollback: revertir el commit.

## Verificación

```bash
cd frontend && npm run check && npm run lint
cd frontend && npx vitest run src/utils/calculations.test.ts src/tests/features/worker-portal/
npx storybook tools stories changed
npm run spec:check && npm run preflight -- --pr
```
