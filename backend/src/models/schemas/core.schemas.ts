import { isoDateSchema, z } from "./common";

export const RestoreBackupSchema = z
  .object({
    filename: z.string().min(1, "Nombre de archivo es requerido"),
  })
  .openapi("RestoreBackup");

export const AuditLogSchema = z
  .object({
    id: z.string().optional(),
    timestamp: z.string().optional(),
    actorUsername: z.string().optional(),
    action: z.string().min(1),
    category: z.string().min(1),
    severity: z.string().optional(),
    outcome: z.string().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
    ipAddress: z.string().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("AuditLog");

export const ServerTimeSchema = z
  .object({
    iso: z.string(),
    timestamp: z.number(),
    timezone: z.string(),
    businessDate: isoDateSchema(),
  })
  .openapi("ServerTime");

export const ConfigEntrySchema = z
  .object({
    key: z.string(),
    value: z.unknown(),
    group: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .openapi("ConfigEntry");

export const HealthStatusSchema = z
  .object({
    status: z.enum(["healthy", "degraded"]),
    instanceId: z.string().min(1),
    timestamp: z.string(),
    responseTime: z.number().optional(),
    uptime: z.number().optional(),
    database: z.object({
      status: z.string(),
      latency: z.number().optional(),
      size: z.string().optional(),
    }),
    system: z
      .object({
        platform: z.string(),
        arch: z.string(),
        nodeVersion: z.string(),
        cpus: z.number(),
        memory: z.object({
          rss: z.number(),
          heapTotal: z.number(),
          heapUsed: z.number(),
        }),
        os: z.object({
          freeMem: z.number(),
          totalMem: z.number(),
          loadAvg: z.array(z.number()),
        }),
      })
      .optional(),
    backup: z.record(z.string(), z.unknown()).optional(),
    integrity: z.record(z.string(), z.unknown()).optional(),
    jobs: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("HealthStatus");

export const HealthReadinessSchema = z
  .object({
    status: z.literal("ready"),
    healthStatus: z.enum(["healthy", "degraded"]),
    instanceId: z.string().min(1),
  })
  .openapi("HealthReadiness");

export const KpiSummaryRequestSchema = z
  .object({
    startDate: isoDateSchema(),
    endDate: isoDateSchema().optional(),
    endDateExclusive: isoDateSchema().optional(),
    employeeId: z.string().optional(),
    employeeIds: z.array(z.string()).optional(),
    area: z.string().optional(),
    departmentId: z.string().optional(),
    cargo: z.string().optional(),
    workdayType: z.string().optional(),
  })
  .refine((v) => Boolean(v.endDate || v.endDateExclusive), {
    message: "Debe informar endDate o endDateExclusive",
    path: ["endDate"],
  })
  .openapi("KpiSummaryRequest");

/**
 * Spec 145: shapes reales de KPI/dashboard. Antes `DashboardOverview`
 * declaraba campos que el runtime nunca emitía (`dailyAttendanceRatio`, etc.)
 * y los reports eran `type: object` genérico en operations.
 */
export const KpiSummaryValuesSchema = z
  .object({
    totalWorkedHours: z.number().optional(),
    totalOvertimeHours: z.number().optional(),
    totalScheduledWorkdays: z.number().optional(),
    tardinessCount: z.number().optional(),
    absenceCount: z.number().optional(),
    vacationCount: z.number().optional(),
    medicalLeaveCount: z.number().optional(),
    specialPermitCount: z.number().optional(),
    avgWeeklyHours: z.number().optional(),
    tardinessRate: z.number().optional(),
    unjustifiedAbsenceRate: z.number().optional(),
    justifiedAbsenceRate: z.number().optional(),
    vacationRate: z.number().optional(),
    medicalLeaveRate: z.number().optional(),
    specialPermitRate: z.number().optional(),
    totalAbsenteeismRate: z.number().optional(),
    absenceRate: z.number().optional(),
    overtimePercentage: z.number().optional(),
  })
  .openapi("KpiSummaryValues");

export const KpiSummaryDetailsSchema = z
  .object({
    tardyRecords: z
      .array(
        z.object({
          employeeName: z.string(),
          date: z.string(),
          entrada: z.string(),
        }),
      )
      .optional(),
    absentEmployees: z.array(z.record(z.string(), z.unknown())).optional(),
    vacationRecords: z.array(z.object({ employeeName: z.string(), date: z.string() })).optional(),
    medicalLeaveRecords: z
      .array(z.object({ employeeName: z.string(), date: z.string() }))
      .optional(),
    specialPermitRecords: z
      .array(z.object({ employeeName: z.string(), date: z.string() }))
      .optional(),
  })
  .openapi("KpiSummaryDetails");

export const KpiSummaryResponseSchema = z
  .object({
    kpis: KpiSummaryValuesSchema,
    kpiDetails: KpiSummaryDetailsSchema,
  })
  .openapi("KpiSummaryResponse");

export const KpiDailyMetricSchema = z
  .object({
    date: z.string(),
    isoDate: z.string(),
    dayOfWeek: z.string(),
    scheduledShift: z.string(),
    actualClocks: z.string(),
    scheduledHours: z.number(),
    workedHours: z.number(),
    overtime: z.number(),
    colacionMinutes: z.number(),
    differenceHours: z.number(),
    justificationType: z.string().optional(),
    isHoliday: z.boolean(),
    status: z.string(),
    phase: z.string().nullable().optional(),
    absenceKind: z.string().nullable().optional(),
  })
  .openapi("KpiDailyMetric");

export const KpiDetailedSummaryRowSchema = z
  .object({
    employeeId: z.string(),
    name: z.string(),
    totalHoursWorked: z.number(),
    totalHoursScheduled: z.number(),
    differenceHours: z.number(),
    absenceDays: z.number(),
    tardinessIncidents: z.number(),
    scheduledDays: z.number(),
    workedDays: z.number(),
  })
  .openapi("KpiDetailedSummaryRow");

export const KpiDetailedReportSchema = z
  .object({
    summary: z.array(KpiDetailedSummaryRowSchema),
    details: z.record(z.string(), z.array(KpiDailyMetricSchema)),
  })
  .openapi("KpiDetailedReport");

export const DailyPlanningSummarySchema = z
  .object({
    onVacation: z.number(),
    onMedicalLeave: z.number(),
    onSpecialPermit: z.number(),
    onDayOff: z.number(),
    scheduled: z.number(),
    activeCount: z.number(),
  })
  .openapi("DailyPlanningSummary");

export const OperationalCountSchema = z
  .object({
    key: z.string(),
    count: z.number(),
  })
  .openapi("OperationalCount");

export const OperationalKpisResponseSchema = z
  .object({
    period: z.object({
      startDate: z.string(),
      endDate: z.string(),
    }),
    punchRejections: z.object({
      total: z.number(),
      byReason: z.array(OperationalCountSchema),
    }),
    longOpenShifts: z.object({
      thresholdHours: z.number(),
      count: z.number(),
      examples: z.array(
        z.object({
          employeeId: z.string(),
          employeeName: z.string(),
          date: z.string(),
          entrada: z.string(),
          openHours: z.number(),
        }),
      ),
    }),
    multiTramoDays: z.object({
      count: z.number(),
      examples: z.array(
        z.object({
          employeeId: z.string(),
          employeeName: z.string(),
          date: z.string(),
          records: z.number(),
        }),
      ),
    }),
    absencesByKind: z.array(OperationalCountSchema),
    reviewReasons: z.array(OperationalCountSchema),
  })
  .openapi("OperationalKpisResponse");

export const DashboardEmployeeStatusSchema = z
  .object({
    employee: z.object({
      id: z.string(),
      name: z.string(),
      position: z.string(),
    }),
    status: z.string(),
  })
  .openapi("DashboardEmployeeStatus");

export const DashboardOverviewSchema = z
  .object({
    teamStatus: z.object({
      present: z.number(),
      total: z.number(),
      anomaliesCount: z.number(),
    }),
    employeeStatuses: z.array(DashboardEmployeeStatusSchema),
    timestamp: z.string(),
  })
  .openapi("DashboardOverview");

/**
 * Detalle de anomalías del equipo (GET /api/kpis/anomalies). El overview solo
 * envía el conteo; este contrato sirve el detalle bajo demanda. Cada entrada es
 * un registro de asistencia anómalo o un virtual `MISSING-*` (sin fila en BD).
 */
export const TeamAnomaliesSchema = z
  .object({
    count: z.number().int(),
    anomalies: z.array(z.record(z.string(), z.unknown())),
    timestamp: z.string(),
  })
  .openapi("TeamAnomalies");

/**
 * Opciones del seeder fase 1 (POST /api/maintenance/seed/phase1). Solo los
 * campos que `SeederEngine.runSeedPhase1` consume realmente; el resto del
 * contrato historico (clearExisting, adminPassword, seedEmployees, ...) era
 * ignorado por el engine y se elimino para no documentar ficcion.
 */
export const SeedOptionsSchema = z
  .object({
    employees: z.number().int().min(0).optional(),
    days: z.number().int().min(0).optional(),
    basePatternsCount: z.number().int().min(1).optional(),
    leaveRatio: z.number().min(0).max(100).optional(),
    correctionRequestRatio: z.number().min(0).max(100).optional(),
    shiftReportsPerDay: z.number().min(0).max(6).optional(),
    quickNotesCount: z.number().int().min(0).optional(),
  })
  .openapi("SeedOptions");

export const SeedPhase2StartSchema = z
  .object({
    days: z.number().int().min(1).max(3650).optional(),
    leaveRatio: z.number().min(0).max(100).optional(),
    correctionRequestRatio: z.number().min(0).max(100).optional(),
    batchSize: z.number().int().min(50).max(2000).optional(),
  })
  .openapi("SeedPhase2Start");

/**
 * Body shared by the `pause` / `resume` / `stop` seed-phase-2 endpoints.
 *
 * These controllers previously read `req.body.jobId` and threw a generic
 * `ValidationError` themselves, which left the OpenAPI spec without a schema
 * for the request body.
 */
export const SeedPhase2JobSchema = z
  .object({
    jobId: z.string().min(1, "jobId requerido"),
  })
  .openapi("SeedPhase2Job");

/**
 * Respuesta de GET /api/maintenance/seed/phase2/status: el job persistido
 * (tabla SeedingJob) o `null` si no hay ninguno. Reemplaza al SeedStatus
 * historico que documentaba un shape que el endpoint nunca devolvio.
 */
export const SeedPhase2StatusSchema = z
  .object({
    success: z.boolean(),
    job: z
      .object({
        id: z.string(),
        status: z.enum(["pending", "running", "paused", "completed", "failed", "stopped"]),
        config: z.object({
          days: z.number(),
          leaveRatio: z.number(),
          correctionRequestRatio: z.number(),
          batchSize: z.number(),
        }),
        progress: z.object({
          currentDay: z.number(),
          totalDays: z.number(),
          processedRecords: z.number(),
          sealedRecords: z.number(),
          errors: z.number(),
        }),
        createdAt: z.string().datetime().optional(),
        errorSummary: z.string().nullable().optional(),
      })
      .nullable(),
  })
  .openapi("SeedPhase2Status");

export const SystemStatsSchema = z
  .object({
    activeUsers: z.number(),
    totalEmployees: z.number(),
    pendingLeaves: z.number(),
    pendingCorrections: z.number(),
    uptime: z.number(),
    memoryUsage: z.object({
      rss: z.number(),
      heapTotal: z.number(),
      heapUsed: z.number(),
    }),
  })
  .openapi("SystemStats");

export const SecurityInsightsSchema = z
  .object({
    failedLogins24h: z.number(),
    lockedAccounts: z.number(),
    suspiciousIPs: z.array(z.string()),
    lastAuditTimestamp: z.string(),
  })
  .openapi("SecurityInsights");
