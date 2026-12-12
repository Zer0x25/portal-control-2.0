import prisma, { withDirectTransaction } from "./db";
import {
  getChileDateISO,
  getMinutesFromMidnightChile,
  parseBusinessDateChile,
  parseTimeToMinutes,
} from "../utils/timeUtils";
import { normalizeString } from "../utils/stringUtils";
import { safeJsonParse } from "../utils/configUtils";
import { Prisma } from "../generated/prisma/client";
import { auditService } from "./auditService";
import { SocketService } from "./socketService";
import { timeRecordIntegrityService } from "./timeRecordIntegrityService";
import { ulid } from "ulid";
import { OvertimeValidationService } from "./OvertimeValidationService";
import { schedulingService } from "./schedulingService";
import { KpiEngine } from "./kpi/KpiEngine";
import { KpiFormattingService } from "./kpi/KpiFormattingService";
import { AppError, ForbiddenError, ValidationError } from "../utils/AppError";
import { ACCOUNTING_TRANSACTION_OPTIONS } from "./accountingTransaction";
import { MAX_BULK_TIME_RECORDS } from "../modules/records";
import { logger } from "../utils/logger";
import type { TimeRecord } from "../generated/prisma/client";
import type { SchedulingContext } from "./schedulingService";
import type { VerifyFilters } from "./timeRecordIntegrityService";
import {
  ABSENCE_KIND_TO_DB,
  dayFieldsForStatus,
  deriveAbsenceKind,
  deriveAttendanceStatus as deriveDayAttendanceStatus,
  deriveLegacyStatus,
  type AbsenceKindDbValue,
  type DayPhase,
  type ReviewReason,
  isAbsentLikeRecord,
  isAnomalyStatus,
  normalizeTimeRecordStatus,
} from "../domain/dayState";
import type { ExportFilters as ViewExportFilters } from "../modules/records";

/**
 * Shape accepted by the record writers. Mirrors the persisted `TimeRecord` columns
 * but keeps everything the client may legitimately omit or send as a raw value,
 * so callers can pass an unvalidated `req.body` without pre-minting a full row.
 */
type TimeRecordInput = {
  id?: string;
  employeeId: string;
  employeeName: string;
  employeePosition?: string | null;
  employeeArea?: string | null;
  employeeWorkdayType?: string | null;
  date: string;
  entrada?: string | null;
  inicioColacion?: string | null;
  finColacion?: string | null;
  salida?: string | null;
  status?: string | null;
  source?: string | null;
  /** Accepted as an already-serialized string or as a raw object to be stringified. */
  justification?: unknown;
};

type TimeRecordQuery = {
  page?: string | number;
  pageSize?: string | number;
  desde?: string;
  hasta?: string;
  name?: string;
  area?: string;
  workdayType?: string;
  status?: string;
  phase?: string;
  absenceKind?: string;
  reviewReason?: string;
  since?: string | number;
  employeeId?: string;
  showAnomalies?: string | boolean;
};

type ExportFilters = {
  startDate: string;
  endDate: string;
  employeeId?: string;
  area?: string;
  cargo?: string;
  status?: string;
  phase?: string;
  absenceKind?: string;
  reviewReason?: string;
};

type RecordAuthUser = {
  role?: string;
  employeeId?: string | null;
};

/**
 * The identity/status subset of a time record that anomaly resolution reads.
 * Real rows come from Prisma (a superset); virtual rows are synthesized from the
 * employee alone, so only these columns are guaranteed to be present. Everything
 * outside the employee-identity block is optional because virtual rows omit it —
 * resolution supplies its own axes and the `salida` fallback tolerates absence.
 */
type AnomalyRecord = Pick<
  TimeRecord,
  | "employeeId"
  | "date"
  | "employeeName"
  | "employeePosition"
  | "employeeArea"
  | "employeeWorkdayType"
> &
  Partial<Pick<TimeRecord, "salida" | "scheduledEndTime">>;

/** Traduce el filtro API `?status=` (vocabulario histórico) a predicados por ejes (spec 132). */
function whereForLegacyStatus(status: string): Prisma.TimeRecordWhereInput {
  const kind = deriveAbsenceKind(status);
  if (kind) return { absenceKind: ABSENCE_KIND_TO_DB[kind] };
  switch (normalizeTimeRecordStatus(status)) {
    case "Laborando":
      return { phase: "Laborando", NOT: { inicioColacion: { not: null }, finColacion: null } };
    case "Colacion":
      return { phase: "Laborando", inicioColacion: { not: null }, finColacion: null };
    case "Completado":
      return { phase: "Completado" };
    case "AnomaliaManual":
      return { phase: "AnomaliaManual" };
    default:
      // Ausente/SinMarcajeTurnoAsignado fusionados: sin fase ni motivo (spec 130).
      return { phase: null, absenceKind: null };
  }
}

const INTEGRITY_FIELDS = [
  "integrityHash",
  "integrityPrevHash",
  "integrityAlgo",
  "integrityVersion",
  "integrityCheckedAt",
] as const;

/**
 * Copia sin los campos internos de la cadena de integridad (spec 139):
 * las respuestas de registros no los exponen; la verificación vive en su
 * endpoint dedicado. Patrón `delete` por el ratchet no-unused-vars.
 */
function stripIntegrityFields<T extends object>(row: T): T {
  const copy = { ...(row as Record<string, unknown>) };
  for (const field of INTEGRITY_FIELDS) delete copy[field];
  return copy as T;
}

export class TimeRecordService {
  private static readonly kpiFormattingService = new KpiFormattingService();

  private static deriveLateInfo(
    rec: TimeRecord,
    schedule: Awaited<ReturnType<typeof schedulingService.getEmployeeDailyScheduleInfo>>,
  ): { isLate: boolean; lateMinutes?: number } {
    if (!rec.entrada || !schedule?.isWorkDay || !schedule.startTime) {
      return { isLate: false };
    }

    const enteredMinutes = getMinutesFromMidnightChile(rec.entrada);
    const scheduledMinutes = parseTimeToMinutes(schedule.startTime);
    const lateMinutes = enteredMinutes - scheduledMinutes;

    if (lateMinutes > 15) {
      return { isLate: true, lateMinutes };
    }

    return { isLate: false };
  }

