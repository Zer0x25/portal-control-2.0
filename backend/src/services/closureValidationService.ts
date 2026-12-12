import prisma, { withDirectTransaction } from "./db";
import { ACCOUNTING_TRANSACTION_OPTIONS } from "./accountingTransaction";
import { securityAuditService } from "./securityAuditService";
import { schedulingService } from "./schedulingService";
import { safeJsonParse } from "../utils/configUtils";
import {
  addBusinessDaysChile,
  getChileDateISO,
  getMonthEndBusinessDateChile,
  getRollingAccountingCutoffChile,
} from "../utils/timeUtils";
import { deriveLegacyStatus, hasResolutionColumns } from "../domain/dayState";
import { redactAuditFields } from "../modules/audit";
import { AuditLog, CorrectionRequest, Prisma } from "../generated/prisma/client";
import { SocketService } from "./socketService";

export interface AnomalyItem {
  id: string;
  employeeName: string;
  date: string;
  status: string;
  phase?: string | null;
  absenceKind?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: Date | string | null;
  resolution?: string | null;
  employeeId?: string;
  employeeWorkdayType?: string;
  employeeArea?: string;
  employeePosition?: string;
  reason?: string;
  justification?: string | null;
}

export interface PendingCorrectionItem {
  id: string;
  employeeId: string;
  timeRecordId: string;
  recordField: string;
  createdAt: Date;
}

export interface BlockingItems {
  anomalies: AnomalyItem[];
  pendingCorrections: PendingCorrectionItem[];
  total: number;
}

