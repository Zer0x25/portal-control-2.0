import { calendarDateQuery } from "./dataQuery";
import { isoDateSchema, positiveIntString, z } from "./common";
import { MAX_BULK_TIME_RECORDS } from "../../modules/records";

/**
 * Enum canónico de status de jornada (spec 129, ADR-0038): única fuente del
 * vocabulario; el frontend lo consume vía SDK generado. Debe coincidir con
 * `TIME_RECORD_STATUSES` en `domain/dayState.ts`.
 */
export const TimeRecordStatusSchema = z
  .enum([
    "Laborando",
    "Colacion",
    "Completado",
    "AnomaliaManual",
    "Ausente",
    "Permiso Especial",
    "Vacaciones",
    "Licencia Médica",
    "DiaLibre",
    "SinMarcajeTurnoAsignado",
    "Feriado",
  ])
  .openapi("TimeRecordStatus");

export const TimeRecordWriteSchema = z
  .object({
    employeeId: z.string().min(1, "ID de empleado es requerido"),
    date: isoDateSchema(),
    entrada: z.string().optional().nullable(),
    inicioColacion: z.string().optional().nullable(),
    finColacion: z.string().optional().nullable(),
    salida: z.string().optional().nullable(),
    status: TimeRecordStatusSchema.optional(),
    source: z.string().optional(),
    justification: z.string().optional().nullable(),
  })
  .openapi("TimeRecordWrite");

export const ClockingStatusSchema = z
  .enum([
    "sin_turno",
    "por_iniciar",
    "en_jornada",
    "en_colacion",
    "terminada",
    "anomalia",
    "ausente",
  ])
  .openapi("ClockingStatus");

export const AttendanceStatusSchema = z
  .enum([
    "Normal",
    "Atraso",
    "Ausente",
    "Vacaciones",
    "Licencia Médica",
    "Permiso Especial",
    "Feriado",
    "DiaLibre",
  ])
  .openapi("AttendanceStatus");

/**
 * Ejes persistidos del estado del día (specs 130/134, ADR-0038): valores
 * tal como persisten en BD (`absenceKind` usa el DbValue sin espacios).
 */
export const DayPhaseSchema = z
  .enum(["Laborando", "Completado", "AnomaliaManual"])
  .openapi("DayPhase");

export const AbsenceKindSchema = z
  .enum(["Vacaciones", "LicenciaMedica", "PermisoEspecial", "Feriado", "DiaLibre"])
  .openapi("AbsenceKind");

export const ReviewReasonSchema = z
  .enum(["EXCEEDED_14H", "EXCEEDED_12H", "BREAK_INCOMPLETE", "MISSING_EXIT", "MISSING_ENTRY"])
  .openapi("ReviewReason");

export const AttendanceRecordResponseSchema = z
  .object({
    id: z.string().optional(),
    employeeId: z.string().min(1),
    employeeName: z.string().optional(),
    employeePosition: z.string().optional(),
    employeeArea: z.string().optional(),
    employeeWorkdayType: z.string().optional(),
    // Spec 145: solo la vista de exportación lo emite (no la lista normal).
    employeeRut: z.string().nullable().optional(),
    date: isoDateSchema(),
    status: TimeRecordStatusSchema.optional(),
    phase: DayPhaseSchema.nullable().optional(),
    absenceKind: AbsenceKindSchema.nullable().optional(),
    reviewReason: ReviewReasonSchema.nullable().optional(),
    resolvedBy: z.string().nullable().optional(),
    resolvedAt: z.string().nullable().optional(),
    resolution: z.string().nullable().optional(),
    entrada: z.string().optional().nullable(),
    inicioColacion: z.string().optional().nullable(),
    finColacion: z.string().optional().nullable(),
    salida: z.string().optional().nullable(),
    entradaTimestamp: z.number().nullable().optional(),
    inicioColacionTimestamp: z.number().nullable().optional(),
    finColacionTimestamp: z.number().nullable().optional(),
    salidaTimestamp: z.number().nullable().optional(),
    scheduledStartTime: z.string().optional().nullable(),
    scheduledEndTime: z.string().optional().nullable(),
    scheduledHours: z.number().optional().nullable(),
    scheduledColacionMinutes: z.number().optional().nullable(),
    shiftPatternId: z.string().optional().nullable(),
    shiftPatternName: z.string().optional().nullable(),
    justification: z.unknown().optional().nullable(),
    source: z.string().optional(),
    workedHours: z.number().optional(),
    overtimeHours: z.number().optional(),
    isDayOffWorked: z.boolean().optional(),
    clockingStatus: ClockingStatusSchema.optional(),
    attendanceStatus: AttendanceStatusSchema.optional(),
    isLate: z.boolean().optional(),
    lateMinutes: z.number().optional(),
    syncStatus: z.string().optional(),
    lastModified: z.number().optional(),
    isDeleted: z.boolean().optional(),
    // Spec 139: campos públicos que el runtime ya emitía sin declarar.
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    deletedAt: z.string().nullable().optional(),
    entradaLatitude: z.number().nullable().optional(),
    entradaLongitude: z.number().nullable().optional(),
    salidaLatitude: z.number().nullable().optional(),
    salidaLongitude: z.number().nullable().optional(),
  })
  .openapi("AttendanceRecordResponse");