  static async enrichRecord(rec: TimeRecord, context?: SchedulingContext) {
    let parsedJustification: unknown = rec.justification;
    if (rec.justification && typeof rec.justification === "string") {
      try {
        parsedJustification = JSON.parse(rec.justification);
      } catch (error) {
        logger.error(`[TimeRecordService.enrichRecord] Invalid justification JSON for ${rec.id}`, {
          error,
        });
        parsedJustification = rec.justification;
      }
    }

    // 1. Basic Enrichement (Legacy/Persistence Sync)
    const enriched = {
      ...stripIntegrityFields(rec),
      // Spec 132: status computado desde los ejes (columna eliminada).
      status: deriveLegacyStatus(rec),
      entradaTimestamp: rec.entrada ? new Date(rec.entrada).getTime() : null,
      inicioColacionTimestamp: rec.inicioColacion ? new Date(rec.inicioColacion).getTime() : null,
      finColacionTimestamp: rec.finColacion ? new Date(rec.finColacion).getTime() : null,
      salidaTimestamp: rec.salida ? new Date(rec.salida).getTime() : null,
      justification: parsedJustification,
      syncStatus: "synced",
      lastModified: rec.updatedAt?.getTime() || Date.now(),
      isDeleted: rec.isDeleted || false,
    };

    // 2. Real-time KPI Calculation (Backend-First Truth)
    // Only if mandatory fields for calculation are present
    if (rec.employeeId && rec.date) {
      try {
        const schedule = await schedulingService.getEmployeeDailyScheduleInfo(
          rec.employeeId,
          new Date(rec.date + "T12:00:00Z"),
          context,
        );

        const metrics = KpiEngine.calculateDailyMetrics(
          rec,
          schedule,
          rec.employeeWorkdayType || "Ordinaria",
        );
        const { isLate, lateMinutes } = TimeRecordService.deriveLateInfo(rec, schedule);
        const attendanceStatus = deriveDayAttendanceStatus(rec, schedule, isLate);

        return {
          ...enriched,
          workedHours: metrics.workedHours,
          overtimeHours: metrics.overtimeHours,
          scheduledHours: metrics.scheduledHours,
          isDayOffWorked: metrics.isDayOffWorked || false,
          clockingStatus: TimeRecordService.kpiFormattingService.getEmployeeClockingStatus(rec),
          attendanceStatus,
          isLate,
          lateMinutes,
        };
      } catch (error) {
        logger.error(`[TimeRecordService.enrichRecord] Failed to enrich KPI for ${rec.id}`, {
          error,
        });
      }
    }

    return enriched;
  }

  static async isRecordLocked(
    recordDate: string,
    client?: Prisma.TransactionClient,
  ): Promise<boolean> {
    try {
      const now = new Date();
      const chileDate = getChileDateISO(now);
      const [currYear, currMonth] = chileDate.split("-").map(Number);

      // 1. Manual Accounting Lock
      const lockConfig = client
        ? await client.systemConfig.findUnique({ where: { key: "accounting_lock_date" } })
        : await prisma.systemConfig.findUnique({ where: { key: "accounting_lock_date" } });
      if (lockConfig && lockConfig.value) {
        const manualLockDate = safeJsonParse<string>(lockConfig.value);
        if (manualLockDate && typeof manualLockDate === "string") {
          if (recordDate <= manualLockDate) return true;
        }
      }

      // 2. Automatic Rolling Lock
      let cutoffYear = currYear;
      let cutoffMonth = currMonth - 1;
      if (cutoffMonth <= 0) {
        cutoffMonth += 12;
        cutoffYear -= 1;
      }

      const autoLockDate = `${cutoffYear}-${String(cutoffMonth).padStart(2, "0")}-01`;
      if (recordDate < autoLockDate) return true;

      return false;
    } catch (error) {
      logger.error("Error checking lock status:", { error });
      return true;
    }
  }

