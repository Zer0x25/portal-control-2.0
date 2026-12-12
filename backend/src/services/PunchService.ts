import { workCoordinator } from "./workCoordinator";
import { logger } from "../utils/logger";
import { withDirectTransaction } from "./db";
import { requestContext } from "../utils/context";
import { kpiService } from "./kpiService";
import { auditService } from "./auditService";
import { EmailService } from "./EmailService";
import { SocketService } from "./socketService";
import { TimeRecordService } from "./TimeRecordService";
import { timeRecordIntegrityService } from "./timeRecordIntegrityService";
import {
  determineNextPunchAction,
  shouldAutoClose,
  canExitWithIncompleteBreak,
  excessAnomalyThresholdHours,
  autoCloseThresholdHours,
  PunchAction,
  PunchState,
  PunchStatus,
} from "../domain/attendanceRules";
import { dayFieldsForStatus, deriveAbsenceKind, deriveLegacyStatus } from "../domain/dayState";
import { getChileDateISO, getMinutesFromMidnightChile } from "../utils/timeUtils";
import { TimeRecord, Prisma } from "../generated/prisma/client";

/** Narrow guard for spreading untyped JSON lifted from a `justification` column. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads the `justification` column as a spreadable object.
 *
 * The column is `String?` but historically held both serialized JSON and, in
 * rare legacy rows, a plain value. Anything that is not a JSON object is
 * preserved verbatim under `raw` so no data is silently dropped.
 */
const parseJustification = (value: string | null | undefined): Record<string, unknown> => {
  if (!value) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { raw: value };
  }

  return isRecord(parsed) ? parsed : { raw: value };
};

const emailService = new EmailService();

/** Schedule snapshot persisted alongside a punch so KPIs do not need a live lookup. */
type ScheduleSnapshot = Partial<
  Pick<
    TimeRecord,
    | "scheduledStartTime"
    | "scheduledEndTime"
    | "scheduledHours"
    | "scheduledColacionMinutes"
    | "shiftPatternId"
    | "shiftPatternName"
  >
>;

