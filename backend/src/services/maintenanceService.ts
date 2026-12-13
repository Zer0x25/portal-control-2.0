import prisma, { withDirectTransaction } from "./db";
import { subMonths } from "date-fns";
import { ALL_KNOWN_AUDIT_CATEGORIES, AUDIT_RETENTION_POLICY } from "../utils/auditCategories";
import { ulid } from "ulid";
import { AuthService } from "./AuthService";
import { ForbiddenError, ConflictError } from "../utils/AppError";
import { logger } from "../utils/logger";
import { requestContext } from "../utils/context";

/** Snapshot returned by {@link MaintenanceService.checkSystemHealth}. */
type SystemHealthSummary = {
  status: string;
  uptime: number;
  timestamp: string;
};

export class MaintenanceService {
  /**
   * Removes audit logs older than a specific amount of years.
   * @param years Number of years to keep logs for.
   */
  async rotateAuditLogs(): Promise<void> {
    // La propia limpieza no se auto-audita (spec 155): sus deleteMany no deben
    // generar filas *_DELETEMANY en audit_logs.
    return requestContext.run(
      {
        ...requestContext.getStore(),
        username: requestContext.getStore()?.username ?? "SYSTEM",
        skipTrigger: true,
      },
      () => this.rotateAuditLogsInternal(),
    );
  }

  private async rotateAuditLogsInternal(): Promise<void> {
    logger.info("Iniciando rotación de logs y datos operacionales");
    try {
      // Particiones del mes corriente y siguientes (spec 157), idempotente.
      await prisma.$executeRaw`SELECT ensure_audit_partitions()`;
      const now = new Date();
      const policy = AUDIT_RETENTION_POLICY;

      // 1. Control Horario -> piso legal (5 años)
      const p1 = prisma.auditLog.deleteMany({
        where: {
          category: { in: [...policy.legalCategories] },
          timestamp: { lt: subMonths(now, policy.legalMonths) },
        },
      });

      // 2. Administración -> 3 meses (incluye el legado SEGURIDAD)
      const p2 = prisma.auditLog.deleteMany({
        where: {
          category: { in: [...policy.adminCategories] },
          timestamp: { lt: subMonths(now, policy.adminMonths) },
        },
      });

      // 3. Infraestructura y triggers DB -> 2 meses
      const p3 = prisma.auditLog.deleteMany({
        where: {
          category: { in: [...policy.infraCategories] },
          timestamp: { lt: subMonths(now, policy.infraMonths) },
        },
      });

      // 3b. Catch-all (spec 155): categoría desconocida o nula > fallbackMonths
      // también purga, para que ninguna categoría futura quede retenida para siempre.
      const p8 = prisma.auditLog.deleteMany({
        where: {
          timestamp: { lt: subMonths(now, policy.fallbackMonths) },
          OR: [{ category: null }, { category: { notIn: [...ALL_KNOWN_AUDIT_CATEGORIES] } }],
        },
      });

      // 4. Reportes de turno cerrados (ShiftReport) -> 24 meses (Control de crecimiento)
      const dateOperational = subMonths(now, 24);
      const p4 = prisma.shiftReport.deleteMany({
        where: {
          date: { lt: dateOperational },
        },
      });

      // 5. Lecturas de medidores (MeterReading) -> 24 meses (Control de crecimiento)
      const p5 = prisma.meterReading.deleteMany({
        where: {
          timestamp: { lt: dateOperational },
        },
      });

      // 6. Sesiones expiradas (ActiveSession) y tokens consumidos expirados -> Limpieza inmediata
      const p6 = prisma.activeSession.deleteMany({
        where: {
          expiresAt: { lt: now },
        },
      });
      const p7 = prisma.verification.deleteMany({
        where: {
          expiresAt: { lt: now },
        },
      });

      // Execute all cleanup tasks in parallel
      const [r1, r2, r3, r4, r5, r6, r7, r8] = await Promise.all([p1, p2, p3, p4, p5, p6, p7, p8]);

      logger.info("Depuración de rotación de logs finalizada", {
        ctrlHours: r1.count,
        admin: r2.count,
        infra: r3.count,
        unknownCategory: r8.count,
        shiftReport: r4.count,
        meterReading: r5.count,
        expiredSessions: r6.count,
        expiredVerifications: r7.count,
      });
    } catch (error) {
      logger.error("Error en rotación de logs", error);
      throw error;
    }
  }