  /**
   * Advisory lock contable (spec 150): serializa escritores de jornadas con el
   * avance de `accounting_lock_date`. Orden uniforme: contable → empleado → fila.
   */
  static async lockAccountingPeriod(tx: Prisma.TransactionClient) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(17018, hashtext(${"accounting_lock_date"}))`;
  }

  static async findLastPunch(employeeId: string) {
    return await prisma.timeRecord.findFirst({
      where: { employeeId, isDeleted: false },
      orderBy: { updatedAt: "desc" },
    });
  }

  private static parseEditableTimestamp(value: unknown, field: string): Date | null {
    if (value == null || value === "" || value === "SIN REGISTRO") {
      return null;
    }

    const parsed = new Date(String(value));
    if (isNaN(parsed.getTime())) {
      throw new AppError(`Timestamp inválido para ${field}.`, 400, "INVALID_TIME_RECORD_TIMESTAMP");
    }

    return parsed;
  }

  static async validateEditableRecord(recordData: {
    employeeId: string;
    employeeWorkdayType?: string | null;
    date: string;
    entrada?: string | null;
    inicioColacion?: string | null;
    finColacion?: string | null;
    salida?: string | null;
  }) {
    const timestamps = {
      entrada: this.parseEditableTimestamp(recordData.entrada, "entrada"),
      inicioColacion: this.parseEditableTimestamp(recordData.inicioColacion, "inicioColacion"),
      finColacion: this.parseEditableTimestamp(recordData.finColacion, "finColacion"),
      salida: this.parseEditableTimestamp(recordData.salida, "salida"),
    };

    if (timestamps.inicioColacion && !timestamps.entrada) {
      throw new AppError(
        "No se puede registrar inicio de colación sin entrada.",
        400,
        "INVALID_TIME_RECORD_SEQUENCE",
      );
    }

    if (timestamps.finColacion && !timestamps.inicioColacion) {
      throw new AppError(
        "No se puede registrar fin de colación sin inicio de colación.",
        400,
        "INVALID_TIME_RECORD_SEQUENCE",
      );
    }

    if (timestamps.salida && !timestamps.entrada) {
      throw new AppError(
        "No se puede registrar salida sin entrada.",
        400,
        "INVALID_TIME_RECORD_SEQUENCE",
      );
    }

    const orderedPairs: Array<[Date | null, Date | null, string]> = [
      [
        timestamps.entrada,
        timestamps.inicioColacion,
        "El inicio de colación debe ser posterior a la entrada.",
      ],
      [
        timestamps.inicioColacion,
        timestamps.finColacion,
        "El fin de colación debe ser posterior al inicio de colación.",
      ],
      [
        timestamps.finColacion,
        timestamps.salida,
        "La salida debe ser posterior al fin de colación.",
      ],
      [timestamps.entrada, timestamps.salida, "La salida debe ser posterior a la entrada."],
    ];

    for (const [previous, next, message] of orderedPairs) {
      if (previous && next && next <= previous) {
        throw new AppError(message, 400, "INVALID_TIME_RECORD_SEQUENCE");
      }
    }

    if (recordData.entrada && recordData.salida) {
      const entryDate = timestamps.entrada;
      const exitDate = timestamps.salida;
      if (entryDate && exitDate) {
        const shiftHours = (exitDate.getTime() - entryDate.getTime()) / (1000 * 60 * 60);
        const breakHours =
          timestamps.inicioColacion && timestamps.finColacion
            ? Math.max(
                0,
                (timestamps.finColacion.getTime() - timestamps.inicioColacion.getTime()) /
                  (1000 * 60 * 60),
              )
            : shiftHours > 6
              ? 1
              : 0;
        const netShiftHours = Math.max(0, shiftHours - breakHours);
        if (shiftHours > 13.25 || netShiftHours > 12.25) {
          throw new AppError(
            "La salida no puede superar 12 horas de jornada efectiva desde la entrada.",
            400,
            "SHIFT_LENGTH_LIMIT_EXCEEDED",
          );
        }
      }

      const schedule = await schedulingService.getEmployeeDailyScheduleInfo(
        recordData.employeeId,
        parseBusinessDateChile(recordData.date),
      );
      const isArticle22 = recordData.employeeWorkdayType === "Artículo 22";
      const scheduledHours = schedule?.hours || 0;

      const validation = OvertimeValidationService.validate(
        scheduledHours,
        recordData.entrada,
        recordData.salida,
        isArticle22,
      );
      if (!validation.valid) {
        throw new AppError(
          validation.message ?? "Error de validación de horas extra.",
          400,
          "OVERTIME_VALIDATION_ERROR",
        );
      }
    }
  }

  /**
   * Crea o actualiza un registro de tiempo con validación de horas extras e integridad.
   */
  static async saveRecord(recordData: TimeRecordInput, actorUsername: string) {
    // Spec 132: el status del payload API se traduce a ejes; no se persiste.
    let effectiveStatus =
      normalizeTimeRecordStatus(recordData.status) ?? recordData.status ?? "Laborando";
    const data: Prisma.TimeRecordUncheckedCreateInput = {
      employeeId: recordData.employeeId,
      employeeName: recordData.employeeName,
      employeePosition: recordData.employeePosition,
      employeeArea: recordData.employeeArea,
      employeeWorkdayType: recordData.employeeWorkdayType,
      date: recordData.date,
      entrada: recordData.entrada,
      inicioColacion: recordData.inicioColacion,
      finColacion: recordData.finColacion,
      salida: recordData.salida,
      source: recordData.source || "SELF_SERVICE",
      justification: recordData.justification
        ? typeof recordData.justification === "string"
          ? recordData.justification
          : JSON.stringify(recordData.justification)
        : null,
    };

    await this.validateEditableRecord({
      employeeId: data.employeeId,
      employeeWorkdayType: data.employeeWorkdayType,
      date: data.date,
      entrada: data.entrada,
      inicioColacion: data.inicioColacion,
      finColacion: data.finColacion,
      salida: data.salida,
    });

    return await withDirectTransaction(async (tx) => {
      // Re-chequeo bajo lock contable (spec 150): el pre-chequeo de la capa HTTP
      // no basta, el cierre puede avanzar entre ambos.
      await this.lockAccountingPeriod(tx);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"punch:" + data.employeeId}))`;
      if (await this.isRecordLocked(data.date, tx)) {
        throw new AppError("El período está cerrado.", 403, "RECORD_LOCKED");
      }
      if (!recordData.id && recordData.employeeId && recordData.date) {
        const existing = await tx.timeRecord.findFirst({
          where: {
            employeeId: recordData.employeeId,
            date: recordData.date,
            isDeleted: false,
          },
          orderBy: { updatedAt: "desc" },
        });
        if (existing) {
          recordData.id = existing.id;
        }
      }
      recordData.id ??= ulid();

      const oldValue = await tx.timeRecord.findUnique({ where: { id: recordData.id } });

      // Automatic state cleaning: if anomaly state is now complete (entrada + salida), set to Completado
      if (
        isAnomalyStatus(effectiveStatus) &&
        data.entrada &&
        data.salida &&
        data.entrada !== "SIN REGISTRO" &&
        data.salida !== "SIN REGISTRO"
      ) {
        effectiveStatus = "Completado";
      }

      // Spec 130/132: derivar ejes separados tras la limpieza, justo antes de persistir.
      Object.assign(
        data,
        dayFieldsForStatus(
          effectiveStatus,
          typeof data.justification === "string" ? data.justification : null,
        ),
      );

      const saved = await tx.timeRecord.upsert({
        where: { id: recordData.id },
        update: data,
        create: { id: recordData.id, ...data },
      });
      await timeRecordIntegrityService.sealAfterMutation(
        tx as Prisma.TransactionClient,
        saved.employeeId,
        saved.id,
      );

      await auditService.log({
        actorUsername,
        action: oldValue ? "TIME_RECORD_EDITED" : "TIME_RECORD_CREATED",
        category: "CTRL_HOURS",
        severity: oldValue ? "WARNING" : "INFO",
        details: {
          recordId: saved.id,
          employeeName: saved.employeeName,
          oldValue: oldValue ? await this.enrichRecord(oldValue) : null,
          newValue: await this.enrichRecord(saved),
        },
      });

