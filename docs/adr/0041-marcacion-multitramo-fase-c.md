# ADR-0041: Agregación por día para jornadas multi-tramo

- Estado: Aceptado
- Fecha: 2026-12-11
- Autores: zer0x

## Contexto

Las specs 141/142 permiten más de un registro por empleado/día (segundo
tramo tras cierre o anomalía, turno nocturno). Los agregados diarios
asumían una fila por día: el snapshot KPI usaba `recordsForDay[0]`, la
asistencia diaria evaluaba atraso por fila y la matview sumaba la pauta
por fila. Evidencia en `specs/143-marcacion-multitramo-fase-c/spec.md`.

## Decisión

La unidad de agregación es el **día**, con reglas explícitas:

1. Horas trabajadas = suma de tramos reales. Las neutralizaciones por fila
   (horas presuntas de pauta ante anomalía sin salida o `ADM_ACK`) solo
   aplican cuando ese tramo es el **único** trabajado del día.
2. Pauta del día se cuenta **una vez** (snapshot de la fila trabajada).
3. Atraso se evalúa solo contra la **primera entrada** del día.
4. Ejes del día por prioridad: `Laborando > AnomaliaManual > Completado`;
   la ausencia (kind) solo cuenta cuando no hay punches ese día.
5. La matview mensual agrega primero por día y después por mes; el snapshot
   cacheado sube a versión 5 para invalidar agregados de una sola fila.

## Alternativas consideradas

1. Mantener agregados por fila y promediar en reportes — descartada: duplica
   pauta, pierde el segundo tramo y genera atrasos falsos.
2. Fusionar tramos en una sola fila al marcar de nuevo — descartada en
   ADR-0039: destruye trazabilidad de la fila cerrada/anómala.
3. Marcar el día multi-tramo siempre como anomalía — descartada: el segundo
   tramo legítimo (doble turno, reingreso) no es una falta.

## Consecuencias

Positivas:

- KPI, asistencia diaria y matview coinciden con la realidad multi-tramo.
- Los listados siguen mostrando cada tramo como fila propia (trazable).

Negativas / costos aceptados:

- El snapshot v4 en caché se invalida y se recalcula en el primer uso.
- Los días multi-tramo con anomalía abierta quedan en revisión aunque otro
  tramo esté completado (prioridad de ejes), por diseño.

## Referencias

- `specs/143-marcacion-multitramo-fase-c/spec.md` — criterios AC1–AC11.
- `backend/src/domain/dayState.ts` — `aggregateDayAxes`.
- `backend/src/services/kpi/KpiStatsService.ts` — agregación del snapshot.
- ADR-0039 — origen del multi-tramo (anomalía no bloquea).
