# Tareas 132: Fase4b Drop Status Column

Spec: `./spec.md`. Plan: `./plan.md`.

- [x] T1: Tests deriveLegacyStatus + isAbsentLikeRecord SIN REGISTRO (AC3)
- [x] T2: Dominio: deriveLegacyStatus y ajuste de predicados (AC3)
- [x] T3: Adaptador legacy en db.ts para writes de TimeRecord (AC5)
- [x] T4: Escritores src sin status (Punch, autoClose, Leave, Correction, Phase2, TimeRecordService+resolve) (AC2)
- [x] T5: Lectores src por ejes (listRecords, closure, KPI, exports, punch queries) (AC2, AC4)
- [x] T6: Integridad: payload con status derivado y selects sin columna (AC2)
- [x] T7: Schema sin status + migración (backfill final, vista recreada, DROP COLUMN) y cliente regenerado (AC1)
- [x] T8: Gates completos en verde (AC6)
