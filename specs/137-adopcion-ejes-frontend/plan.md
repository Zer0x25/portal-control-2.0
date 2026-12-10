# Plan 137: Adopcion Ejes Frontend

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Tipos desde SDK**: en `types/time.ts` reemplazar las uniones literales de
   `TimeRecordStatus`, `AttendanceStatus`, `DayPhase`, `AbsenceKind` y
   `ReviewReason` por aliases a `components["schemas"][...]` (import type
   desde `./api-schema`); ídem `ClockingStatus` en `types/ui.ts`. Verificar
   que el barrel `types/index.ts` sigue exportando los mismos nombres.
   Atención a la quirk del generador en `absenceKind` (`& unknown`): si el
   alias degrada a `unknown` y rompe consumers, se mantiene el literal con
   comentario y aserción de paridad vía test de tipos existente.
2. **Derivación axes-first** (`utils/calculations.ts`): helper interno
   `deriveRecordPhase(record)` que espeja `derivePhase` backend
   (`phase` persistida → gana; si no, `status` Laborando/Colacion→Laborando,
   Completado→Completado, AnomaliaManual→AnomaliaManual; resto null).
   - `getEmployeeClockingStatus`: quitar el early-return por falta de
     `status`; switch por fase derivada (mismos timestamps para
     colación/jornada).
   - `calculateDailyHours`: caso anomalía → `phase === "AnomaliaManual"`;
     caso jornada abierta → `phase === "Laborando"`.
3. **Zod runtime**: agregar `phase`/`absenceKind`/`reviewReason`/`resolvedBy`/
   `resolvedAt`/`resolution` opcionales a `DailyTimeRecordSchema`
   (`types/schemas.ts`) con `z.enum` literales de los DbValues.
4. **Tests**: en `calculations.test.ts` agregar casos axes-first (ejes ganan,
   solo-ejes sin status vía cast parcial al estilo del archivo, fallback).
   Los tests existentes de solo-`status` deben seguir verdes sin cambios.
5. Puertas frontend completas + raíz; confirmar `catalog:manifest:check`
   sin diff (no se tocan componentes ni stories).

## Archivos a tocar

| Archivo                                   | Cambio                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `frontend/src/types/time.ts`              | Aliases SDK para los 5 enums; se mantienen campos de ejes en `DailyTimeRecord` |
| `frontend/src/types/ui.ts`                | `ClockingStatus` alias SDK                                                     |
| `frontend/src/types/schemas.ts`           | Campos de ejes opcionales en `DailyTimeRecordSchema`                           |
| `frontend/src/utils/calculations.ts`      | `deriveRecordPhase` + uso en clocking y casos especiales                       |
| `frontend/src/utils/calculations.test.ts` | Casos axes-first y solo-ejes                                                   |
| `specs/137-adopcion-ejes-frontend/*`      | Spec, plan y tareas                                                            |

## Contratos afectados

Ninguno nuevo: se consume el contrato ya declarado (spec 134). Sin cambios
en backend, swagger ni SDK.

## Riesgos y rollback

- Quirk `& unknown` del generador en `absenceKind`: mitigación en paso 1
  (fallback a literal documentado si rompe tipos).
- Registros locales en IndexedDB con solo `status`: el fallback por `status`
  conserva la derivación actual bit a bit.
- Rollback: revertir el commit.

## Verificación

```bash
# frontend/
npm run check && npm run lint
npm run test:run:ci        # jsdom: calculations + suites existentes
npm run catalog:manifest:check
npm run validate:ci:coverage
# raíz/
npm run lint:budget && npm run spec:check && npm run docs:check && npm run preflight
```
