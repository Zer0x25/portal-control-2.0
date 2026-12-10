-- Spec 132 (Fase 4b): se elimina time_records.status; la verdad son los ejes
-- phase/absence_kind (spec 130). El string histórico se deriva (deriveLegacyStatus).

-- 1) Barrido final: filas que hayan eludido el dual-write (scripts, fixtures).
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
    END
WHERE "phase" IS NULL
  AND "absence_kind" IS NULL
  AND "status" NOT IN ('Ausente', 'SinMarcajeTurnoAsignado');

-- 2) Recrear la vista materializada con el status derivado por ejes (misma forma).
DROP MATERIALIZED VIEW "monthly_employee_kpis";

CREATE MATERIALIZED VIEW monthly_employee_kpis AS
WITH daily_stats AS (
    SELECT
        employee_id,
        employee_name,
        employee_area,
        date,
        CASE
            WHEN entrada IS NOT NULL AND salida IS NOT NULL AND entrada <> 'SIN REGISTRO' AND salida <> 'SIN REGISTRO'
            THEN
                (EXTRACT(EPOCH FROM (salida::timestamp - entrada::timestamp)) / 3600) -
                COALESCE(
                    CASE
                        WHEN inicio_colacion IS NOT NULL AND fin_colacion IS NOT NULL
                        AND inicio_colacion <> 'SIN REGISTRO' AND fin_colacion <> 'SIN REGISTRO'
                        THEN EXTRACT(EPOCH FROM (fin_colacion::timestamp - inicio_colacion::timestamp)) / 3600
                        ELSE 0
                    END,
                    0
                )
            ELSE 0
        END as worked_hours,
        COALESCE(scheduled_hours, 0) as scheduled_hours,
        CASE
            WHEN absence_kind IS NOT NULL THEN absence_kind::text
            WHEN phase = 'Laborando' THEN CASE WHEN inicio_colacion IS NOT NULL AND fin_colacion IS NULL THEN 'Colacion' ELSE 'Laborando' END
            WHEN phase = 'Completado' THEN 'Completado'
            WHEN phase = 'AnomaliaManual' THEN 'AnomaliaManual'
            ELSE 'Ausente'
        END as status,
        date::DATE as db_date
    FROM time_records
    WHERE is_deleted = false
)
SELECT
    employee_id,
    MAX(employee_name) as employee_name,
    MAX(employee_area) as employee_area,
    TO_CHAR(db_date, 'YYYY-MM') as month,
    CAST(SUM(worked_hours) AS DECIMAL(10,2)) as total_worked,
    CAST(SUM(scheduled_hours) AS DECIMAL(10,2)) as total_scheduled,
    CAST(SUM(CASE WHEN worked_hours > scheduled_hours THEN worked_hours - scheduled_hours ELSE 0 END) AS DECIMAL(10,2)) as total_overtime,
    COUNT(CASE WHEN status = 'Ausente' THEN 1 END)::INTEGER as absence_count,
    COUNT(CASE WHEN status = 'Atraso' THEN 1 END)::INTEGER as tardiness_count
FROM daily_stats
GROUP BY employee_id, month;

CREATE UNIQUE INDEX idx_monthly_kpis_emp_month ON monthly_employee_kpis (employee_id, month);

-- 3) Drop de la columna legacy.
ALTER TABLE "time_records" DROP COLUMN "status";