      return stripIntegrityFields(saved);
    });
  }

  /**
   * Resolves an anomaly using predefined flows (Absence, Shift Hours Acknowledged).
   */
  static async resolveAnomaly(
    id: string,
    resolution:
      "ABSENCE_MARK" | "SHIFT_HOURS_ACK" | "PERMIT_MARK" | "DAY_OFF_MARK" | "VACATION_MARK",
    actorUsername: string,
  ) {
    const isVirtual = id.startsWith("MISSING-");
    let record: AnomalyRecord;

    if (!isVirtual) {
      record = await prisma.timeRecord.findUnique({ where: { id } });
      if (!record) throw new Error("RECORD_NOT_FOUND");
    } else {
      // Parse virtual ID: MISSING-employeeId-date
      const parts = id.split("-");
      // parts[0] = MISSING
      // parts[parts.length-3..parts.length-1] = YYYY, MM, DD
      const date = parts.slice(-3).join("-");
      const employeeId = parts.slice(1, -3).join("-");

      // Las anomalías virtuales futuras no pueden resolverse creando filas
      // a futuro (spec 030): el supervisor resuelve una vez llegado el día.
      if (date > getChileDateISO(new Date())) throw new Error("FUTURE_DATE");

      const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
      if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");

      record = {
        employeeId,
        date,
        employeeName: employee.name,
        employeeArea: employee.area,
        employeePosition: employee.position,
        employeeWorkdayType: employee.workdayType,
      };
    }

    return await withDirectTransaction(async (tx) => {
      // Spec 150: resolver anomalías tampoco muta períodos cerrados. Se relee la
      // fila bajo el lock contable para decidir con la fecha vigente en la tx.
      await this.lockAccountingPeriod(tx);
      if (!isVirtual) {
        const lockedRecord = await tx.timeRecord.findUnique({ where: { id } });
        if (!lockedRecord) throw new Error("RECORD_NOT_FOUND");
        record = lockedRecord;
      }
      if (await this.isRecordLocked(record.date, tx)) throw new Error("RECORD_LOCKED");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"punch:" + record.employeeId}))`;
      let result;

      // Spec 130/132: columnas de resolución junto al JSON histórico. El status
      // legacy de cada resolución ya no se persiste: solo salen los ejes.
      const RESOLUTION_STATUS = {
        ABSENCE_MARK: "Ausente",
        SHIFT_HOURS_ACK: "Completado",
        PERMIT_MARK: "Permiso Especial",
        DAY_OFF_MARK: "DiaLibre",
        VACATION_MARK: "Vacaciones",
      } as const;
      const withResolutionFields = (justification: unknown) =>
        dayFieldsForStatus(
          RESOLUTION_STATUS[resolution],
          typeof justification === "string" ? justification : null,
          { resolvedBy: actorUsername, resolvedAt: new Date(), resolution },
        );

      if (isVirtual) {
        // If a real record already exists for employee/day, resolve by updating it.
        const existingForDay = await tx.timeRecord.findFirst({
          where: {
            employeeId: record.employeeId,
            date: record.date,
            isDeleted: false,
          },
          orderBy: { updatedAt: "desc" },
        });

        if (existingForDay) {
          record = existingForDay;
          const existingId = existingForDay.id;
          let updateData: Prisma.TimeRecordUpdateInput = {};
          if (resolution === "ABSENCE_MARK") {
            updateData = {
              entrada: "SIN REGISTRO",
              salida: "SIN REGISTRO",
              justification: JSON.stringify({
                type: "SYSTEM_ANOMALY",
                reason: "MISSING_MARK",
                resolution: "ABSENCE_MARK",
                comment: "Marcado manualmente como ausente por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "SHIFT_HOURS_ACK") {
            updateData = {
              salida: existingForDay.salida || existingForDay.scheduledEndTime || "SIN REGISTRO",
              justification: JSON.stringify({
                type: "SYSTEM_ANOMALY",
                reason: "MISSING_MARK",
                resolution: "SHIFT_HOURS_ACK",
                comment: "Falta marcaje de salida; se validan horas de turno programado.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "PERMIT_MARK") {
            updateData = {
              entrada: null,
              salida: null,
              justification: JSON.stringify({
                type: "Permiso Especial",
                reason: "MISSING_MARK",
                resolution: "PERMIT_MARK",
                comment: "Marcado manualmente como permiso especial por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "DAY_OFF_MARK") {
            updateData = {
              entrada: null,
              salida: null,
              justification: JSON.stringify({
                type: "Permiso Especial",
                reason: "MISSING_MARK",
                resolution: "DAY_OFF_MARK",
                comment: "Marcado manualmente como día libre/descanso por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "VACATION_MARK") {
            updateData = {
              entrada: null,
              salida: null,
              justification: JSON.stringify({
                type: "Vacaciones",
                reason: "MISSING_MARK",
                resolution: "VACATION_MARK",
                comment: "Marcado manualmente como vacaciones por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          }

          result = await tx.timeRecord.update({
            where: { id: existingId },
            data: {
              ...updateData,
              ...withResolutionFields(updateData.justification),
              updatedAt: new Date(),
            },
          });
        } else {
          let createData: Prisma.TimeRecordUncheckedCreateInput = {
            employeeId: record.employeeId,
            date: record.date,
            employeeName: record.employeeName,
            employeeArea: record.employeeArea,
            employeePosition: record.employeePosition,
            employeeWorkdayType: record.employeeWorkdayType,
            source: "SYSTEM",
          };

          if (resolution === "ABSENCE_MARK") {
            createData = {
              ...createData,
              entrada: "SIN REGISTRO",
              salida: "SIN REGISTRO",
              justification: JSON.stringify({
                type: "SYSTEM_ANOMALY",
                reason: "MISSING_MARK",
                resolution: "ABSENCE_MARK",
                comment: "Marcado manualmente como ausente por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "SHIFT_HOURS_ACK") {
            // Note: for shift hours ack we need the scheduled end time.
            // Since we don't have it easily here without a separate service call,
            // we use "SIN REGISTRO" as a fallback.
            createData = {
              ...createData,
              salida: "SIN REGISTRO",
              justification: JSON.stringify({
                type: "SYSTEM_ANOMALY",
                reason: "MISSING_MARK",
                resolution: "SHIFT_HOURS_ACK",
                comment: "Falta marcaje de salida; se validan horas de turno programado.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "PERMIT_MARK") {
            createData = {
              ...createData,
              justification: JSON.stringify({
                type: "Permiso Especial",
                reason: "MISSING_MARK",
                resolution: "PERMIT_MARK",
                comment: "Marcado manualmente como permiso especial por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "DAY_OFF_MARK") {
            createData = {
              ...createData,
              justification: JSON.stringify({
                type: "Permiso Especial",
                reason: "MISSING_MARK",
                resolution: "DAY_OFF_MARK",
                comment: "Marcado manualmente como día libre/descanso por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          } else if (resolution === "VACATION_MARK") {
            createData = {
              ...createData,
              justification: JSON.stringify({
                type: "Vacaciones",
                reason: "MISSING_MARK",
                resolution: "VACATION_MARK",
                comment: "Marcado manualmente como vacaciones por el supervisor.",
                metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
              }),
            };
          }

          result = await tx.timeRecord.create({
            data: {
              ...createData,
              ...withResolutionFields(createData.justification),
            },
          });
        }
      } else {
        let updateData: Prisma.TimeRecordUpdateInput = {};
        if (resolution === "ABSENCE_MARK") {
          updateData = {
            entrada: "SIN REGISTRO",
            salida: "SIN REGISTRO",
            justification: JSON.stringify({
              type: "SYSTEM_ANOMALY",
              reason: "MISSING_MARK",
              resolution: "ABSENCE_MARK",
              comment: "Marcado manualmente como ausente por el supervisor.",
              metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
            }),
          };
        } else if (resolution === "SHIFT_HOURS_ACK") {
          updateData = {
            salida: record.salida || record.scheduledEndTime || "SIN REGISTRO",
            justification: JSON.stringify({
              type: "SYSTEM_ANOMALY",
              reason: "AUTO_CLOSE_EXCEEDED_14H",
              resolution: "SHIFT_HOURS_ACK",
              comment: "Omitido marcaje de salida; se validan horas de turno programado.",
              metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
            }),
          };
        } else if (resolution === "PERMIT_MARK") {
          updateData = {
            entrada: null,
            salida: null,
            justification: JSON.stringify({
              type: "Permiso Especial",
              reason: "MISSING_MARK",
              resolution: "PERMIT_MARK",
              comment: "Marcado manualmente como permiso especial por el supervisor.",
              metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
            }),
          };
        } else if (resolution === "DAY_OFF_MARK") {
          updateData = {
            entrada: null,
            salida: null,
            justification: JSON.stringify({
              type: "Permiso Especial",
              reason: "MISSING_MARK",
              resolution: "DAY_OFF_MARK",
              comment: "Marcado manualmente como día libre/descanso por el supervisor.",
              metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
            }),
          };
        } else if (resolution === "VACATION_MARK") {
          updateData = {
            entrada: null,
            salida: null,
            justification: JSON.stringify({
              type: "Vacaciones",
              reason: "MISSING_MARK",
              resolution: "VACATION_MARK",
              comment: "Marcado manualmente como vacaciones por el supervisor.",
              metadata: { resolvedAt: new Date().toISOString(), resolvedBy: actorUsername },
            }),
          };
        }
        result = await tx.timeRecord.update({
          where: { id },
          data: {
            ...updateData,
            ...withResolutionFields(updateData.justification),
            updatedAt: new Date(),
          },
        });
      }

      await timeRecordIntegrityService.sealAfterMutation(
        tx as Prisma.TransactionClient,
        result.employeeId,
        result.id,
      );

      await auditService.log({
        actorUsername,
        action: isVirtual ? "VIRTUAL_ANOMALY_RESOLVED" : "TIME_RECORD_ANOMALY_RESOLVED",
        category: "CTRL_HOURS",
        severity: "INFO",
        details: {
          recordId: result.id,
          virtualId: isVirtual ? id : undefined,
          resolution,
          oldStatus: isVirtual ? "SinMarcaje" : deriveLegacyStatus(record),
          newStatus: deriveLegacyStatus(result),
        },
      });

      return await this.enrichRecord(result);
    });
  }

  /**
   * Procesa la carga masiva de marcajes.
   */
  static async createBulkRecords(records: TimeRecordInput[], actorUsername: string) {
    if (records.length > MAX_BULK_TIME_RECORDS)
      throw new ValidationError(`El lote admite hasta ${MAX_BULK_TIME_RECORDS} registros.`);
    const formatted = records.map((r) => {
      const justification = r.justification ? JSON.stringify(r.justification) : null;
      const rest = { ...r };
      delete rest.status;
      return {
        ...rest,
        justification,
        ...dayFieldsForStatus(r.status || "Laborando", justification),
      };
    });

    const audits = await withDirectTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(17018, hashtext(${"accounting_lock_date"}))`;
      const earliestDate = formatted.reduce<string | undefined>(
        (earliest, row) => (!earliest || row.date < earliest ? row.date : earliest),
        undefined,
      );
      if (earliestDate && (await this.isRecordLocked(earliestDate, tx))) {
        throw new ForbiddenError("El lote contiene periodos cerrados.");
      }
      const sortedEmployeeIds = [...new Set(formatted.map((row) => row.employeeId))].sort();
      for (const empId of sortedEmployeeIds) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"punch:" + empId}))`;
      }

      const created = await tx.timeRecord.createManyAndReturn({ data: formatted });
      const ordered = await tx.timeRecord.findMany({
        where: { id: { in: created.map((row) => row.id) } },
        orderBy: [{ employeeId: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, employeeId: true },
      });
      const firstByEmployee = new Map<string, string>();
      for (const row of ordered) {
        if (!firstByEmployee.has(row.employeeId)) firstByEmployee.set(row.employeeId, row.id);
      }
      for (const [employeeId, id] of firstByEmployee) {
        await timeRecordIntegrityService.sealAfterMutation(tx, employeeId, id, { skipAudit: true });
      }
      const hashAudits = await tx.auditLog.createManyAndReturn({
        data: created.map((row) => ({
          actorUsername: "SYSTEM",
          action: "TIME_RECORD_HASH_CREATED",
          category: "CTRL_HOURS",
          severity: "INFO",
          outcome: "SUCCESS",
          details: { recordId: row.id, employeeId: row.employeeId },
        })),
      });
      const bulkAudit = await tx.auditLog.create({
        data: {
          actorUsername,
          action: "CARGA_MASIVA_MARCAJES",
          category: "CTRL_HOURS",
          severity: "INFO",
          outcome: "SUCCESS",
          details: { count: records.length },
        },
      });
      return [...hashAudits, bulkAudit];
    }, ACCOUNTING_TRANSACTION_OPTIONS);
    for (const audit of audits) SocketService.emitToAll("auditLog:created", audit);

    return records.length;
  }

  /**
   * Obtiene y pagina registros de tiempo con filtros complejos.
   */
  static async listRecords(query: TimeRecordQuery, authUser?: RecordAuthUser) {
    const {
      page = 1,
      pageSize = 50,
      desde,
      hasta,
      name,
      area,
      workdayType,
      status,
      phase,
      absenceKind,
      reviewReason,
      since,
      employeeId,
      showAnomalies,
    } = query;
    const pageNum = Number(page);
    const pageSizeNum = Number(pageSize);
    const where: Prisma.TimeRecordWhereInput = {};

    if (status) {
      Object.assign(where, whereForLegacyStatus(String(status)));
    } else if (showAnomalies === "true" || showAnomalies === true) {
      // Anomalía vigente: fase anómala o día sin ejes sin resolver (ex SinMarcaje).
      where.OR = [
        { phase: "AnomaliaManual" },
        { phase: null, absenceKind: null, resolvedAt: null },
      ];
    }

    // Spec 145: filtros por ejes (la UI ya no depende de `status`).
    if (phase) where.phase = phase as DayPhase;
    if (absenceKind) where.absenceKind = absenceKind as AbsenceKindDbValue;
    if (reviewReason) where.reviewReason = reviewReason as ReviewReason;

    // Base Filters
    if (since) {
      where.updatedAt = { gte: new Date(Number(since)) };
    } else {
      where.isDeleted = false;
    }

    if (desde || hasta) {
      const dateFilter: Prisma.StringFilter = {};
      if (desde) dateFilter.gte = desde;
      if (hasta) dateFilter.lte = hasta;
      where.date = dateFilter;
    }

    // Security context filtering
    if (authUser?.role === "Usuario" || authUser?.role === "Kiosk_Employee") {
      const effectiveId = authUser.employeeId;
      if (!effectiveId) throw new Error("UNAUTHORIZED_NO_EMPLOYEE");
      where.employeeId = effectiveId;
    } else if (employeeId) {
      where.employeeId = employeeId as string;
    }

    // Name search optimization (push filter to DB first instead of scanning entire table in memory)
    if (name) {
      const rawTerm = String(name).trim();
      const normalizedSearch = normalizeString(rawTerm).toLowerCase();
      const candidates = await prisma.employee.findMany({
        where: { name: { contains: rawTerm, mode: "insensitive" } },
        select: { id: true, name: true },
      });
      let matchingIds = candidates.map((e) => e.id);
      if (matchingIds.length === 0) {
        const allEmployees = await prisma.employee.findMany({ select: { id: true, name: true } });
        matchingIds = allEmployees
          .filter((e) => normalizeString(e.name).toLowerCase().includes(normalizedSearch))
          .map((e) => e.id);
      }
      where.employeeId = where.employeeId
        ? { in: [where.employeeId as string].filter((id) => matchingIds.includes(id)) }
        : { in: matchingIds };
    }

    if (area) where.employeeArea = area as string;
    if (workdayType && workdayType !== "TODOS") where.employeeWorkdayType = workdayType as string;

    let rawRecords;
    let total = 0;
    const isAnomalyFilter = showAnomalies === "true" || showAnomalies === true;

    if (since || pageSizeNum === -1 || isAnomalyFilter) {
      rawRecords = await prisma.timeRecord.findMany({
        where,
        orderBy: isAnomalyFilter ? [{ date: "desc" }, { createdAt: "desc" }] : { updatedAt: "asc" },
      });
      total = rawRecords.length;
    } else {
      const skip = (pageNum - 1) * pageSizeNum;
      [rawRecords, total] = await Promise.all([
        prisma.timeRecord.findMany({
          where,
          skip,
          take: pageSizeNum,
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        }),
        prisma.timeRecord.count({ where }),
      ]);
    }

    // ⚡ Bolt Optimization: Batch fetch SchedulingContext to prevent N+1 queries during enrichment
    let context: SchedulingContext | undefined;
    if (rawRecords.length > 0) {
      const uniqueEmployeeIds = [...new Set(rawRecords.map((r) => r.employeeId))] as string[];
      let minDateStr = rawRecords[0].date;
      let maxDateStr = rawRecords[0].date;

      for (const r of rawRecords) {
        if (r.date < minDateStr) minDateStr = r.date;
        if (r.date > maxDateStr) maxDateStr = r.date;
      }

      context = await schedulingService.getSchedulingContext(
        uniqueEmployeeIds,
        minDateStr,
        maxDateStr,
      );
    }

    // ⚡ Bolt Optimization: Process enrichment promises in manageable chunks
    // Why: Awaiting all records (potentially thousands) concurrently blocked the Node.js event loop
    // Impact: Prevents event loop stalling, maintaining application responsiveness during heavy queries
    let enriched = [];
    const CHUNK_SIZE = 50;
    for (let i = 0; i < rawRecords.length; i += CHUNK_SIZE) {
      const chunk = rawRecords.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(chunk.map((r) => this.enrichRecord(r, context)));
      enriched.push(...chunkResults);
      await new Promise((resolve) => setImmediate(resolve));
    }

    // Synthesis of Virtual "Missing Mark" Anomalies
    if (isAnomalyFilter && desde && hasta && pageSizeNum !== -1) {
      const { closureValidationService } = await import("./closureValidationService");
      const blocks = await closureValidationService.getBlockingItems(
        desde as string,
        hasta as string,
      );

      const normalizeOrEmpty = (value?: string | null) =>
        normalizeString(value || "")
          .toLowerCase()
          .trim();
      const normalizedName = typeof name === "string" ? normalizeOrEmpty(name) : "";
      const authScopedEmployeeId =
        authUser?.role === "Usuario" || authUser?.role === "Kiosk_Employee"
          ? (authUser.employeeId as string | undefined)
          : undefined;
      const requestedEmployeeId =
        typeof employeeId === "string" && employeeId.length > 0 ? employeeId : undefined;

      const virtualAnomalies = blocks.anomalies
        .filter((a) => normalizeTimeRecordStatus(a.status) === "SinMarcajeTurnoAsignado")
        .filter((a) => {
          // Las virtuales no tienen ejes persistidos: un filtro por ejes no las incluye.
          if (phase || absenceKind || reviewReason) return false;
          if (authScopedEmployeeId && a.employeeId !== authScopedEmployeeId) return false;
          if (requestedEmployeeId && a.employeeId !== requestedEmployeeId) return false;
          if (area && a.employeeArea !== area) return false;
          if (workdayType && workdayType !== "TODOS" && a.employeeWorkdayType !== workdayType)
            return false;
          if (normalizedName && !normalizeOrEmpty(a.employeeName).includes(normalizedName))
            return false;
          return true;
        })
        .map((a) => ({
          ...a,
          entrada: null,
          salida: null,
          justification: a.justification
            ? typeof a.justification === "string"
              ? JSON.parse(a.justification)
              : a.justification
            : {
                type: "SYSTEM_ANOMALY",
                reason: "NO_TIME_RECORD_WITH_ASSIGNED_SHIFT",
                comment: "Falta marcaje para el turno asignado.",
              },
          createdAt: new Date(a.date).getTime(),
          updatedAt: new Date(a.date),
        }));

      // Merge and Re-sort ALL entries (essential for consistent pagination)
      const allEntries = [...enriched, ...virtualAnomalies];
      allEntries.sort((a, b) => {
        const dateA = a.date || "";
        const dateB = b.date || "";
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return (b.createdAt || 0) - (a.createdAt || 0);
      });

      total = allEntries.length;
      const skip = (pageNum - 1) * pageSizeNum;
      enriched = allEntries.slice(skip, skip + pageSizeNum);
    }

    return {
      data: enriched,
      total,
      page: pageNum,
      totalPages: pageSizeNum > 0 ? Math.ceil(total / pageSizeNum) : 1,
    };
  }

  /**
   * Serie diaria de asistencia para analytics (presentes/totales/atrasados
   * por día). Agrega en servidor para no transferir miles de filas: una sola
   * query indexada (`date`, `employeeId`) + agregación en memoria, sin
   * llamadas a scheduling (sin N+1).
   *
   * Semántica espejo del cómputo cliente (`buildAttendanceSeries`):
   * - total: empleados distintos con fila ese día.
   * - presente: con `entrada` y estado no-ausencia (`isAbsentLikeRecord`, spec 130).
   * - atraso: presente con `scheduledStartTime` almacenado y
   *   entrada > inicio + 15 min (misma tolerancia que `deriveLateInfo`,
   *   usando el inicio almacenado en la fila en vez del schedule vivo;
   *   divergen solo si el turno se editó después del marcaje).
   * Días sin filas se emiten en cero para serie continua.
   */
  private static readonly LATE_TOLERANCE_MINUTES = 15;

  static async dailyAttendance(
    query: { desde?: string; hasta?: string; employeeId?: string },
    authUser?: RecordAuthUser,
  ): Promise<Array<{ date: string; present: number; total: number; late: number }>> {
    const today = getChileDateISO(new Date());
    const defaultStart = (() => {
      const d = new Date(`${today}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 29);
      return d.toISOString().slice(0, 10);
    })();
    const desde =
      typeof query.desde === "string" && query.desde.length > 0 ? query.desde : defaultStart;
    const hasta = typeof query.hasta === "string" && query.hasta.length > 0 ? query.hasta : today;

    const where: Prisma.TimeRecordWhereInput = {
      isDeleted: false,
      date: { gte: desde, lte: hasta },
    };

    // Mismo scoping de seguridad que listRecords.
    if (authUser?.role === "Usuario" || authUser?.role === "Kiosk_Employee") {
      const effectiveId = authUser.employeeId;
      if (!effectiveId) throw new Error("UNAUTHORIZED_NO_EMPLOYEE");
      where.employeeId = effectiveId;
    } else if (typeof query.employeeId === "string" && query.employeeId.length > 0) {
      where.employeeId = query.employeeId;
    }

    const rows = await prisma.timeRecord.findMany({
      where,
      select: {
        date: true,
        employeeId: true,
        entrada: true,
        phase: true,
        absenceKind: true,
        scheduledStartTime: true,
      },
    });

    const buckets = new Map<
      string,
      { total: Set<string>; present: Set<string>; late: Set<string> }
    >();
    // Spec 143: el atraso se evalúa solo contra la primera entrada del día
    // por empleado (un segundo tramo nunca genera un atraso falso).
    const firstEntryByEmployee = new Map<
      string,
      { date: string; employeeId: string; ms: number; scheduledStartTime: string }
    >();
    for (const row of rows) {
      let bucket = buckets.get(row.date);
      if (!bucket) {
        bucket = { total: new Set<string>(), present: new Set<string>(), late: new Set<string>() };
        buckets.set(row.date, bucket);
      }
      bucket.total.add(row.employeeId);

      const isAbsentLike = isAbsentLikeRecord(row);
      const isPresent = Boolean(row.entrada) && !isAbsentLike;
      if (!isPresent) continue;
      bucket.present.add(row.employeeId);

      if (!row.scheduledStartTime) continue;
      const ms = Date.parse(row.entrada as string);
      if (!Number.isFinite(ms)) continue;
      const key = `${row.date}|${row.employeeId}`;
      const current = firstEntryByEmployee.get(key);
      if (!current || ms < current.ms) {
        firstEntryByEmployee.set(key, {
          date: row.date,
          employeeId: row.employeeId,
          ms,
          scheduledStartTime: row.scheduledStartTime,
        });
      }
    }
    for (const first of firstEntryByEmployee.values()) {
      const enteredMinutes = getMinutesFromMidnightChile(new Date(first.ms).toISOString());
      const scheduledMinutes = parseTimeToMinutes(first.scheduledStartTime);
      if (
        Number.isFinite(enteredMinutes) &&
        Number.isFinite(scheduledMinutes) &&
        enteredMinutes - scheduledMinutes > TimeRecordService.LATE_TOLERANCE_MINUTES
      ) {
        buckets.get(first.date)?.late.add(first.employeeId);
      }
    }

    const series: Array<{ date: string; present: number; total: number; late: number }> = [];
    const cursor = new Date(`${desde}T12:00:00Z`);
    const end = new Date(`${hasta}T12:00:00Z`);
    while (cursor <= end) {
      const key = cursor.toISOString().slice(0, 10);
      const bucket = buckets.get(key);
      series.push({
        date: key,
        present: bucket ? bucket.present.size : 0,
        total: bucket ? bucket.total.size : 0,
        late: bucket ? bucket.late.size : 0,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return series;
  }

  /**
   * Procesa los cierres automáticos de jornadas abiertas.
   */
  static async processAutoClosures(): Promise<number> {
    const { processAutoClosures } = await import("./autoCloseService");
    return processAutoClosures();
  }

  /**
   * Obtiene registros para exportación (JSON legado).
   */
  static async listRecordsForExport(filters: ExportFilters) {
    const {
      startDate,
      endDate,
      employeeId,
      area,
      cargo,
      status,
      phase,
      absenceKind,
      reviewReason,
    } = filters;
    const where: Prisma.TimeRecordWhereInput = {
      date: { gte: startDate as string, lte: endDate as string },
      isDeleted: false,
    };
    if (status) Object.assign(where, whereForLegacyStatus(status));
    if (phase) where.phase = phase as DayPhase;
    if (absenceKind) where.absenceKind = absenceKind as AbsenceKindDbValue;
    if (reviewReason) where.reviewReason = reviewReason as ReviewReason;
    if (employeeId) where.employeeId = employeeId as string;
    if (area) where.employeeArea = area as string;
    if (cargo) where.employeePosition = cargo as string;

    const records = await prisma.timeRecord.findMany({
      where,
      orderBy: { date: "asc" },
      take: 20000,
    });

    // ⚡ Bolt Optimization: Batch fetch SchedulingContext to prevent N+1 queries during enrichment
    let context: SchedulingContext | undefined;
    if (records.length > 0) {
      const uniqueEmployeeIds = [...new Set(records.map((r) => r.employeeId))] as string[];
      let minDateStr = records[0].date;
      let maxDateStr = records[0].date;

      for (const r of records) {
        if (r.date < minDateStr) minDateStr = r.date;
        if (r.date > maxDateStr) maxDateStr = r.date;
      }

      context = await schedulingService.getSchedulingContext(
        uniqueEmployeeIds,
        minDateStr,
        maxDateStr,
      );
    }

    // ⚡ Bolt Optimization: Process enrichment promises in manageable chunks
    // Why: Awaiting all records (potentially thousands) concurrently blocked the Node.js event loop
    // Impact: Prevents event loop stalling, maintaining application responsiveness during heavy queries
    const enriched = [];
    const CHUNK_SIZE = 50;
    for (let i = 0; i < records.length; i += CHUNK_SIZE) {
      const chunk = records.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(chunk.map((r) => this.enrichRecord(r, context)));
      enriched.push(...chunkResults);
      await new Promise((resolve) => setImmediate(resolve));
    }

    return enriched;
  }

  /** Exporta exactamente la consulta de la pantalla, incluidas anomalías virtuales. */
  static async listRecordsForViewExport(filters: ViewExportFilters) {
    const limit = 10000;
    const result = await this.listRecords({
      page: 1,
      pageSize: limit + 1,
      desde: filters.startDate,
      hasta: filters.endDate,
      employeeId: filters.employeeId,
      name: filters.name,
      area: filters.area,
      workdayType: filters.workdayType,
      status: filters.status,
      phase: filters.phase,
      absenceKind: filters.absenceKind,
      reviewReason: filters.reviewReason,
      showAnomalies: filters.showAnomalies,
    });
    if (result.total > limit)
      throw new AppError(
        `La exportación admite hasta ${limit} registros. Acota los filtros.`,
        400,
        "EXPORT_LIMIT",
      );
    const employees = await prisma.employee.findMany({
      where: { id: { in: [...new Set(result.data.map((row) => row.employeeId))] } },
      select: { id: true, rut: true },
    });
    const ruts = new Map(employees.map((employee) => [employee.id, employee.rut]));
    return result.data.map((row) => ({ ...row, employeeRut: ruts.get(row.employeeId) ?? null }));
  }

  /**
   * Elimina un registro con integridad y auditoría.
   */
  static async deleteRecord(id: string, actorUsername: string) {
    const record = await prisma.timeRecord.findUnique({ where: { id } });
    if (!record) throw new Error("RECORD_NOT_FOUND");

    if (await this.isRecordLocked(record.date)) {
      throw new Error("RECORD_LOCKED");
    }

    await withDirectTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"punch:" + record.employeeId}))`;
      const deleted = await tx.timeRecord.update({
        where: { id },
        data: { isDeleted: true, deletedAt: new Date() },
      });

      await timeRecordIntegrityService.sealAfterMutation(
        tx as Prisma.TransactionClient,
        deleted.employeeId,
        deleted.id,
      );

      const enrichedOld = await this.enrichRecord(record);

      await auditService.log({
        actorUsername,
        action: "TIME_RECORD_DELETED",
        category: "CTRL_HOURS",
        severity: "CRITICAL",
        details: {
          recordId: id,
          employeeName: record.employeeName,
          deletedRecord: enrichedOld,
        },
      });
    });

    return true;
  }

  /**
   * Verifica la integridad de la cadena de marcajes en una transacción.
   */
  static async verifyIntegrity(params: VerifyFilters) {
    return await withDirectTransaction((tx) =>
      timeRecordIntegrityService.verifyChain(tx as Prisma.TransactionClient, params),
    );
  }
}
