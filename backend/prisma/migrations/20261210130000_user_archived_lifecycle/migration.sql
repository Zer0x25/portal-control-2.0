-- Spec 131: el archivado es ciclo de vida de la cuenta, no un rol.
-- Columnas nuevas nullables/no disruptivas primero.
ALTER TABLE "users" ADD COLUMN     "is_archived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "archived_at" TIMESTAMP(3);

-- Backfill: quien tenía role='Archivado' queda archivado. Su rol real se
-- sobrescribió históricamente con 'Archivado', así que la conversión usa
-- 'Usuario' (mínimo privilegio); desarchivar ya no restaura un rol perdido.
UPDATE "users"
SET "is_archived" = true,
    "archived_at" = COALESCE("updated_at", "created_at", now())
WHERE "role"::text = 'Archivado';

-- Recrear el enum UserRole sin el valor 'Archivado' (PostgreSQL no permite
-- remover valores de un enum existente).
CREATE TYPE "UserRole_new" AS ENUM ('Super_Administrador', 'Administrador', 'Supervisor', 'Reloj_Control', 'Fiscalizador', 'Usuario');

ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;

ALTER TABLE "users" ALTER COLUMN "role" TYPE "UserRole_new"
USING (CASE WHEN "role"::text = 'Archivado' THEN 'Usuario' ELSE "role"::text END)::"UserRole_new";

DROP TYPE "UserRole";
ALTER TYPE "UserRole_new" RENAME TO "UserRole";

ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'Usuario';
