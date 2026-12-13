-- Particionado mensual de audit_logs (spec 157): rango por timestamp,
-- partición default para fuera de rango, migración de datos en la misma
-- transacción. Los índices recrean los nombres que Prisma espera.

ALTER TABLE "audit_logs" RENAME TO "audit_logs_pre157";

CREATE TABLE "audit_logs" (LIKE "audit_logs_pre157" INCLUDING DEFAULTS)
PARTITION BY RANGE ("timestamp");

ALTER TABLE "audit_logs" ADD PRIMARY KEY ("id", "timestamp");

DO $mig$
DECLARE
  v_min date;
  v_max date;
  m date;
  v_name text;
BEGIN
  SELECT date_trunc('month', min(timestamp))::date,
         date_trunc('month', max(timestamp))::date
    INTO v_min, v_max
    FROM audit_logs_pre157;
  IF v_min IS NOT NULL THEN
    m := v_min;
    WHILE m <= v_max LOOP
      v_name := 'audit_logs_y' || to_char(m, 'YYYY') || 'm' || to_char(m, 'MM');
      EXECUTE format(
        'CREATE TABLE %I PARTITION OF audit_logs FOR VALUES FROM (%L) TO (%L)',
        v_name, m, (m + interval '1 month')::date
      );
      m := (m + interval '1 month')::date;
    END LOOP;
  END IF;
END;
$mig$;

CREATE TABLE "audit_logs_default" PARTITION OF "audit_logs" DEFAULT;

INSERT INTO "audit_logs" SELECT * FROM "audit_logs_pre157";

DROP TABLE "audit_logs_pre157";

-- Los índices se crean tras dropear la tabla vieja: sus nombres de índice
-- (globales al schema) colisionarían con los de la tabla particionada.
CREATE INDEX "audit_logs_timestamp_idx" ON "audit_logs" ("timestamp");
CREATE INDEX "audit_logs_category_idx" ON "audit_logs" ("category");
CREATE INDEX "audit_logs_severity_action_idx" ON "audit_logs" ("severity", "action");
CREATE INDEX "audit_logs_actor_username_idx" ON "audit_logs" ("actor_username");
CREATE INDEX "audit_logs_action_timestamp_idx" ON "audit_logs" ("action", "timestamp" DESC);
CREATE INDEX "audit_logs_integrity_hash_idx" ON "audit_logs" ("integrity_hash", "timestamp");
CREATE INDEX "audit_logs_integrity_prev_idx" ON "audit_logs" ("integrity_prev_hash", "timestamp");

-- El trigger de cadena se recrea sobre la tabla particionada (la función
-- persiste; los datos copiados ya traen su hash y no se recalculan).
CREATE TRIGGER audit_logs_chain_before_insert
BEFORE INSERT ON audit_logs
FOR EACH ROW EXECUTE FUNCTION audit_chain_before_insert();

-- Mantenimiento de particiones: meses -1..+2 y default, idempotente.
CREATE OR REPLACE FUNCTION ensure_audit_partitions() RETURNS void AS $$
DECLARE
  m date;
  v_name text;
BEGIN
  FOR m IN
    SELECT (date_trunc('month', now()) + (i || ' months')::interval)::date
      FROM generate_series(-1, 2) AS i
  LOOP
    v_name := 'audit_logs_y' || to_char(m, 'YYYY') || 'm' || to_char(m, 'MM');
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I PARTITION OF audit_logs FOR VALUES FROM (%L) TO (%L)',
      v_name, m, (m + interval '1 month')::date
    );
  END LOOP;
  EXECUTE 'CREATE TABLE IF NOT EXISTS audit_logs_default PARTITION OF audit_logs DEFAULT';
END;
$$ LANGUAGE plpgsql;

SELECT ensure_audit_partitions();