export class ClosureValidationService {
  /**
   * Expira las solicitudes de corrección `pending` dentro del período que se
   * está cerrando (spec 149). Sin esto, el cierre automático dejaba solicitudes
   * que ya no se pueden aprobar —`updateStatus` rechaza con `RECORD_LOCKED`—
   * y solo cabía rechazarlas a mano una a una. Correr dentro de la transacción
   * del cierre, bajo el advisory lock contable: nunca queda un lock confirmado
   * con pendientes dentro del período, y un supervisor resolviendo en paralelo
   * queda serializado antes/después del barrido.
   */
  private async expirePendingCorrections(
    tx: Prisma.TransactionClient,
    cutoffDate: string,
    actorUsername: string,
    now: Date,
  ) {
    const pending = await tx.correctionRequest.findMany({
      where: {
        status: "pending",
        isDeleted: false,
        timeRecord: { date: { lte: cutoffDate } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (pending.length === 0) return { expired: [], audits: [] };

    const rejectionReason = `Período cerrado contablemente hasta ${cutoffDate}; la solicitud expiró sin resolverse porque el período ya no admite cambios.`;
    await tx.correctionRequest.updateMany({
      where: {
        id: { in: pending.map((request) => request.id) },
        status: "pending",
      },
      data: {
        status: "rejected",
        resolvedBy: actorUsername,
        rejectionReason,
        resolvedAt: now,
      },
    });
    // Relectura batch: solo las filas efectivamente reclamadas por este barrido.
    const expired = await tx.correctionRequest.findMany({
      where: {
        id: { in: pending.map((request) => request.id) },
        status: "rejected",
        resolvedBy: actorUsername,
        resolvedAt: now,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (expired.length === 0) return { expired, audits: [] };

    const audits = await tx.auditLog.createManyAndReturn({
      data: expired.map((request) => {
        const safe = redactAuditFields(
          "CORRECTION_REQUEST_STATUS_UPDATED",
          {
            requestId: request.id,
            employeeId: request.employeeId,
            timeRecordId: request.timeRecordId,
            recordField: request.recordField,
            requestedValue: request.requestedValue,
            previousStatus: "pending",
            newStatus: "rejected",
            rejectionReason,
            source: "ACCOUNTING_AUTO_CLOSE",
            closureCutoff: cutoffDate,
          },
          { source: "ACCOUNTING_AUTO_CLOSE" },
        );
        return {
          actorUsername,
          action: "CORRECTION_REQUEST_STATUS_UPDATED",
          category: "CTRL_HOURS",
          severity: "WARNING",
          outcome: "SUCCESS",
          details: safe.details as Prisma.InputJsonValue,
          metadata: safe.metadata as Prisma.InputJsonValue,
        };
      }),
    });
    return { expired, audits };
  }

  private emitExpiredCorrections(expired: CorrectionRequest[], audits: AuditLog[]) {
    // Eventos solo tras el commit (mismo criterio que CorrectionService).
    for (const request of expired) {
      SocketService.emit("correctionRequest:updated", {
        ...request,
        lastModified: request.updatedAt.getTime(),
        syncStatus: "synced",
        isDeleted: request.isDeleted || false,
      });
    }
    for (const audit of audits) {
      SocketService.emitToAll("auditLog:created", audit);
    }
  }

  /**
   * Barrido independiente del cierre automático (spec 149): expira las
   * pendientes bajo el corte efectivo vigente —máximo entre el lock de
   * configuración y el último día del lock rolling—. Lo usan el fin de la
   * siembra (para que un seeder recargado no deje zombies) y la auditoría
   * diaria de cierre (el lock rolling avanza cada mes aunque nadie dispare
   * el cierre). No avanza `accounting_lock_date`.
   */
  async expireLockedPendingCorrections(actorUsername: string): Promise<{
    expiredPendingCorrections: number;
    cutoffDate: string;
  }> {
    const now = new Date();
    const result = await withDirectTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(17018, hashtext(${"accounting_lock_date"}))`;
      const lockConfig = await tx.systemConfig.findUnique({
        where: { key: "accounting_lock_date" },
        select: { value: true },
      });
      const currentLockDate = safeJsonParse<string>(lockConfig?.value) ?? "";
      const rollingCutoff = getRollingAccountingCutoffChile(now);
      const cutoffDate = currentLockDate > rollingCutoff ? currentLockDate : rollingCutoff;
      const { expired, audits } = await this.expirePendingCorrections(
        tx,
        cutoffDate,
        actorUsername,
        now,
      );
      return { cutoffDate, expired, audits };
    }, ACCOUNTING_TRANSACTION_OPTIONS);

    this.emitExpiredCorrections(result.expired, result.audits);
    return {
      expiredPendingCorrections: result.expired.length,
      cutoffDate: result.cutoffDate,
    };
  }

  private async applyAccountingAutoClosure(actorUsername: string): Promise<{
    applied: boolean;
    closureCandidate: string;
    currentLockDate: string | null;
    expiredPendingCorrections: number;
  }> {
    const now = new Date();
    // Spec 150: el candidato se calcula con fecha de Chile, igual que el rolling,
    // para no correr un día/mes por diferencia de TZ del servidor.
    const [year, month] = getChileDateISO(now).split("-").map(Number);

    let targetMonth = month - 2;
    let targetYear = year;
    if (targetMonth <= 0) {
      targetMonth += 12;
      targetYear -= 1;
    }

    const monthEnd = getMonthEndBusinessDateChile(targetYear, targetMonth);
    // La validación solo alimenta la etiqueta de auditoría (el cierre es
    // incondicional y el barrido se re-deriva adentro de la tx): corre fuera del
    // advisory lock para no bloquear escritores durante el escaneo (spec 150).
    const preLockConfig = await prisma.systemConfig.findUnique({
      where: { key: "accounting_lock_date" },
      select: { value: true },
    });
    const preLockDate = safeJsonParse<string>(preLockConfig?.value);
    const manualValidation =
      preLockDate && monthEnd <= preLockDate ? null : await this.validateManualClosure(monthEnd);
    const result = await withDirectTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(17018, hashtext(${"accounting_lock_date"}))`;
      const lockConfig = await tx.systemConfig.findUnique({
        where: { key: "accounting_lock_date" },
      });

      const currentLockDate = safeJsonParse<string>(lockConfig?.value);
      const closureCandidate = monthEnd;
      // Corte efectivo: nunca menor que el lock vigente, para sanar también las
      // pendientes zombies de un cierre anterior que ya había avanzado el lock.
      const cutoffDate =
        currentLockDate && currentLockDate > closureCandidate ? currentLockDate : closureCandidate;
      const { expired, audits } = await this.expirePendingCorrections(
        tx,
        cutoffDate,
        actorUsername,
        now,
      );

      if (currentLockDate && closureCandidate <= currentLockDate) {
        return {
          applied: false,
          closureCandidate,
          currentLockDate,
          expiredPendingCorrections: expired.length,
          expired,
          audits,
        };
      }

      // Las pendientes del período se acaban de expirar en esta transacción; solo
      // las anomalías (que se congelan con el cierre) pueden seguir bloqueando
      // el resumen. La validación pre-tx aún ve las pendientes pre-barrido.
      const hasAnomalies = (manualValidation?.details?.anomalies.length ?? 0) > 0;

      await tx.systemConfig.upsert({
        where: { key: "accounting_lock_date" },
        update: { value: JSON.stringify(closureCandidate) },
        create: { key: "accounting_lock_date", value: JSON.stringify(closureCandidate) },
      });

      const expiredNote =
        expired.length > 0
          ? ` Se expiraron ${expired.length} solicitud(es) de corrección pendientes del período cerrado.`
          : "";
      await tx.auditLog.create({
        data: {
          actorUsername,
          category: "CTRL_HOURS",
          action: hasAnomalies
            ? "CIERRE_CONTABLE_AUTOMATICO_CON_ANOMALIAS"
            : "CIERRE_CONTABLE_AUTOMATICO_APLICADO",
          details: hasAnomalies
            ? `Cierre contable automático aplicado hasta ${closureCandidate} con anomalías pendientes.${expiredNote}`
            : `Cierre contable automático aplicado hasta ${closureCandidate}.${expiredNote}`,
          severity: hasAnomalies ? "WARNING" : "INFO",
          metadata: JSON.stringify({
            ...(manualValidation?.details || { lockDate: closureCandidate }),
            expiredPendingCorrections: expired.length,
            expiredCorrectionIds: expired.map((request) => request.id),
          }),
        },
      });

      return {
        applied: true,
        closureCandidate,
        currentLockDate: currentLockDate || null,
        expiredPendingCorrections: expired.length,
        expired,
        audits,
      };
    }, ACCOUNTING_TRANSACTION_OPTIONS);

    this.emitExpiredCorrections(result.expired, result.audits);

    return {
      applied: result.applied,
      closureCandidate: result.closureCandidate,
      currentLockDate: result.currentLockDate,
      expiredPendingCorrections: result.expiredPendingCorrections,
    };
  }

  /**
   * Audits a date range for items that block an accounting closure.
   * @param startDate YYYY-MM-DD
   * @param endDate YYYY-MM-DD
   */
  async getBlockingItems(startDate: string, endDate: string): Promise<BlockingItems> {
    // 1. Find explicit anomalies in the range
    // Note: manual anomalies are blocking items
    const persistedRows = await prisma.timeRecord.findMany({
      where: {
        date: {
          gte: startDate,
          lte: endDate,
        },
        // Spec 132: anomalía persistida = fase anómala (sin columna status).
        phase: "AnomaliaManual",
        isDeleted: false,
      },
      select: {
        id: true,
        employeeId: true,
        employeeName: true,
        employeeArea: true,
        employeePosition: true,
        employeeWorkdayType: true,
        date: true,
        phase: true,
        absenceKind: true,
        resolvedBy: true,
        resolvedAt: true,
        resolution: true,
        justification: true,
      },
    });
    const persistedAnomalies: AnomalyItem[] = persistedRows.map((row) => ({
      ...row,
      status: deriveLegacyStatus(row),
    }));

    const filteredAnomalies = persistedAnomalies.filter((anomaly) => {
      // Spec 130: resolución persistida en columnas no bloquea el cierre.
      if (hasResolutionColumns(anomaly)) return false;
      // Legacy: filas previas a las columnas se reconocen vía justification.
      if (anomaly.justification) {
        try {
          const just = JSON.parse(anomaly.justification);
          if (
            just.type === "ADM_ACK" ||
            just.type === "Reconocida" ||
            just.resolution === "SHIFT_HOURS_ACK" ||
            just.resolution === "ABSENCE_MARK" ||
            just.resolution === "PERMIT_MARK" ||
            just.resolution === "DAY_OFF_MARK" ||
            just.resolution === "VACATION_MARK" ||
            anomaly.justification.includes("Reconocida")
          ) {
            return false; // Valid/Acknowledged anomaly -> Not blocking
          }
        } catch {
          // If parsing fails, treat as blocking unless string contains 'Reconocida'
          if (anomaly.justification.includes("Reconocida")) return false;
        }
      }
      return true;
    });

    // 1.b Missing mark anomalies: assigned workday with no TimeRecord
    const activeEmployees = await prisma.employee.findMany({
      where: { status: "Activo" },
      select: {
        id: true,
        name: true,
        area: true,
        position: true,
        workdayType: true,
      },
    });
    const employeeIds = activeEmployees.map((e) => e.id);

    const todayChile = getChileDateISO();
    const missingMarksEndDate =
      endDate < todayChile ? endDate : addBusinessDaysChile(todayChile, -1);
    const canEvaluateMissingMarks = startDate <= missingMarksEndDate;

    const recordsInRangeForAbsenceCheck =
      employeeIds.length === 0 || !canEvaluateMissingMarks
        ? []
        : await prisma.timeRecord.findMany({
            where: {
              date: { gte: startDate, lte: missingMarksEndDate },
              employeeId: { in: employeeIds },
              isDeleted: false,
            },
            select: { employeeId: true, date: true },
          });

    const existingRecordKeys = new Set(
      recordsInRangeForAbsenceCheck.map((r) => `${r.employeeId}|${r.date}`),
    );

    const scheduleMatrix =
      employeeIds.length === 0 || !canEvaluateMissingMarks
        ? {}
        : await schedulingService.getCalendarMatrix(startDate, missingMarksEndDate, employeeIds);

    const missingMarkAnomalies: AnomalyItem[] = [];
    for (const employee of activeEmployees) {
      const employeeSchedule = scheduleMatrix[employee.id] || {};
      for (const [date, scheduleInfo] of Object.entries(employeeSchedule)) {
        const hasRecord = existingRecordKeys.has(`${employee.id}|${date}`);
        const isBlockingMissingRecord =
          !hasRecord &&
          !!scheduleInfo?.isWorkDay &&
          !scheduleInfo?.isHoliday &&
          !scheduleInfo?.justificationType;

        if (isBlockingMissingRecord) {
          missingMarkAnomalies.push({
            id: `MISSING-${employee.id}-${date}`,
            employeeId: employee.id,
            employeeName: employee.name,
            employeeArea: employee.area,
            employeePosition: employee.position,
            employeeWorkdayType: employee.workdayType,
            date,
            status: "SinMarcajeTurnoAsignado",
            reason: "NO_TIME_RECORD_WITH_ASSIGNED_SHIFT",
          });
        }
      }
    }

    const anomalies = [...filteredAnomalies, ...missingMarkAnomalies];

    // 2. Find pending correction requests for records in the range
    // We find records in the range first, then look for pending corrections for those IDs
    const recordsInRange = await prisma.timeRecord.findMany({
      where: {
        date: { gte: startDate, lte: endDate },
        isDeleted: false,
      },
      select: { id: true },
    });
    const recordIds = recordsInRange.map((r) => r.id);

    const pendingCorrections: PendingCorrectionItem[] = await prisma.correctionRequest.findMany({
      where: {
        status: "pending",
        timeRecordId: { in: recordIds },
        isDeleted: false,
      },
      select: {
        id: true,
        employeeId: true,
        timeRecordId: true,
        recordField: true,
        createdAt: true,
      },
    });

    return {
      anomalies,
      pendingCorrections,
      total: anomalies.length + pendingCorrections.length,
    };
  }

  /**
   * Helper to validate if a specific lock date can be applied
   * @param newLockDate YYYY-MM-DD
   */
  async validateManualClosure(
    newLockDate: string,
  ): Promise<{ allowed: boolean; details?: BlockingItems }> {
    // Validate only the pending incremental window since last accounting lock.
    // Previous locked periods are already sealed/reviewed and should not block again.
    const lockConfig = await prisma.systemConfig.findUnique({
      where: { key: "accounting_lock_date" },
      select: { value: true },
    });
    const currentLockDate = safeJsonParse<string>(lockConfig?.value);
    const startDate =
      currentLockDate && currentLockDate < newLockDate
        ? addBusinessDaysChile(currentLockDate, 1)
        : "2000-01-01";

    const blocks = await this.getBlockingItems(startDate, newLockDate);

    return {
      allowed: blocks.total === 0,
      details: blocks,
    };
  }

  /**
   * Proactively audits periods that should be locked soon.
   * Generates critical audit logs if blockers are found.
   */
  async auditClosureHealth(): Promise<void> {
    console.warn("--- Iniciando Auditoría Proactiva de Salud de Cierre (Digital Seal) ---");

    // 1. Verify integrity of existing seals (Digital Seal Check)
    await securityAuditService.verifyDigitalSealIntegrity();
    await securityAuditService.verifyFullChainIntegrity();

    const now = new Date();
    // Spec 150: fecha de Chile, igual que el candidato y el rolling.
    const [year, month] = getChileDateISO(now).split("-").map(Number);

    // Rule: we auto-close everything older than the previous month.
    // Example: On March 1st, January (month - 2) is closed.
    let targetMonth = month - 2;
    let targetYear = year;
    if (targetMonth <= 0) {
      targetMonth += 12;
      targetYear -= 1;
    }

    const monthStart = `${targetYear}-${String(targetMonth).padStart(2, "0")}-01`;
    const monthEnd = getMonthEndBusinessDateChile(targetYear, targetMonth);

    const blocks = await this.getBlockingItems(monthStart, monthEnd);

    if (blocks.total > 0) {
      console.warn(
        `[!] Audit detectó ${blocks.total} bloqueadores para el periodo ${targetYear}-${targetMonth}`,
      );

      await prisma.auditLog.create({
        data: {
          category: "SEGURIDAD",
          action: "DETECCION_BLOQUEO_PROACTIVA",
          details: `ATENCIÓN: El periodo ${targetYear}-${targetMonth} contiene ${blocks.total} ítems pendientes. El cierre incondicional se aplicará en el primer día del mes.`,
          severity: "WARNING",
          metadata: JSON.stringify(blocks),
        },
      });
    }

    // Barrido diario (spec 149): el lock rolling avanza con el mes aunque
    // nadie dispare el cierre; las pendientes bajo el corte efectivo expiran
    // solas en vez de quedar atrapadas hasta el próximo cierre automático.
    await this.expireLockedPendingCorrections("SYSTEM");

    // 2. Automatic closure, attempted daily (spec 150): idempotente — solo
    // avanza cuando el candidato supera el lock vigente, así un servidor caído
    // el día 1 se pone al día en el próximo arranque/medianoche.
    await this.applyAccountingAutoClosure("SYSTEM");
  }

  async triggerAccountingAutoClosureNow(actorUsername: string): Promise<{
    applied: boolean;
    closureCandidate: string;
    currentLockDate: string | null;
    expiredPendingCorrections: number;
  }> {
    return this.applyAccountingAutoClosure(actorUsername);
  }
}

export const closureValidationService = new ClosureValidationService();
