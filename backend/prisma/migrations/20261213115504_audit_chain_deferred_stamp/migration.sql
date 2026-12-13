-- P2 follow-up (spec 157): (1) el estampado de cadena pasa a constraint
-- trigger diferido al commit — el advisory lock deja de sostenerse durante
-- toda la transacción que inserta (seed/punch largos) y solo bloquea el
-- tail de commit, manteniendo la anticorrupción de cadena; (2) updated_at
-- queda fuera del diff del trigger de dominio (Prisma lo toca en cada
-- update y ensuciaba changedFields).

CREATE OR REPLACE FUNCTION audit_trigger_func()
RETURNS TRIGGER AS $$
DECLARE
    v_old_data JSONB;
    v_new_data JSONB;
    v_old_raw JSONB;
    v_new_raw JSONB;
    v_old_changed JSONB;
    v_new_changed JSONB;
    v_keys TEXT[];
    v_username TEXT;
    v_skip TEXT;
BEGIN
    v_skip := COALESCE(current_setting('audit.skip_trigger', true), 'false');
    IF v_skip = 'true' THEN
        IF (TG_OP = 'DELETE') THEN
            RETURN OLD;
        END IF;
        RETURN NEW;
    END IF;

    -- Evitar duplicar auditoría cuando solo se actualiza el sello criptográfico en time_records
    IF (TG_TABLE_NAME = 'time_records' AND TG_OP = 'UPDATE') THEN
        IF (to_jsonb(OLD) - 'integrity_hash' - 'integrity_prev_hash' - 'integrity_algo' - 'integrity_version' - 'updated_at') =
           (to_jsonb(NEW) - 'integrity_hash' - 'integrity_prev_hash' - 'integrity_algo' - 'integrity_version' - 'updated_at') THEN
            RETURN NEW;
        END IF;
    END IF;

    v_username := COALESCE(NULLIF(current_setting('audit.username', true), ''), 'SYSTEM_DB_TRIGGER');

    IF (TG_OP = 'UPDATE') THEN
        v_old_raw := to_jsonb(OLD);
        v_new_raw := to_jsonb(NEW);
        v_old_data := v_old_raw - 'pin' - 'password_hash';
        v_new_data := v_new_raw - 'pin' - 'password_hash';
        IF TG_TABLE_NAME = 'system_configs' AND (v_old_data->>'key' = 'SMTP_CONFIG' OR v_new_data->>'key' = 'SMTP_CONFIG') THEN
            v_old_data := jsonb_set(v_old_data, '{value}', '"[REDACTED]"'::jsonb, false);
            v_new_data := jsonb_set(v_new_data, '{value}', '"[REDACTED]"'::jsonb, false);
        END IF;

        SELECT array_agg(k) INTO v_keys
          FROM jsonb_object_keys(v_old_raw) AS k
         WHERE k <> 'updated_at' AND v_old_raw -> k IS DISTINCT FROM v_new_raw -> k;
        IF v_keys IS NULL THEN
            RETURN NEW;
        END IF;

        SELECT COALESCE(jsonb_object_agg(k, v_old_data -> k), '{}'::jsonb)
          INTO v_old_changed FROM unnest(v_keys) AS k WHERE v_old_data ? k;
        SELECT COALESCE(jsonb_object_agg(k, v_new_data -> k), '{}'::jsonb)
          INTO v_new_changed FROM unnest(v_keys) AS k WHERE v_new_data ? k;

        INSERT INTO audit_logs (id, timestamp, actor_username, action, category, severity, outcome, details)
        VALUES (
            gen_random_uuid()::text,
            NOW(),
            v_username,
            TG_TABLE_NAME || '_UPDATED_RAW',
            'CTRL_INTERNO_DB',
            'WARNING',
            'SUCCESS',
            jsonb_build_object(
              'table', TG_TABLE_NAME,
              'op', TG_OP,
              'old', v_old_changed,
              'new', v_new_changed,
              'changedFields', to_jsonb(v_keys)
            )
        );
        RETURN NEW;
    ELSIF (TG_OP = 'DELETE') THEN
        v_old_data := to_jsonb(OLD) - 'pin' - 'password_hash';
        IF TG_TABLE_NAME = 'system_configs' AND v_old_data->>'key' = 'SMTP_CONFIG' THEN
            v_old_data := jsonb_set(v_old_data, '{value}', '"[REDACTED]"'::jsonb, false);
        END IF;
        INSERT INTO audit_logs (id, timestamp, actor_username, action, category, severity, outcome, details)
        VALUES (
            gen_random_uuid()::text,
            NOW(),
            v_username,
            TG_TABLE_NAME || '_DELETED_RAW',
            'CTRL_INTERNO_DB',
            'CRITICAL',
            'SUCCESS',
            jsonb_build_object('table', TG_TABLE_NAME, 'op', TG_OP, 'old', v_old_data)
        );
        RETURN OLD;
    ELSIF (TG_OP = 'INSERT') THEN
        v_new_data := to_jsonb(NEW) - 'pin' - 'password_hash';
        IF TG_TABLE_NAME = 'system_configs' AND v_new_data->>'key' = 'SMTP_CONFIG' THEN
            v_new_data := jsonb_set(v_new_data, '{value}', '"[REDACTED]"'::jsonb, false);
        END IF;
        INSERT INTO audit_logs (id, timestamp, actor_username, action, category, severity, outcome, details)
        VALUES (
            gen_random_uuid()::text,
            NOW(),
            v_username,
            TG_TABLE_NAME || '_INSERTED_RAW',
            'CTRL_INTERNO_DB',
            'INFO',
            'SUCCESS',
            jsonb_build_object('table', TG_TABLE_NAME, 'op', TG_OP, 'new', v_new_data)
        );
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Estampado diferido de la cadena.
DROP TRIGGER IF EXISTS audit_logs_chain_before_insert ON audit_logs;
DROP FUNCTION IF EXISTS audit_chain_before_insert();

CREATE OR REPLACE FUNCTION audit_chain_deferred_stamp() RETURNS trigger AS $$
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

CREATE CONSTRAINT TRIGGER audit_logs_chain_stamp
AFTER INSERT ON audit_logs
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION audit_chain_deferred_stamp();
