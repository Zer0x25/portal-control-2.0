-- Analítica de uso de permisos (spec 128, ADR-0037): tabla nueva, aditiva.
-- CreateTable
CREATE TABLE "permission_usage" (
    "id" TEXT NOT NULL,
    "permission_key" TEXT NOT NULL,
    "last_used_at" TIMESTAMP(3) NOT NULL,
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "permission_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "permission_usage_permission_key_key" ON "permission_usage"("permission_key");
