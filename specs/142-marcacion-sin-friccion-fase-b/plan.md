# Plan 142: Marcación sin fricción (Fase B)

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Colación incompleta sin umbral (dominio)**: `canExitWithIncompleteBreak`
   pasa a permitir la salida siempre que exista inicio de colación sin fin y
   el inicio no sea futuro. `PunchService` conserva su vía de excepción
   (`BREAK_INCOMPLETE_TIMEOUT`, revisión solo sin pauta); el error
   `BREAK_INCOMPLETE_TOO_EARLY` queda solo como guarda ante inicio futuro.
2. **Bloqueo por licencia solo día completo**: en `PunchService`, leer las
   licencias vigentes hoy (findMany acotado) y bloquear solo si
   `deriveAbsenceKind(type)` ∈ {Licencia Médica, Vacaciones, DiaLibre}.
3. **Kiosco (`useKioskData`)**: derivar una fila abierta candidata
   (`entrada && !salida` y abierta o en anomalía abierta, vía predicados de
   `recordState`) incluyendo fechas pasadas, en la ruta IndexedDB y en la
   ruta fresca tras PIN (pageSize mayor). Habilitar acciones desde esa fila:
   fin siempre con fila abierta; colación según su estado; inicio fuera de
   jornada abierta de hoy o con fila abierta pasada.
4. **Panel del operador (`useClockingPanel`/`ClockingPanel`)**: exponer la
   fila abierta desde las últimas 5 filas y derivar los `disabled` desde
   ella (inicio también en anomalia/ausente/por_iniciar).
5. **Portal del trabajador**: exponer `hasOpenRecord` desde el hook y
   habilitar "Fin Jornada" con fila abierta aunque el estado sea anomalía.

## Archivos a tocar

| Archivo                                                            | Cambio                                        |
| ------------------------------------------------------------------ | --------------------------------------------- |
| `backend/src/domain/attendanceRules.ts`                            | `canExitWithIncompleteBreak` sin umbral       |
| `backend/src/services/PunchService.ts`                             | Excepción sin bloqueo; filtro `ON_LEAVE`      |
| `backend/tests/unit/domainRules.test.ts`                           | Casos de dominio actualizados                 |
| `backend/tests/integration/attendance.test.ts`                     | Caso <60 min ahora permitido                  |
| `backend/tests/integration/punch-friction-b.test.ts`               | Escenarios AC1–AC4                            |
| `backend/tests/fastify-integration/records.test.ts`                | Caso HTTP permiso vs. licencia                |
| `frontend/src/features/kiosk/hooks/useKioskData.ts`                | Fila abierta (pasada/anomalía) y habilitación |
| `frontend/src/features/time-control/hooks/useClockingPanel.ts`     | `openRecord` expuesto                         |
| `frontend/src/features/time-control/components/ClockingPanel.tsx`  | `disabled` desde fila abierta                 |
| `frontend/src/features/worker-portal/hooks/useWorkerPortalData.ts` | `hasOpenRecord`                               |
| `frontend/src/features/worker-portal/views/WorkerPortal.view.tsx`  | Fin habilitado con fila abierta               |
| Tests frontend afectados (kiosco/panel/worker)                     | Cobertura de habilitación                     |

## Contratos afectados

Ninguno: rutas, esquemas, `swagger.json` y SDK intactos. Sin migración.

## Riesgos y rollback

- Salidas con colación incompleta generarán más revisiones
  `BREAK_INCOMPLETE` (esperado: es el diseño, revisar en vez de bloquear).
- Permiso Especial ya no bloquea: si el permiso era de día completo, el
  punch igual procede y queda en auditoría; revertible por tipo en el filtro.
- UI: habilitar botones delega la validación al backend (mensajes existentes
  por toast). Rollback = revert; sin cambios de datos.

## Verificación

```bash
cd backend && npx vitest run tests/unit/domainRules.test.ts tests/unit/attendanceRules.test.ts
cd backend && npm run test:integration && npm run test:api:integration && npm run validate:ci
cd frontend && npm run check && npm run lint && npx vitest run <tests afectados>
npx storybook tools stories changed   # desde frontend; correr las afectadas
npm run spec:check && npm run docs:check && npm run preflight
```
