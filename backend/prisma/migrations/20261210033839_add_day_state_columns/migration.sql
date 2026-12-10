-- CreateEnum
CREATE TYPE "DayPhase" AS ENUM ('Laborando', 'Completado', 'AnomaliaManual');

-- CreateEnum
CREATE TYPE "AbsenceKind" AS ENUM ('Vacaciones', 'Licencia Médica', 'Permiso Especial', 'Feriado', 'DiaLibre');

-- CreateEnum
CREATE TYPE "ReviewReason" AS ENUM ('EXCEEDED_14H', 'EXCEEDED_12H', 'BREAK_INCOMPLETE', 'MISSING_EXIT', 'MISSING_ENTRY');

-- AlterTable
ALTER TABLE "time_records" ADD COLUMN     "absence_kind" "AbsenceKind",
ADD COLUMN     "phase" "DayPhase",
ADD COLUMN     "resolution" TEXT,
ADD COLUMN     "resolved_at" TIMESTAMP(3),
ADD COLUMN     "resolved_by" TEXT,
ADD COLUMN     "review_reason" "ReviewReason";

-- CreateIndex
CREATE INDEX "idx_time_records_phase_resolved" ON "time_records"("phase", "resolved_at");

-- Backfill (spec 130): ejes separados desde el status legacy, incluidos los
-- alias pre-normalización 2026-02 que aún pueden existir en datos históricos.
UPDATE "time_records"
SET
    "phase" = CASE
        WHEN "status" IN ('Laborando', 'Colacion', 'Abierto') THEN 'Laborando'::"DayPhase"
        WHEN "status" IN ('Completado', 'Completo', 'Cerrado') THEN 'Completado'::"DayPhase"
        WHEN "status" IN ('AnomaliaManual', 'CierreAutomatico', 'CerradoBySystem') THEN 'AnomaliaManual'::"DayPhase"
        ELSE NULL
    END,
    "absence_kind" = CASE "status"
        WHEN 'Vacaciones' THEN 'Vacaciones'::"AbsenceKind"
        WHEN 'Licencia Médica' THEN 'Licencia Médica'::"AbsenceKind"
        WHEN 'Permiso Especial' THEN 'Permiso Especial'::"AbsenceKind"
        WHEN 'Permiso' THEN 'Permiso Especial'::"AbsenceKind"
        WHEN 'Feriado' THEN 'Feriado'::"AbsenceKind"
        WHEN 'DiaLibre' THEN 'DiaLibre'::"AbsenceKind"
        ELSE NULL
    END;

-- Backfill de review_reason desde el motivo registrado en justification.
UPDATE "time_records"
SET "review_reason" = CASE
        WHEN ("justification"::jsonb ->> 'type') = 'ExcesoJornada' THEN 'EXCEEDED_12H'::"ReviewReason"
        WHEN ("justification"::jsonb ->> 'reason') = 'AUTO_CLOSE_EXCEEDED_14H' THEN 'EXCEEDED_14H'::"ReviewReason"
        WHEN ("justification"::jsonb ->> 'reason') = 'AUTO_CLOSE_END_OF_DAY' THEN 'MISSING_EXIT'::"ReviewReason"
        WHEN ("justification"::jsonb ->> 'reason') = 'BREAK_INCOMPLETE_TIMEOUT' THEN 'BREAK_INCOMPLETE'::"ReviewReason"
        WHEN ("justification"::jsonb ->> 'reason') = 'MISSING_MARK' THEN 'MISSING_ENTRY'::"ReviewReason"
        ELSE NULL
    END
WHERE "phase" = 'AnomaliaManual'::"DayPhase"
  AND "justification" LIKE '{%}';

-- Backfill de resolución desde justification (metadata de resolve-anomaly).
UPDATE "time_records"
SET
    "resolution" = ("justification"::jsonb ->> 'resolution'),
    "resolved_by" = ("justification"::jsonb #>> '{metadata,resolvedBy}'),
    "resolved_at" = CASE
        WHEN ("justification"::jsonb #>> '{metadata,resolvedAt}') ~ '^\d{4}-\d{2}-\d{2}[T ]'
        THEN ("justification"::jsonb #>> '{metadata,resolvedAt}')::timestamptz
        ELSE NULL
    END
WHERE "justification" LIKE '{%}'
  AND ("justification"::jsonb ->> 'resolution') IS NOT NULL;