/** Free-form `justification` document attached to a time record. */
interface PunchJustification {
  raw?: unknown;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export class PunchService {
  static async handlePunch(
    req: { user?: { username: string } },
    employeeId: string,
    source?: string,
    forcedType?: string,
    latitude?: number,
    longitude?: number,
  ) {
    const user = req.user!;
    const now = new Date();
    const serverDate = getChileDateISO(now);
    const serverTime = now.toISOString();

    // 1. Transactional Block
    const result = await requestContext.run(
      { ...requestContext.getStore(), skipTrigger: true },
      async () => {
        return await withDirectTransaction(async (tx) => {
          // Anti doble-fichaje (caza-bugs 2026-10-04): sin esto, N punches
          // concurrentes no se ven entre sí (read-committed) y cada uno crea
          // su propia fila → registros duplicados mismo empleado/día. El lock
          // advisory serializa por empleado; los guards (ALREADY_PUNCHED_IN /
          // ACTION_ALREADY_TAKEN) vuelven a ser correctos. Xact-scoped: se
          // libera al commit, seguro tras PgBouncer.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"punch:" + employeeId}))`;
          const employee = await tx.employee.findUnique({ where: { id: employeeId } });
          if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
          if (employee.status !== "Activo") throw new Error("EMPLOYEE_INACTIVE");

          // Atomic 15s cooldown based on actual punch timestamps (never updatedAt).
          const recentPunches = await tx.timeRecord.findMany({
            where: {
              employeeId,
              isDeleted: false,
              OR: [
                { entrada: { not: null } },
                { inicioColacion: { not: null } },
                { finColacion: { not: null } },
                { salida: { not: null } },
              ],
            },
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
            take: 5,
            select: {
              entrada: true,
              inicioColacion: true,
              finColacion: true,
              salida: true,
            },
          });
          let latestPunchMs = -Infinity;
          for (const item of recentPunches) {
            for (const fieldValue of [
              item.entrada,
              item.inicioColacion,
              item.finColacion,
              item.salida,
            ]) {
              if (!fieldValue) continue;
              const parsedMs = Date.parse(fieldValue);
              if (Number.isFinite(parsedMs) && parsedMs > latestPunchMs) {
                latestPunchMs = parsedMs;
              }
            }
          }
          if (latestPunchMs >= now.getTime() - 15000) {
            throw new Error("PUNCH_COOLDOWN");
          }

          // Bloqueo por ausencia de día completo (spec 030, acotado en spec
          // 142): solo Licencia Médica, Vacaciones y Día Libre vigentes hoy
          // impiden marcar. Un Permiso Especial (posiblemente parcial) ya no
          // bloquea: el punch procede y la fila materializada por el permiso
          // se reemplaza con trazabilidad, como una ausencia reemplazada.
          const activeLeaves = await tx.leaveRecord.findMany({
            where: {
              employeeId,
              isDeleted: false,
              startDate: { lte: serverDate },
              endDate: { gte: serverDate },
            },
            select: { type: true },
          });
          const FULL_DAY_BLOCKING_KINDS = new Set(["Licencia Médica", "Vacaciones", "DiaLibre"]);
          if (
            activeLeaves.some((leave) => {
              const kind = deriveAbsenceKind(leave.type);
              return kind !== null && FULL_DAY_BLOCKING_KINDS.has(kind);
            })
          )
            throw new Error("ON_LEAVE");

          // Spec 141: selección de la fila objetivo. La anomalía no bloquea:
          // solo una jornada Laborando abierta es objetivo de continuación;
          // una fila cerrada (Completado) o en anomalía nunca secuestra el
          // punch — la entrada siguiente abre registro nuevo.
          let record = await tx.timeRecord.findFirst({
            where: {
              employeeId,
              isDeleted: false,
              date: { lt: serverDate },
              phase: "Laborando",
              entrada: { not: null },
              salida: null,
            },
            orderBy: [{ date: "desc" }, { updatedAt: "desc" }],
          });

          const resolveScheduledHours = async (row: {
            scheduledHours?: number | null;
            date: string;
          }): Promise<number | null> => {
            if (row.scheduledHours != null) return row.scheduledHours;
            try {
              const schedule = await kpiService.getEmployeeScheduleForDate(
                employee.id,
                new Date(`${row.date}T15:00:00.000Z`),
              );
              return schedule?.hours ?? null;
            } catch (error) {
              logger.error("Schedule lookup for punch thresholds error:", error);
              return null;
            }
          };

          const autoCloseIfDue = async (target: typeof record): Promise<boolean> => {
            if (!target || deriveLegacyStatus(target) === "Ausente") return false;
            // Spec 150: una jornada en período cerrado no se muta (ni se auto-cierra);
            // se descarta como objetivo para que el punch continúe sin ella.
            if (await TimeRecordService.isRecordLocked(target.date, tx)) return true;
            const scheduled = await resolveScheduledHours(target);
            if (
              !shouldAutoClose(
                { ...target, status: deriveLegacyStatus(target) },
                autoCloseThresholdHours(scheduled),
              )
            )
              return false;
            const autoCloseJustification = JSON.stringify({
              type: "SYSTEM_ANOMALY",
              reason: "AUTO_CLOSE_EXCEEDED_14H",
              comment: "Cerrado automáticamente por exceder el límite de jornada vigente.",
              metadata: {
                autoClosedAt: now.toISOString(),
                threshold: autoCloseThresholdHours(scheduled),
              },
            });
            const autoClosed = await tx.timeRecord.update({
              where: { id: target.id },
              data: {
                salida: null,
                justification: autoCloseJustification,
                ...dayFieldsForStatus("AnomaliaManual", autoCloseJustification),
                updatedAt: new Date(),
              },
            });
            await timeRecordIntegrityService.sealAfterMutation(
              tx,
              autoClosed.employeeId,
              autoClosed.id,
            );
            return true;
          };

          if (record && forcedType === "entrada") {
            // Intent explícito de jornada nueva: la huérfana no es objetivo;
            // se auto-cierra solo si venció su umbral y el punch sigue a hoy.
            await autoCloseIfDue(record);
            record = null;
          } else if (record && forcedType !== "salida") {
            // Secuencia automática o colación sobre turno nocturno: la
            // huérfana manda, salvo que haya vencido (auto-cierre a hoy).
            if (await autoCloseIfDue(record)) record = null;
          }
          // forcedType === "salida": nunca auto-cerrar (spec 141 AC6); el
          // exceso se marca en anomalía al registrar la salida.

          if (!record) {
            const todayRows = await tx.timeRecord.findMany({
              where: {
                employeeId,
                isDeleted: false,
                date: serverDate,
                OR: [{ absenceKind: { not: "Feriado" } }, { absenceKind: null }],
              },
              orderBy: { updatedAt: "desc" },
              take: 5,
            });
            record =
              todayRows.find((row) => row.phase === "Laborando" && row.entrada && !row.salida) ??
              todayRows.find((row) => row.phase === "Laborando") ??
              (forcedType === "salida"
                ? todayRows.find(
                    (row) => row.phase === "AnomaliaManual" && row.entrada && !row.salida,
                  )
                : undefined) ??
              todayRows.find((row) => row.phase === null) ??
              null;
            if (record && forcedType !== "salida" && record.phase === "Laborando") {
              if (await autoCloseIfDue(record)) record = null;
            }
          }

          let exceptionApplied = false;
          let exceptionType: "BREAK_INCOMPLETE_TIMEOUT" | null = null;
          let requiresReview = false;
          let elapsedBreakMin: number | undefined;
          let hasScheduleForException = true;

          let action: PunchAction;
          let nextStatus: PunchStatus;
          let updateField: keyof PunchState;

          const hasIncompleteBreak = Boolean(record?.inicioColacion && !record?.finColacion);

          if (record && hasIncompleteBreak && forcedType === "salida") {
            const breakWindow = canExitWithIncompleteBreak(
              record.inicioColacion,
              record.finColacion,
              now,
            );
            elapsedBreakMin = breakWindow.elapsedBreakMinutes;

            if (!breakWindow.allowed) {
              throw new Error("BREAK_INCOMPLETE_TOO_EARLY");
            }

            const hasSnapshotSchedule = Boolean(
              record.scheduledStartTime ||
              record.scheduledEndTime ||
              record.scheduledHours !== null,
            );

            let hasFallbackSchedule = false;
            if (!hasSnapshotSchedule) {
              try {
                const schedule = await kpiService.getEmployeeScheduleForDate(employee.id, now);
                hasFallbackSchedule = Boolean(schedule?.isWorkDay);
              } catch (error) {
                logger.error("Schedule fallback check error:", error);
              }
            }

            hasScheduleForException = hasSnapshotSchedule || hasFallbackSchedule;
            requiresReview = !hasScheduleForException;

            action = "SALIDA";
            updateField = "salida";
            nextStatus = requiresReview ? "AnomaliaManual" : "Completado";
            exceptionApplied = true;
            exceptionType = "BREAK_INCOMPLETE_TIMEOUT";
          } else {
            const transition = determineNextPunchAction(
              (record ?? { status: "Laborando" }) as PunchState,
              forcedType,
            );
            action = transition.action;
            nextStatus = transition.nextStatus;
            updateField = transition.updateField;
          }

          // --- SAFETY RULE: Flag Excess Shifts as Anomaly (spec 141) ---
          // Si al cerrar (SALIDA) la duración supera el umbral contra la
          // pauta (max(12, scheduled+2)), se fuerza AnomaliaManual para
          // revisión — pero la salida siempre se registra, nunca se bloquea.
          let autoJustification: PunchJustification | null = null;
          if ((action === "SALIDA" || updateField === "salida") && record && record.entrada) {
            const entryTime = new Date(record.entrada).getTime();
            const exitTime = now.getTime();
            const durationHours = (exitTime - entryTime) / (1000 * 60 * 60);
            const scheduled = await resolveScheduledHours(record);
            const excessLimit = excessAnomalyThresholdHours(scheduled);

            if (durationHours > excessLimit) {
              nextStatus = "AnomaliaManual";
              autoJustification = {
                type: "ExcesoJornada",
                reason: `Exceso de Jornada Legal (+${excessLimit}h). Duración: ${durationHours.toFixed(1)}h`,
              };
            }
          }
          // ---------------------------------------------------------

          let finalRecord;

          if (!record) {
            if (updateField === "entrada") {
              // Spec 141: solo una jornada Laborando abierta impide la
              // entrada. Las filas cerradas (Completado) o en anomalía ya no
              // bloquean: la entrada nueva abre un segundo registro del día.
              const openRecord = await tx.timeRecord.findFirst({
                where: {
                  employeeId,
                  date: serverDate,
                  entrada: { not: null },
                  salida: null,
                  phase: "Laborando",
                  isDeleted: false,
                },
                select: { id: true },
              });
              if (openRecord) {
                throw new Error("ALREADY_PUNCHED_IN");
              }
            }

            let snapshotData: ScheduleSnapshot = {};
            try {
              const schedule = await kpiService.getEmployeeScheduleForDate(employee.id, now);
              if (schedule) {
                snapshotData = {
                  scheduledStartTime: schedule.startTime || null,
                  scheduledEndTime: schedule.endTime || null,
                  scheduledHours: schedule.hours || null,
                  scheduledColacionMinutes: schedule.colacionMinutes || null,
                  shiftPatternId: schedule.shiftPatternId || null,
                  shiftPatternName: schedule.shiftPatternName || null,
                };
              }
            } catch (err) {
              logger.error("Snapshot error:", err);
            }

            finalRecord = await tx.timeRecord.create({
              data: {
                employeeId: employee.id,
                employeeName: employee.name,
                employeePosition: employee.position,
                employeeArea: employee.area,
                employeeWorkdayType: employee.workdayType,
                date: serverDate,
                [updateField]: serverTime,
                ...dayFieldsForStatus(nextStatus),
                source: source || "KIOSK_BACKEND",
                entradaLatitude: latitude ?? null,
                entradaLongitude: longitude ?? null,
                ...snapshotData,
              },
            });
            await timeRecordIntegrityService.sealAfterMutation(
              tx,
              finalRecord.employeeId,
              finalRecord.id,
            );
          } else {
            if (updateField && record[updateField]) {
              throw new Error("ACTION_ALREADY_TAKEN");
            }

            const dataToUpdate: Prisma.TimeRecordUncheckedUpdateInput = {
              [updateField]: serverTime,
              updatedAt: new Date(),
            };

            // Preserve traceability when an auto-generated absence is replaced by a real punch.
            if (deriveLegacyStatus(record) === "Ausente" && updateField === "entrada") {
              const currentJustification = parseJustification(record.justification);

              dataToUpdate.justification = JSON.stringify({
                ...currentJustification,
                metadata: {
                  ...(isRecord(currentJustification.metadata) ? currentJustification.metadata : {}),
                  replacedAbsenceByPunch: true,
                  replacedAt: new Date().toISOString(),
                  replacedBy: user.username,
                  replacedSource: source || "KIOSK_BACKEND",
                },
              });
            }

            if (autoJustification) {
              const existingJustification = parseJustification(record.justification);
              const existingMetadata = isRecord(existingJustification.metadata)
                ? existingJustification.metadata
                : undefined;
              dataToUpdate.justification = JSON.stringify(
                existingMetadata?.replacedAbsenceByPunch
                  ? {
                      ...autoJustification,
                      metadata: {
                        replacedAbsenceByPunch: existingMetadata.replacedAbsenceByPunch,
                        replacedAt: existingMetadata.replacedAt,
                        replacedBy: existingMetadata.replacedBy,
                        replacedSource: existingMetadata.replacedSource,
                      },
                    }
                  : autoJustification,
              );
            }

            if (updateField === "entrada" || updateField === "salida") {
              dataToUpdate[`${updateField}Latitude`] = latitude ?? null;
              dataToUpdate[`${updateField}Longitude`] = longitude ?? null;
            }

            // Spec 130: ejes separados junto al status (fase 2 dual-write).
            const justificationForReason =
              typeof dataToUpdate.justification === "string"
                ? dataToUpdate.justification
                : record.justification;
            Object.assign(dataToUpdate, dayFieldsForStatus(nextStatus, justificationForReason));
            if (exceptionType === "BREAK_INCOMPLETE_TIMEOUT") {
              dataToUpdate.reviewReason = "BREAK_INCOMPLETE";
            }

            finalRecord = await tx.timeRecord.update({
              where: { id: record.id },
              data: dataToUpdate,
            });
            await timeRecordIntegrityService.sealAfterMutation(
              tx,
              finalRecord.employeeId,
              finalRecord.id,
            );
          }

          return {
            finalRecord,
            action,
            exceptionApplied,
            exceptionType,
            requiresReview,
            elapsedBreakMin,
            hasScheduleForException,
          };
        });
      },
    );

    // 2. Post-Punch Operations (Audit/Notifications)
    auditService.log({
      actorUsername: user.username,
      action: `Marcaje Exitoso: ${result.action}`,
      category: "CTRL_HOURS",
      severity: "INFO",
      outcome: "SUCCESS",
      details: {
        employeeId: result.finalRecord.employeeId,
        action: result.action,
        timestamp: serverTime,
      },
    });

    if (result.exceptionApplied && result.exceptionType === "BREAK_INCOMPLETE_TIMEOUT") {
      auditService.log({
        actorUsername: user.username,
        action: "SALIDA_CON_COLACION_INCOMPLETA",
        category: "CTRL_HOURS",
        severity: "WARNING",
        outcome: "SUCCESS",
        details: {
          employeeId: result.finalRecord.employeeId,
          recordId: result.finalRecord.id,
          elapsedBreakMin: result.elapsedBreakMin,
          hasSchedule: result.hasScheduleForException,
          requiresReview: result.requiresReview,
        },
      });
    }

    if (result.action === "ENTRADA") {
      void workCoordinator
        .run("lateness-notification", () =>
          this.notifyLateness(employeeId, result.finalRecord.employeeName, now),
        )
        .catch((error) => logger.error("Lateness notify error", error));
    }

    const enrichedRecord = await TimeRecordService.enrichRecord(result.finalRecord);

    SocketService.emit("timeRecord:created", {
      record: enrichedRecord,
      action: result.action,
    });

    return {
      action: result.action,
      record: enrichedRecord,
      timestamp: serverTime,
      exceptionApplied: result.exceptionApplied,
      exceptionType: result.exceptionType,
      requiresReview: result.requiresReview,
    };
  }

  private static async notifyLateness(employeeId: string, employeeName: string, now: Date) {
    try {
      const schedule = await kpiService.getEmployeeScheduleForDate(employeeId, now);
      if (schedule?.startTime) {
        const entranceMinutes = getMinutesFromMidnightChile(now);
        const [hour, minute] = schedule.startTime.split(":").map(Number);
        const delay = entranceMinutes - (hour * 60 + minute);
        if (delay > 15)
          await emailService.notifyTardiness(
            employeeName,
            schedule.startTime,
            now.toLocaleTimeString("es-CL", {
              timeZone: "America/Santiago",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hour12: false,
            }),
            delay,
          );
      }
    } catch (error) {
      logger.error("Lateness notify error", error);
    }
  }
}
