-- Spec 143 (Fase C): la matview mensual agrega primero por día.
-- Con jornadas multi-tramo (specs 141/142) la pauta se cuenta una vez por
-- día (MAX), el trabajado/overtime se calcula sobre el día agregado y la
-- ausencia cuenta días, no filas. La definición por fila se conserva en
-- row_stats; solo cambia la agregación daily_stats -> mensual.

DROP MATERIALIZED VIEW "monthly_employee_kpis";

CREATE MATERIALIZED VIEW monthly_employee_kpis AS
WITH row_stats AS (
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
        (entrada IS NOT NULL AND entrada <> 'SIN REGISTRO') as has_punch,
        (salida IS NOT NULL AND salida <> 'SIN REGISTRO') as has_exit,
        date::DATE as db_date
    FROM time_records
    WHERE is_deleted = false
), daily_stats AS (
    SELECT
        employee_id,
        MAX(employee_name) as employee_name,
        MAX(employee_area) as employee_area,
        db_date,
        SUM(worked_hours) as worked_hours,
        MAX(scheduled_hours) as scheduled_hours,
        CASE
            WHEN BOOL_OR(status = 'Laborando' OR status = 'Colacion')
                THEN CASE WHEN BOOL_OR(status = 'Colacion') THEN 'Colacion' ELSE 'Laborando' END
            WHEN BOOL_OR(status = 'AnomaliaManual') THEN 'AnomaliaManual'
            WHEN BOOL_OR(status = 'Completado') THEN 'Completado'
            WHEN BOOL_OR(has_exit) THEN 'Completado'
            WHEN BOOL_OR(has_punch) THEN 'Laborando'
            WHEN BOOL_OR(status <> 'Ausente') THEN MAX(status)
            ELSE 'Ausente'
        END as status
    FROM row_stats
    GROUP BY employee_id, db_date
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