export const BulkTimeRecordSchema = z
  .array(TimeRecordWriteSchema)
  .max(MAX_BULK_TIME_RECORDS)
  .openapi("BulkTimeRecord");

export const TimeRecordListResponseSchema = z
  .object({
    data: z.array(AttendanceRecordResponseSchema),
    total: z.number(),
    page: z.number(),
    totalPages: z.number(),
  })
  .openapi("TimeRecordListResponse");

export const PunchSchema = z
  .object({
    employeeId: z.string(),
    source: z.string().optional(),
    forcedType: z.enum(["entrada", "salida", "inicioColacion", "finColacion"]).optional(),
    timestamp: z.string().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .openapi("Punch");

export const PunchResponseSchema = z
  .object({
    success: z.boolean(),
    action: z.string(),
    record: AttendanceRecordResponseSchema.optional(),
    timestamp: z.string(),
    exceptionApplied: z.boolean().optional(),
    exceptionType: z.string().nullable().optional(),
    requiresReview: z.boolean().optional(),
  })
  .openapi("PunchResponse");

export const CorrectionRequestSchema = z
  .object({
    employeeId: z.string(),
    timeRecordId: z.string(),
    recordField: z.enum(["entrada", "inicioColacion", "finColacion", "salida"]),
    originalValue: z.string().nullable().optional(),
    currentValue: z
      .string()
      .nullable()
      .optional()
      .describe(
        "Alias anterior de originalValue; el servidor captura el valor actual de la jornada.",
      ),
    requestedValue: z.iso.datetime({ offset: true }),
    reason: z.string().trim().min(1, "El motivo es obligatorio."),
    attachment: z.unknown().optional().describe("No admitido: los adjuntos están deshabilitados."),
  })
  .refine((data) => data.attachment === undefined, {
    message: "Los adjuntos no están disponibles.",
    path: ["attachment"],
  })
  .refine((data) => new Date(data.requestedValue).getTime() <= Date.now(), {
    message: "No se puede solicitar una corrección con fecha futura.",
    path: ["requestedValue"],
  })
  .openapi("CorrectionRequest");

export const UpdateCorrectionStatusSchema = z
  .object({
    status: z.enum(["approved", "rejected"]),
    rejectionReason: z.string().optional(),
    resolvedBy: z.string(),
  })
  .superRefine((data, ctx) => {
    if (data.status === "rejected" && !data.rejectionReason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "rejectionReason es obligatorio cuando status es rejected",
        path: ["rejectionReason"],
      });
    }
  })
  .openapi("UpdateCorrectionStatus");

export const CorrectionQuerySchema = z.object({
  since: z
    .string()
    .regex(/^\d+$/)
    .refine((value) => Number.isSafeInteger(Number(value)))
    .optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d*$/)
    .refine((value) => Number.isSafeInteger(Number(value)) && Number(value) <= 1000)
    .optional(),
  offset: z
    .string()
    .regex(/^\d+$/)
    .refine((value) => Number.isSafeInteger(Number(value)))
    .optional(),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
});

export const CorrectionRequestRecordSchema = z
  .object({
    id: z.string(),
    employeeId: z.string(),
    timeRecordId: z.string(),
    recordField: z.string(),
    originalValue: z.string(),
    requestedValue: z.string(),
    reason: z.string(),
    status: z.enum(["pending", "approved", "rejected"]),
    rejectionReason: z.string().nullable(),
    resolvedBy: z.string().nullable(),
    resolvedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    isDeleted: z.boolean(),
    deletedAt: z.iso.datetime().nullable(),
  })
  .openapi("CorrectionRequestRecord");

