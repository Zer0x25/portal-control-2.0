# ADR-0038: Simplificacion Estados Registros

- Estado: Aceptado (implementado completo en specs 129–133)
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

- `TimeRecord.status` fue `String` libre en DB hasta la Fase 4b, cuando la
  columna se eliminó (spec 132); hasta entonces la disciplina la imponía el
  dominio, no la BD.
- `ClockingStatus` conserva valores redundantes (`fuera`,
  `en_jornada_post_colacion`) hasta la Fase 3/4.

## Cierre (specs 130–133)

- Fase 2 (spec 130): ejes persistidos `phase`/`absence_kind`/`review_reason` +
  resolución en `time_records`, con dual-write y backfill desde `status`.
- Fase 4a (spec 131): `ClockingStatus` 9→7, `Archivado` como flag de cuenta
  (`isArchived`) separado del rol, snapshot KPI mensual v4 con ejes por día.
- Fase 4b (spec 132): columna `time_records.status` eliminada; la API conserva
  el campo `status` computado vía `deriveLegacyStatus`, y el payload de
  integridad deriva el mismo string para preservar la cadena sellada.
- Fase 4c (spec 133): adaptador puente de `db.ts` retirado tras migrar todos
  los writes de tests/scripts a los ejes; sin deuda de vocabulario legacy en
  la capa Prisma.
- Contrato API (spec 134): los ejes se declaran en `AttendanceRecordResponse`
  (OpenAPI + SDK frontend); la adopción por la UI queda como incremento
  posterior.

## Referencias

- `specs/129-simplificacion-estados-registros/spec.md` — alcance y ACs.
- `specs/130-estados-dia-fase2-columnas/spec.md`, `specs/131-fase4-estados-clocking-archivado/spec.md`,
  `specs/132-fase4b-drop-status-column/spec.md`, `specs/133-fase4c-retirar-adaptador-legacy/spec.md`
  — ejecución por fases.
- `backend/src/domain/dayState.ts` — implementación de la derivación única.
- `backend/src/models/schemas/time-correction.schemas.ts:19` — enum canónico.
