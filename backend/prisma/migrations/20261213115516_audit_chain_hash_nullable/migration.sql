-- El estampado diferido inserta la fila con hash NULL y lo completa al
-- commit (spec 157): la columna no puede ser NOT NULL en el insert.
ALTER TABLE "audit_logs" ALTER COLUMN "integrity_hash" DROP NOT NULL;
