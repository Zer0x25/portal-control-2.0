-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "integrity_algo" TEXT NOT NULL DEFAULT 'SHA256-CHAIN',
ADD COLUMN     "integrity_hash" TEXT,
ADD COLUMN     "integrity_prev_hash" TEXT,
ADD COLUMN     "integrity_version" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE INDEX "audit_logs_integrity_hash_idx" ON "audit_logs"("integrity_hash", "timestamp");

-- CreateIndex
CREATE INDEX "audit_logs_integrity_prev_idx" ON "audit_logs"("integrity_prev_hash", "timestamp");

-- Hash-chain de auditoría (spec 157): canonicalización única en SQL.
CREATE OR REPLACE FUNCTION audit_chain_hash(
  p_id text,
  p_timestamp timestamp,
  p_actor text,
  p_action text,
  p_category text,
  p_severity text,
  p_outcome text,
  p_ip text,
  p_details jsonb,
  p_metadata jsonb,
  p_prev_hash text
) RETURNS text AS $$
BEGIN
  RETURN encode(sha256(convert_to(
    coalesce(p_id::text, '') || chr(31) ||
    coalesce(to_char(p_timestamp, 'YYYY-MM-DD"T"HH24:MI:SS.US'), '') || chr(31) ||
    coalesce(p_actor, '') || chr(31) ||
    coalesce(p_action, '') || chr(31) ||
    coalesce(p_category, '') || chr(31) ||
    coalesce(p_severity, '') || chr(31) ||
    coalesce(p_outcome, '') || chr(31) ||
    coalesce(p_ip, '') || chr(31) ||
    coalesce(p_details::text, '') || chr(31) ||
    coalesce(p_metadata::text, '') || chr(31) ||
    coalesce(p_prev_hash, '')
  , 'UTF8')), 'hex');
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Backfill histórico en orden (timestamp, id).
DO $$
DECLARE
  r record;
  v_prev text := NULL;
  v_hash text;
BEGIN
  FOR r IN SELECT * FROM audit_logs ORDER BY timestamp ASC, id ASC LOOP
    v_hash := audit_chain_hash(
      r.id, r.timestamp, r.actor_username, r.action, r.category,
      r.severity, r.outcome, r.ip_address, r.details, r.metadata, v_prev
    );
    UPDATE audit_logs
       SET integrity_hash = v_hash,
           integrity_prev_hash = v_prev,
           integrity_algo = 'SHA256-CHAIN',
           integrity_version = 1
     WHERE id = r.id;
    v_prev := v_hash;
  END LOOP;
END;
$$;

ALTER TABLE "audit_logs" ALTER COLUMN "integrity_hash" SET NOT NULL;

-- Estampa prev/hash en toda inserción, serializada por la cadena.
CREATE OR REPLACE FUNCTION audit_chain_before_insert() RETURNS trigger AS $$
DECLARE
  v_tip text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_logs_chain'));
  SELECT a.integrity_hash INTO v_tip
    FROM audit_logs a
   WHERE NOT EXISTS (
     SELECT 1 FROM audit_logs n WHERE n.integrity_prev_hash = a.integrity_hash
   )
   ORDER BY a.timestamp DESC, a.id DESC
   LIMIT 1;
  NEW.integrity_prev_hash := v_tip;
  NEW.integrity_algo := 'SHA256-CHAIN';
  NEW.integrity_version := 1;
  NEW.integrity_hash := audit_chain_hash(
    NEW.id, NEW.timestamp, NEW.actor_username, NEW.action, NEW.category,
    NEW.severity, NEW.outcome, NEW.ip_address, NEW.details, NEW.metadata, v_tip
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_chain_before_insert
BEFORE INSERT ON audit_logs
FOR EACH ROW EXECUTE FUNCTION audit_chain_before_insert();

-- Verificación por segmentos: tolera anchors dejados por la purga por
-- retención, pero detecta mismatch de contenido, forks y ciclos.
CREATE OR REPLACE FUNCTION verify_audit_chain()
RETURNS TABLE(ok boolean, checked bigint, anchors bigint, broken_at text, reason text)
AS $$
DECLARE
  v_total bigint;
  v_checked bigint := 0;
  v_anchors bigint := 0;
  start_row audit_logs%ROWTYPE;
  cur audit_logs%ROWTYPE;
  nxt audit_logs%ROWTYPE;
  v_children bigint;
  v_fork_id text;
  v_iter bigint;
BEGIN
  SELECT count(*) INTO v_total FROM audit_logs;
  IF v_total = 0 THEN
    RETURN QUERY SELECT true, 0::bigint, 0::bigint, NULL::text, 'empty'::text;
    RETURN;
  END IF;

  FOR start_row IN
    SELECT a.* FROM audit_logs a
     WHERE a.integrity_prev_hash IS NULL
        OR NOT EXISTS (SELECT 1 FROM audit_logs p WHERE p.integrity_hash = a.integrity_prev_hash)
     ORDER BY a.timestamp ASC, a.id ASC
  LOOP
    v_anchors := v_anchors + 1;
    cur := start_row;
    v_iter := 0;
    LOOP
      v_iter := v_iter + 1;
      IF v_iter > v_total + 1 THEN
        RETURN QUERY SELECT false, v_checked, v_anchors, cur.id, 'cycle'::text;
        RETURN;
      END IF;
      IF audit_chain_hash(
           cur.id, cur.timestamp, cur.actor_username, cur.action, cur.category,
           cur.severity, cur.outcome, cur.ip_address, cur.details, cur.metadata,
           cur.integrity_prev_hash
         ) <> cur.integrity_hash THEN
        RETURN QUERY SELECT false, v_checked, v_anchors, cur.id, 'hash_mismatch'::text;
        RETURN;
      END IF;
      v_checked := v_checked + 1;
      SELECT count(*) INTO v_children
        FROM audit_logs c WHERE c.integrity_prev_hash = cur.integrity_hash;
      IF v_children > 1 THEN
        SELECT c.id INTO v_fork_id
          FROM audit_logs c
         WHERE c.integrity_prev_hash = cur.integrity_hash
         ORDER BY c.timestamp ASC, c.id ASC
         OFFSET 1 LIMIT 1;
        RETURN QUERY SELECT false, v_checked, v_anchors, v_fork_id, 'fork'::text;
        RETURN;
      END IF;
      IF v_children = 0 THEN EXIT; END IF;
      SELECT * INTO nxt
        FROM audit_logs c WHERE c.integrity_prev_hash = cur.integrity_hash;
      cur := nxt;
    END LOOP;
  END LOOP;

  IF v_checked <> v_total THEN
    RETURN QUERY SELECT false, v_checked, v_anchors, NULL::text, 'gap_or_fork'::text;
    RETURN;
  END IF;
  RETURN QUERY SELECT true, v_checked, v_anchors, NULL::text, 'ok'::text;
END;
$$ LANGUAGE plpgsql;
