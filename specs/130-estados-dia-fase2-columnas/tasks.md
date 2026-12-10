# Tareas 130: Estados Dia Fase2 Columnas

Spec: `./spec.md`. Plan: `./plan.md`.

- [x] T1: Schema (enums DayPhase/AbsenceKind/ReviewReason + columnas) y migración con backfill auditada; regenerar cliente (AC1)
- [x] T2: Tests de precedencia de columnas y helpers de escritura en dayState (AC2)
- [x] T3: Extender dayState: lectura con precedencia + dayFieldsForStatus + reviewReasonFromJustification (AC2)
- [x] T4: Dual-write en PunchService, TimeRecordService, autoCloseService, LeaveService, CorrectionService y Phase2Service (AC3)
- [x] T5: resolve-anomaly persiste resolvedBy/resolvedAt/resolution; closureValidation usa columnas (AC4)
- [x] T6: dailyAttendance selecciona columnas y usa isAbsentLikeRecord (AC2, AC3)
- [x] T7: check, lint budget, unit + integración aislada y preflight en verde (AC5, AC6)
