# Spec 130: Estados Dia Fase2 Columnas

- Estado: Implementado (Fases 2+3; Fase 4 pendiente)
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md` (dirección); spec 129 (Fases 0+1)

## Problema

Tras la spec 129 el vocabulario de `TimeRecord.status` está unificado y la derivación
vive en `backend/src/domain/dayState.ts`, pero `status` sigue siendo un `String` libre
que mezcla fase, ausencia y revisión. Persisten los costos de esa mezcla:

- La resolución de anomalías se guarda solo dentro del JSON `justification` y
  `resolve-anomaly` la **sobreescribe**; para saber si una anomalía está resuelta,
  `closureValidationService.ts:141-157` hace sniffing con `includes("Reconocida")`.
- No hay forma SQL de preguntar "anomalías abiertas" sin parsear JSON fila a fila.
- El motivo de la anomalía (`AUTO_CLOSE_EXCEEDED_14H`, exceso >12 h, colación
  incompleta) solo existe como string dentro de `justification`.

## Alcance

Dentro (Fases 2+3 de la dirección ADR-0038):

- Columnas nuevas nullables en `time_records` con enums Prisma reales:
  `phase` (`DayPhase`), `absence_kind` (`AbsenceKind`), `review_reason`
  (`ReviewReason`), `resolved_by`, `resolved_at`, `resolution`.
- Migración con backfill desde `status` (incluidos alias legacy `Permiso`,
  `CierreAutomatico`, `CerradoBySystem`, `Completo`, `Cerrado`, `Abierto`) y desde
  el JSON `justification` (`reason`, `resolution`, `metadata.resolvedBy/resolvedAt`).
- Dual-write en **todos** los escritores de `TimeRecord`: punch (create/update/
  auto-cierre inline), `saveRecord` (upsert), `resolve-anomaly` (create/update),
  `autoCloseService` (cierre y creación de ausencia), `LeaveService`
  (materialización create/updateMany), `CorrectionService` (auto-heal a
  `Completado`), seeder Fase 2 (`createMany`).
- `resolve-anomaly` persiste `resolvedBy/resolvedAt/resolution` como columnas al
  resolver, además del JSON histórico.
- Lectura con precedencia: `dayState` prefiere las columnas cuando están presentes
  (`phase`/`absence_kind`) y cae al `status` legacy cuando son null (filas previas
  o fixtures parciales). `closureValidationService` considera resuelta una anomalía
  con columnas de resolución sin necesidad de sniffing (fallback JSON solo para
  filas legacy sin columnas).
- Helpers de dominio para escritores: `dayFieldsForStatus(...)` y
  `reviewReasonFromJustification(...)`.

Fuera (explícito):

- Dropear la columna `status` (Fase 4): exige traducir el filtro `?status=` de la
  API y migrar los lectores frontend; se hará como migración contract separada
  cuando el dual-write esté verificado en producción.
- Reducción de `ClockingStatus` de 9 a 6 valores (cambio de contrato OpenAPI).
- Snapshot de evaluación persistido al cierre mensual más allá del
  `dailyBreakdown` actual (que ya consume el vocabulario unificado).
- Separar `Archivado` del rol de usuario a una columna de ciclo de vida.

## Criterios de aceptación

- [x] AC1: Given una BD con datos pre-migración (incluidos `Permiso`,
      `CierreAutomatico` y `justification` con `reason`/`resolution`), When corre la
      migración, Then `phase`/`absence_kind` quedan poblados según la tabla de la
      spec 129 y `review_reason`/`resolved_*` reflejan el JSON.
- [x] AC2: Given un registro con columnas presentes discrepantes del `status`,
      When se deriva fase/ausencia/clocking/asistencia, Then ganan las columnas;
      Given columnas en null, Then se deriva desde `status` (legacy) sin error.
- [x] AC3: Given un punch completo, un auto-cierre ≥14 h, una licencia
      materializada y una corrección que auto-sana una anomalía, When se leen las
      filas, Then `phase`/`absence_kind`/`review_reason` son consistentes con el
      `status` escrito (verificado en integración).
- [x] AC4: Given una anomalía resuelta vía `resolve-anomaly`, When se valida el
      cierre contable del rango, Then la fila persistida lleva
      `resolvedBy/resolvedAt/resolution` y no bloquea el cierre.
- [x] AC5: Given la suite de integración aislada, When corre contra una BD creada
      solo con migraciones, Then aplica la nueva migración sin error y los flujos de
      marcaje/correcciones/KPI pasan.
- [x] AC6: Given `check`, lint budget, unit e integración en backend y gates de
      raíz (`preflight`), Then todo pasa sin errores nuevos.

## Restricciones

Salvaguarda Prisma: columnas nullables (sin lock exclusivo prolongado en
`time_records`), índices vía migración estándar, prohibido dropear `status` en
esta fase (expand-and-contract). Backfill en una sola migración SQL auditada.
Sin N+1 nuevo: el dual-write es cálculo en memoria sobre datos ya cargados.

## Trazabilidad

- Tests: extensión de `backend/tests/unit/dayState.test.ts`; suites de integración
  existentes (kioskHardening, corrections, records) contra DB migrada.
- Docs: esta spec; ADR-0038 (dirección ya aprobada).
