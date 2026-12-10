# ADR-0038: Simplificacion Estados Registros

- Estado: Aceptado (Fases 0+1 implementadas en spec 129; Fases 2–4 propuestas)
- Fecha: 2026-12-10
- Autores: zer0x

## Contexto

`TimeRecord.status` (`backend/prisma/schema.prisma:153`, `String` libre) mezcla fase
de marcaje, calidad del registro, ausencia injustificada y ausencia
justificada/planificación en un solo campo. Cuatro vocabularios derivados
(`ClockingStatus` en `time-correction.schemas.ts:34`, `AttendanceStatus` en
`time-correction.schemas.ts:48`, `PlanningStatus` en `frontend/src/types/derived.ts:5`,
status diario KPI en `KpiStatsService.ts:302`) se computan con listas divergentes:
el enum backend omite `Licencia Médica`, el zod frontend incluye `Permiso` y omite
`Licencia Médica`, `ABSENT_LIKE_STATUSES` (`TimeRecordService.ts:1080`) omite
`Licencia Médica`, y `ExportService.ts:226` aún filtra por `CierreAutomatico`
(eliminado por la migración `20260226102000`).

## Decisión

1. Existe **un único enum canónico** de `TimeRecordStatus` (11 valores) definido en
   el backend y propagado al frontend solo vía el SDK generado. Ningún schema
   frontend redefine el vocabulario.
2. Existe **una única derivación de dominio** del estado del día
   (`backend/src/domain/dayState.ts`): normalización de valores legacy en el borde,
   predicados (`isAbsentLike`, `isJustifiedAbsence`, `isTerminalDayStatus`,
   `isSpecialPermitStatus`) y derivados (`phase`, `absenceKind`, clocking,
   attendance). Los servicios consumen predicados; está prohibido redefinir listas
   de statuses en servicios.
3. Dirección (Fases 2–4, spec futura): persistir ejes separados —
   `phase` (3 valores), `absenceKind` (nullable, desde `LeaveRecord`/calendario),
   `reviewReason + resolved*` — y derivar `Ausente/SinMarcaje` como resultado,
   eliminando dos nombres para el mismo hecho.

## Alternativas consideradas

1. **Enum Prisma inmediato sobre `TimeRecord.status`** — descartada en esta fase:
   exige migración de datos con 11 valores y rompe el JSON congelado del caché KPI
   mensual; se hará como expand en Fase 2 con resguardo.
2. **Mantener vocabularios por consumidor con tests cruzados** — descartada: es el
   estado actual; los tests cruzados no evitan que cada servicio agregue su lista.
3. **Reducir `ClockingStatus` ya** — descartada en esta fase: es cambio de contrato
   OpenAPI visible; se centraliza primero la derivación conservando la forma.

## Consecuencias

Positivas:

- Una sola definición de "ausente"/"justificado"/"terminal" (corrige el bug de
  `Licencia Médica` en la serie diaria).
- El SDK generado se vuelve la única fuente del enum en frontend.
- Los legacy (`CierreAutomatico`, `Permiso`) quedan confinados a la normalización.

Negativas / costos aceptados:

- `TimeRecord.status` sigue siendo `String` libre en DB hasta la Fase 2; la
  disciplina la impone el dominio, no la BD.
- `ClockingStatus` conserva valores redundantes (`fuera`,
  `en_jornada_post_colacion`) hasta la Fase 3/4.

## Referencias

- `specs/129-simplificacion-estados-registros/spec.md` — alcance y ACs.
- `backend/src/domain/dayState.ts` — implementación de la derivación única.
- `backend/src/models/schemas/time-correction.schemas.ts:19` — enum canónico.
