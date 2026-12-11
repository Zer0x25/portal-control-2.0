# Spec 143: Marcación sin fricción (Fase C — multi-tramo por día)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: `docs/adr/0041-marcacion-multitramo-fase-c.md`

## Problema

Las fases A/B (specs 141/142) permiten más de un registro por empleado/día
(segundo tramo tras cierre o anomalía), pero los agregados diarios siguen
asumiendo una fila por día:

- **Snapshot KPI mensual** (`KpiStatsService.calculateRangeMetrics`): usa
  `recordsForDay[0]` para worked/overtime, atraso, colación y ejes
  phase/absenceKind del día. Un segundo tramo completado no suma horas; el
  atraso se evalúa contra la entrada de una fila arbitraria del día.
- **Asistencia diaria** (`TimeRecordService.dailyAttendance`): presente/total
  ya son por Set de empleado, pero "late" se evalúa por fila: la entrada del
  segundo tramo (ej. 16:00 contra pauta 08:00) marca atraso falso aunque la
  primera entrada fue a horario.
- **Matview `monthly_employee_kpis`**: suma `scheduled_hours` por fila (un
  día multi-tramo duplica la pauta), calcula overtime por fila, y cuenta
  ausencias por fila y no por día.
- **Portal del trabajador**: `hasOpenRecord` solo mira el último registro;
  si el último es la fila de hoy (ausente), una jornada abierta de ayer en
  las demás filas no habilita "Fin Jornada".

## Alcance

Dentro:

- Agregación por día en el snapshot mensual: worked = suma de tramos reales
  (con ajuste de neutralizaciones de anomalía sin salida cuando hay otro
  tramo real), pauta una sola vez, overtime por día agregado, atraso solo
  por la primera entrada, colación = suma de colaciones completas, ejes por
  prioridad `Laborando > AnomaliaManual > Completado` y ausencia solo sin
  punches. Bump de versión de caché del snapshot (4→5).
- `dailyAttendance`: atraso solo por la primera entrada del empleado/día.
- Matview recreada agregando por día (migración nueva): pauta `MAX` por día,
  worked/overtime/ausencia por día.
- Helper puro `aggregateDayAxes` en el dominio de estados + espejo liviano
  en frontend (`findOpenRecord`), con tests.

Fuera (explícito):

- Cambios de contrato HTTP o de esquema de `time_records`.
- Reemplazo de filas por tramo en listados/exportaciones: cada tramo sigue
  siendo una fila visible en listados (es trazabilidad deseada, ADR-0039).

## Criterios de aceptación

- [x] AC1: `dailyAttendance` con dos tramos hoy (1ª entrada a horario, 2ª
      tarde) ⇒ `present=1, late=0`; con 1ª entrada tarde ⇒ `late=1`.
- [x] AC2: Snapshot de un día con 2 tramos completados 4h+4h y pauta 8h ⇒
      `workedHours=8, scheduledHours=8, overtime=0`, `phase=Completado`,
      `absenceKind=null`.
- [x] AC3: Snapshot con tramo completado + tramo en anomalía abierta sin
      salida el mismo día ⇒ `phase=AnomaliaManual` y `workedHours` = solo
      las horas reales del tramo completado (sin el presunto de pauta).
- [x] AC4: Snapshot con fila de permiso y fila trabajada el mismo día ⇒ el
      día no cuenta como leave:worked real y `absenceKind=null`.
- [x] AC5: Snapshot: `colacionMinutes` = suma de colaciones completas de los
      tramos; sin colación completa se conserva el fallback de pauta.
- [x] AC6: Snapshot: el atraso se evalúa solo con la primera entrada del
      día (status no es `Atraso` si la 1ª entrada fue a horario).
- [x] AC7: Matview: tras refresh, un día multi-tramo suma `total_worked` de
      ambos tramos, `total_scheduled` cuenta la pauta una sola vez, el
      overtime es por día agregado y un día trabajado multi-fila no cuenta
      como ausencia.
- [x] AC8: `aggregateDayAxes`: prioridad Laborando > AnomaliaManual >
      Completado; con punches el kind es null; sin punches se deriva de la
      fila de ausencia.
- [x] AC9: Caché mensual v4 deja de leerse (versión 5): un snapshot v4
      serializado ya no es válido en `readMonthlyBreakdown`.
- [x] AC10: Frontend: `findOpenRecord` encuentra la fila abierta (pasada o
      anomalía abierta) entre varias y el portal habilita "Fin Jornada" con
      ella aunque el último registro sea de hoy.
- [x] AC11: Gates: unit + integración acotada + API-integration backend,
      frontend check/lint/jsdom afectado, migración aplicada en DB de test,
      spec/docs checks y preflight.

## Restricciones

- Migración solo recrea la matview (sin tocar `time_records`); rollback =
  revertir el commit + migración inversa recreando la definición anterior.
- Batch-fetch se mantiene: la agregación opera sobre el `recordsMap` ya
  cargado del período, sin consultas por día.
- Artículo 22 conserva su semántica actual (métricas en cero en el builder).

## Trazabilidad

- Tests que lo probarán: `backend/tests/unit/dayState.test.ts`,
  `backend/tests/unit/monthlyBreakdown.test.ts`,
  `backend/tests/integration/punch-friction-c.test.ts` (snapshot vía
  `KpiStatsService.calculateRangeMetrics`, `dailyAttendance`, matview),
  `frontend/src/utils/calculations.test.ts` (`findOpenRecord`).
- Docs a actualizar: ADR-0041.
