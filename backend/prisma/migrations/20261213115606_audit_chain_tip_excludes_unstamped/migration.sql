-- La punta de cadena nunca es una fila aún sin estampar (hash NULL) de la
-- misma transacción: sin este filtro cada fila diferida se cree su propia
-- genesis y la cadena pierde los enlaces (spec 157, corrección del diferido).

CREATE OR REPLACE FUNCTION audit_chain_deferred_stamp() RETURNS trigger AS $$
DECLARE
  v_tip text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_logs_chain'));
  SELECT a.integrity_hash INTO v_tip
    FROM audit_logs a
   WHERE a.integrity_hash IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM audit_logs n WHERE n.integrity_prev_hash = a.integrity_hash
     )
   ORDER BY a.timestamp DESC, a.id DESC
   LIMIT 1;
  UPDATE audit_logs
     SET integrity_prev_hash = v_tip,
         integrity_algo = 'SHA256-CHAIN',
         integrity_version = 1,
         integrity_hash = audit_chain_hash(
           NEW.id, NEW.timestamp, NEW.actor_username, NEW.action, NEW.category,
           NEW.severity, NEW.outcome, NEW.ip_address, NEW.details, NEW.metadata, v_tip
         )
   WHERE id = NEW.id;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
