# Plan 141: Marcación sin fricción (Fase A)

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Umbrales contra pauta (dominio puro)**: helpers
   `excessAnomalyThresholdHours(scheduledHours)` = `max(12, scheduled+2)` y
   `autoCloseThresholdHours(scheduledHours)` = `max(14, scheduled+4)` en
   `backend/src/domain/attendanceRules.ts`, con defaults históricos cuando no
   hay pauta (12/14). Unit tests primero.
2. **Selección de fila objetivo en `PunchService.handlePunch`** (misma
   transacción y lock advisory, sin N+1):
   a. Huérfana pasada `Laborando` abierta (fecha < hoy, la más reciente):
   prioritaria para salida/secuencia salvo `forcedType="entrada"`.
   b. Si no aplica, filas de hoy (≤5, `updatedAt desc`) con prioridad:
   `Laborando` abierta → anomalía abierta solo si `forcedType="salida"` →
   fila `phase=null` (legacy/Ausente). `Completado` y anomalía cerrada
   nunca son objetivo.
3. **Auto-cierre**: umbral por pauta (snapshot `scheduledHours`, fallback
   `kpiService.getEmployeeScheduleForDate` para la fecha de la fila, mismo
   patrón que el fallback de colación existente). No auto-cerrar cuando el
   intent es salida forzada: se registra la salida (anomalía si excede AC5).
4. **Guard anti-duplicado al crear entrada**: bloquear solo si existe hoy una
   fila `Laborando` abierta (entrada sin salida); las cerradas/anómalas ya no
   bloquean el segundo tramo. Se mantiene `ACTION_ALREADY_TAKEN` por campo.
5. **Exceso de jornada al salir**: límite AC5 con motivo dinámico
   (`ExcesoJornada` con el umbral efectivo); la salida siempre se registra.

## Archivos a tocar

| Archivo                                            | Cambio                                        |
| -------------------------------------------------- | --------------------------------------------- |
| `backend/src/domain/attendanceRules.ts`            | Helpers de umbral por pauta                   |
| `backend/src/services/PunchService.ts`             | Selección de fila, auto-cierre, guard, exceso |
| `backend/tests/unit/attendanceRules.test.ts`       | Tests de umbrales (AC5, AC6)                  |
| `backend/tests/integration/punch-friction.test.ts` | Escenarios AC1–AC8                            |
| `docs/adr/0039-marcacion-sin-friccion.md`          | Decisión permanente                           |

## Contratos afectados

Ninguno: `PunchSchema`, rutas, `swagger.json` y SDK quedan intactos (los
códigos de error existentes se conservan; `WORKDAY_FINISHED` deja de salir
del camino de creación tras cierre). Sin migración Prisma.

## Riesgos y rollback

- **Segundo tramo invisible en agregados de día** (KPI snapshot v4 y
  asistencia diaria asumen 1 fila/día): la Fase A solo corrige el punch; la
  agregación multi-tramo es Fase C (fuera de alcance, declarado en la spec).
- **Huérfana vs. entrada forzada**: con `forcedType="entrada"` la huérfana no
  se toca salvo auto-cierre por umbral; queda para revisión posterior.
- Rollback: revertir el commit de `PunchService.ts`/`attendanceRules.ts`;
  no hay cambios de datos persistidos incompatibles (filas extra por día son
  registros válidos que el código anterior listaría igual).

## Verificación

```bash
cd backend && npx vitest run tests/unit/attendanceRules.test.ts
cd backend && npm run test:integration   # suite acotada (incluye punch-friction)
cd backend && npm run check && npm run lint && npm run check:sdk
npm run docs:check && npm run preflight
```
