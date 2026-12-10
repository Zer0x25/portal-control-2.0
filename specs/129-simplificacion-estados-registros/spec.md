# Spec 129: Simplificacion Estados Registros

- Estado: Implementado (Fases 0+1; Fases 2–4 pendientes de decisión)
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`

## Problema

`TimeRecord.status` es un `String` libre en DB que mezcla cuatro dimensiones: fase de
marcaje (`Laborando/Colacion/Completado`), calidad (`AnomaliaManual`,
`SinMarcajeTurnoAsignado`), ausencia injustificada (`Ausente`) y ausencia
justificada/planificación (`Vacaciones`, `Licencia Médica`, `Permiso Especial`,
`DiaLibre`, `Feriado`). Alrededor crecieron 4 vocabularios derivados
(`ClockingStatus`, `AttendanceStatus`, `PlanningStatus`, status diario KPI) computados
en 5+ lugares con listas divergentes:

- Backend (`time-correction.schemas.ts:20-31`, 10 valores) omite `Licencia Médica`
  que `LeaveService` sí escribe; el zod frontend (`types/schemas.ts:75-87`) incluye
  `Permiso` y excluye `Licencia Médica`; `types/time.ts:6-18` incluye `Licencia Médica`
  y excluye `Permiso`.
- `ABSENT_LIKE_STATUSES` (`TimeRecordService.ts:1080-1086`) omite `Licencia Médica`.
- `KpiStatsService.STATUS_AS_STATE` incluye el alias muerto `Permiso`;
  `ExportService.ts:226` filtra por `CierreAutomatico`, eliminado en la migración
  `20260226102000_normalize_time_record_statuses`.
- `SinMarcajeTurnoAsignado` es fila virtual en `closureValidationService.ts:213-223`
  y fila persistida en `TimeRecordService.ts:890,1015`: misma etiqueta, dos semánticas.
- `TimeRecordWriteSchema.status` acepta cualquier string (`time-correction.schemas.ts:13`).

## Alcance

Dentro (Fases 0+1):

- Enum canónico único de `TimeRecordStatus` (11 valores: los 10 actuales +
  `Licencia Médica`) como única fuente backend; SDK frontend regenerado desde él.
- Corrección de las divergencias frontend: `DailyTimeRecordSchema` sin `Permiso` y
  con `Licencia Médica`; `EmployeeSchema.status` alineado a `Activo/Archivado`.
- `CorrectionRequestRecordSchema.status` tipado como enum
  (`pending/approved/rejected`).
- Módulo de dominio puro `backend/src/domain/dayState.ts` con derivación única:
  normalización de legacy, `phase`, `absenceKind`, predicados
  (`isAbsentLike`, `isJustifiedAbsence`, `isTerminal`, `isSpecialPermit`),
  `deriveClockingStatus`, `deriveAttendanceStatus` y
  `normalizeStateFromTimeRecordStatus` (salida KPI).
- Reemplazo de las listas repartidas por los predicados: `TimeRecordService`
  (`ABSENT_LIKE_STATUSES`, mapas de attendance), `KpiStatsService`,
  `KpiAggregationService`, `autoCloseService`, `PunchService`
  (`LEAVE_DAY_STATUSES`) y `ExportService` (fuera `CierreAutomatico`).
- Limpieza: `UserSchema.role` se alinea a los valores reales del backend
  (`Reloj_Control`, `Administrador`); `Archivado` se conserva porque el enum Prisma
  aún lo emite hasta separar el ciclo de vida en Fase 2. Los valores históricos de
  `TimeRecord` se siguen aceptando vía normalización en el borde.

Fuera (explícito, Fases 2–4 quedan para spec futura):

- Columnas nuevas `phase/absenceKind/reviewReason/resolved*` y enum Prisma de
  `TimeRecord` (migración de datos).
- Reducción del vocabulario `ClockingStatus` de 9 a 6 valores (cambio de contrato).
- Persistir snapshot de evaluación al cierre mensual y cola de revisión consultable.
- `User.role=Archivado` como columna separada (hoy: jerarquía front sin el valor).

## Criterios de aceptación

- [x] AC1: Given el contrato OpenAPI generador, When se regenera el SDK, Then
      `TimeRecordStatus` en backend, `swagger.json` y `api-schema.ts` contienen
      exactamente los mismos 11 valores (incluye `Licencia Médica`, excluye `Permiso`).
- [x] AC2: Given una fila con `status="Licencia Médica"`, When se calcula la serie
      diaria de asistencia, Then no cuenta como presente (predicado único incluye licencia).
- [x] AC3: Given valores legacy (`CierreAutomatico`, `CerradoBySystem`, `Permiso`),
      When pasan por la normalización de dominio, Then mapean a
      `AnomaliaManual`/`Permiso Especial` y ningún servicio filtra por el literal legacy.
- [x] AC4: Given el módulo `dayState`, When se derivan phase/absenceKind/clocking/
      attendance desde un registro, Then el resultado coincide con la semántica previa
      para los casos canónicos (tests unitarios del módulo).
- [x] AC5: Given `POST` de escritura de registro con `status` fuera del enum,
      When lo valida el schema, Then responde 400 (no acepta strings arbitrarios).
- [x] AC6: Given los schemas frontend, When se parsea un empleado/trabajador,
      Then `EmployeeSchema.status ∈ {Activo, Archivado}` y `DailyTimeRecordSchema.status`
      excluye `Permiso` e incluye `Licencia Médica`.
- [x] AC7: Given `check:sdk`, type checks y suites afectadas en backend y frontend,
      When se ejecutan en CI local, Then pasan sin errores nuevos (lint budget 0/0).

## Restricciones

Constitución II (contratos sync: todo cambio de schema regenera swagger + SDK en el
mismo cambio), III (Bolt: sin N+1; la derivación es pura y en memoria), IV (sin
`any` nuevo en `src/`). Sin migración Prisma en esta fase ⇒ rollback = revertir el
commit. Compatibilidad: `AttendanceRecordResponse.status` y `ClockingStatus` no
cambian de forma (solo se agrega `Licencia Médica` al enum, que el frontend ya tipaba).

## Trazabilidad

- Tests: `backend/tests/unit/dayState.test.ts`; suites existentes de KPI/punch/cierre.
- Docs: ADR-0038; esta spec.