export const CorrectionRequestListResponseSchema = z
  .object({
    requests: z.array(
      CorrectionRequestRecordSchema.extend({
        lastModified: z.number(),
        syncStatus: z.string(),
        timeRecordDate: z.string().nullable(),
        isRecordLocked: z.boolean(),
      }),
    ),
    total: z.number().int(),
  })
  .openapi("CorrectionRequestListResponse");
export const TimeRecordQuerySchema = z.object({
  page: positiveIntString.optional(),
  pageSize: z
    .string()
    .transform((val) => Number(val))
    .refine((val) => Number.isInteger(val) && (val >= 1 || val === -1), {
      message: "pageSize debe ser un entero >= 1 o -1",
    })
    .optional(),
  since: z
    .string()
    .transform((val) => Number(val))
    .refine((val) => Number.isFinite(val) && val >= 0, {
      message: "since debe ser un timestamp numérico válido",
    })
    .optional(),
  desde: z.string().optional(),
  hasta: z.string().optional(),
  name: z.string().optional(),
  area: z.string().optional(),
  workdayType: z.string().optional(),
  status: z.string().optional(),
  // Spec 145: filtros por ejes canónicos; `status` queda como alias legacy.
  phase: DayPhaseSchema.optional(),
  absenceKind: AbsenceKindSchema.optional(),
  reviewReason: ReviewReasonSchema.optional(),
  employeeId: z.string().optional(),
  showAnomalies: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
});

export const DailyAttendanceQuerySchema = z.object({
  desde: z.string().optional(),
  hasta: z.string().optional(),
  employeeId: z.string().optional(),
});

export const RecordExportQuerySchema = z
  .object({
    startDate: calendarDateQuery,
    endDate: calendarDateQuery,
    format: z.enum(["json", "csv", "xml", "excel"]).optional(),
    employeeId: z.string().optional(),
    area: z.string().optional(),
    cargo: z.string().optional(),
    name: z.string().optional(),
    workdayType: z.string().optional(),
    status: z.string().optional(),
    // Spec 145: mismos ejes que el listado, también para exportar.
    phase: DayPhaseSchema.optional(),
    absenceKind: AbsenceKindSchema.optional(),
    reviewReason: ReviewReasonSchema.optional(),
    showAnomalies: z.enum(["true", "false"]).optional(),
    matchingView: z.enum(["true", "false"]).optional(),
  })
  .refine((value) => value.startDate <= value.endDate, "Rango de fechas invertido");

export const DailyAttendanceRowSchema = z
  .object({
    date: z.string(),
    present: z.number(),
    total: z.number(),
    late: z.number(),
  })
  .openapi("DailyAttendanceRow");

export const DailyAttendanceResponseSchema = z
  .array(DailyAttendanceRowSchema)
  .openapi("DailyAttendanceResponse");

export const IntegrityVerifyQuerySchema = z.object({
  employeeId: z.string().min(1, "ID de empleado es requerido"),
  from: isoDateSchema("Formato de fecha inválido"),
  to: isoDateSchema("Formato de fecha inválido"),
  limit: z.coerce.number().int().positive().optional(),
});

export const ExportQuerySchema = z
  .object({
    startDate: calendarDateQuery,
    endDate: calendarDateQuery,
    area: z.string().optional(),
    cargo: z.string().optional(),
    workdayType: z.string().optional(),
    employeeId: z.string().optional(),
    viewMode: z.enum(["month", "week", "day"]).optional(),
    mode: z.enum(["summary", "compiled_detailed"]).optional(),
  })
  .refine((value) => value.startDate <= value.endDate, "Rango de fechas invertido");

/**
 * `POST /api/records/{id}/resolve-anomaly` body.
 *
 * The controller previously duplicated this allow-list inline, which let the
 * OpenAPI spec drift from the runtime check. Declaring it as a schema keeps the
 * contract and the enforcement in one place.
 */
export const ANOMALY_RESOLUTIONS = [
  "ABSENCE_MARK",
  "SHIFT_HOURS_ACK",
  "PERMIT_MARK",
  "DAY_OFF_MARK",
  "VACATION_MARK",
] as const;

export const ResolveAnomalySchema = z
  .object({
    resolution: z.enum(ANOMALY_RESOLUTIONS, {
      error: "Resolución inválida",
    }),
  })
  .openapi("ResolveAnomaly");