  /**
   * Refreshes the Materialized Views in PostgreSQL to update analytics data.
   */
  async refreshMaterializedViews(): Promise<void> {
    logger.info("Iniciando actualización de vistas materializadas");
    try {
      await prisma.$executeRaw`REFRESH MATERIALIZED VIEW CONCURRENTLY monthly_employee_kpis`;
      logger.info("Vistas materializadas actualizadas con éxito");
    } catch (error) {
      logger.error("Error al actualizar vistas materializadas", error);
    }
  }

  /**
   * General system health check logic could go here
   */
  async checkSystemHealth(): Promise<SystemHealthSummary> {
    // Placeholder for future health check metrics
    return {
      status: "healthy",
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Ensures the system has a unique database instance ID.
   */
  async ensureInstanceId(): Promise<void> {
    try {
      const existing = await prisma.systemConfig.findUnique({
        where: { key: "db_instance_id" },
      });

      if (!existing) {
        const newId = ulid();
        await prisma.systemConfig.create({
          data: {
            key: "db_instance_id",
            value: JSON.stringify(newId),
          },
        });
        logger.info("Nueva instancia de DB detectada", { instanceId: newId });
      } else {
        logger.info("Instancia de DB vinculada", { instanceId: JSON.parse(existing.value) });
      }
    } catch (error) {
      logger.error("Error al asegurar InstanceID de DB", error);
    }
  }

  /**
   * Performs a full database cleanup (truncate) and resets administrative users.
   */
  async clearDatabase(options: {
    onProgress: (message: string) => void;
    currentUser?: { id: string; username: string };
  }): Promise<{ success: boolean; preservedUser?: string; invalidatedSessions?: number }> {
    const { onProgress, currentUser } = options;
    if (!currentUser?.id) throw new ForbiddenError("Se requiere un administrador existente");
    onProgress("Iniciando reset transaccional; se conservan administradores y credenciales.");
    const result = await withDirectTransaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('statement_timeout', '110s', true)`;
        await tx.$executeRaw`SELECT set_config('lock_timeout', '10s', true)`;
        await tx.$executeRaw`SELECT set_config('audit.skip_trigger', 'true', true)`;
        const locked = await tx.$queryRaw<
          { id: string; username: string; role: string }[]
        >`SELECT id, username, role FROM users WHERE id = ${currentUser.id} FOR UPDATE`;
        const actor = locked[0];
        if (!actor || actor.role !== "Super_Administrador")
          throw new ForbiddenError("Se requiere un administrador existente");
        const running = await tx.seedingJob.count({ where: { status: "running" } });
        if (running) throw new ConflictError("Detén los jobs activos antes del reset");
        const preserved = await tx.user.findMany({
          where: { OR: [{ id: actor.id }, { username: "admin", role: "Super_Administrador" }] },
          select: { id: true },
        });
        const ids = preserved.map((user) => user.id);
        const invalidation = await tx.activeSession.deleteMany({});
        await tx.user.updateMany({ where: { id: { in: ids } }, data: { employeeId: null } });
        await tx.user.deleteMany({ where: { id: { notIn: ids } } });
        // Explicit RESTRICT fails closed if an unforeseen FK is introduced. Never CASCADE users.
        await tx.$executeRaw`TRUNCATE TABLE audit_logs, time_records, shift_reports, correction_requests, assigned_shifts, meter_readings, leave_records, monthly_employee_stats, quick_notes, shift_patterns, holidays, scheduled_reports, seeding_job_logs, seeding_jobs RESTART IDENTITY RESTRICT`;
        await tx.employee.deleteMany({});
        await tx.systemConfig.deleteMany({ where: { key: { not: "db_instance_id" } } });
        return { preservedUser: actor.username, invalidatedSessions: invalidation.count };
      },
      { timeout: 125000, maxWait: 10000 },
    );
    await AuthService.notifySessionInvalidation(
      { actorUsername: result.preservedUser, reason: "DATABASE_RESET", restartRecommended: true },
      result.invalidatedSessions,
    );
    onProgress("Reset confirmado; sesiones invalidadas. Reiniciando...");
    return { success: true, ...result };
  }
}

export const maintenanceService = new MaintenanceService();
