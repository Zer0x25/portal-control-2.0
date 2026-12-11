import { AttendanceRecord, DailyTimeRecord } from "../types";
import { apiClient, type BinaryResponse } from "./apiClient";
import type { AuthTokenScope } from "./authToken";
import { logger } from "../utils/logger";

const RECORDS_ENDPOINT = "/api/records";
type ForcedPunchType = "entrada" | "inicioColacion" | "finColacion" | "salida";
type AnomalyResolution =
  "ABSENCE_MARK" | "SHIFT_HOURS_ACK" | "PERMIT_MARK" | "DAY_OFF_MARK" | "VACATION_MARK";

export interface TimeRecordQueryParams {
  page?: number;
  pageSize?: number;
  since?: string | number;
  filters?: Record<string, string | number | boolean | null | undefined>;
  authScope?: AuthTokenScope;
}

interface TimeRecordsResult {
  data: AttendanceRecord[];
  total: number;
  totalPages: number;
}

interface BulkSaveResult {
  success: boolean;
  count: number;
}

interface PunchResponse {
  success: boolean;
  action: string;
  record: AttendanceRecord;
  timestamp: string;
}

const isRecordArray = (value: unknown): value is AttendanceRecord[] => Array.isArray(value);

export interface DailyAttendancePoint {
  date: string;
  present: number;
  total: number;
  late: number;
}

const isDailyAttendancePoint = (value: unknown): value is DailyAttendancePoint => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.date === "string" &&
    typeof candidate.present === "number" &&
    typeof candidate.total === "number" &&
    typeof candidate.late === "number"
  );
};

const isTimeRecordsResult = (value: unknown): value is TimeRecordsResult => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as {
    data?: unknown;
    total?: unknown;
    totalPages?: unknown;
  };
  return (
    isRecordArray(candidate.data) &&
    typeof candidate.total === "number" &&
    typeof candidate.totalPages === "number"
  );
};

const isBulkSaveResult = (value: unknown): value is BulkSaveResult => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { success?: unknown; count?: unknown };
  return typeof candidate.success === "boolean" && typeof candidate.count === "number";
};

const isPunchResponse = (value: unknown): value is PunchResponse => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as {
    success?: unknown;
    action?: unknown;
    record?: unknown;
    timestamp?: unknown;
  };
  return (
    typeof candidate.success === "boolean" &&
    typeof candidate.action === "string" &&
    typeof candidate.timestamp === "string" &&
    !!candidate.record &&
    typeof candidate.record === "object"
  );
};

const normalizeForcedType = (forcedType?: string): ForcedPunchType | undefined => {
  if (!forcedType) return undefined;

  const mapping: Record<string, ForcedPunchType> = {
    // Canonical API values
    entrada: "entrada",
    salida: "salida",
    inicioColacion: "inicioColacion",
    finColacion: "finColacion",
    // Backward-compatible aliases used in parts of the frontend
    inicio_colacion: "inicioColacion",
    fin_colacion: "finColacion",
    colacion_inicio: "inicioColacion",
    colacion_fin: "finColacion",
  };

  return mapping[forcedType];
};

export const timeRecordService = {
  async getAll(params: TimeRecordQueryParams = {}): Promise<TimeRecordsResult> {
    const queryParams: Record<string, string> = {};

    if (params.page) queryParams.page = params.page.toString();
    if (params.pageSize) queryParams.pageSize = params.pageSize.toString();
    if (params.since) queryParams.since = params.since.toString();
    if (params.filters) {
      Object.entries(params.filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "") {
          queryParams[key] = String(value);
        }
      });
    }

    const response = await apiClient.get(RECORDS_ENDPOINT, {
      params: queryParams,
      authScope: params.authScope,
    });
    const payload: unknown = response;

    // Accept both plain and envelope formats defensively.
    const normalized = isTimeRecordsResult(payload)
      ? payload
      : payload &&
          typeof payload === "object" &&
          "data" in payload &&
          isTimeRecordsResult((payload as { data?: unknown }).data)
        ? (payload as { data: TimeRecordsResult }).data
        : null;

    if (!normalized) {
      logger.error("[timeRecordService.getAll] Unexpected response shape:", payload);
      throw new Error("Respuesta invalida de /api/records");
    }

    return {
      data: normalized.data,
      total: Number(normalized.total) || 0,
      totalPages: Number(normalized.totalPages) || 1,
    };
  },

  async getDailyAttendance(params: {
    desde: string;
    hasta: string;
  }): Promise<DailyAttendancePoint[]> {
    const response = await apiClient.get(`${RECORDS_ENDPOINT}/daily-attendance`, {
      params: { desde: params.desde, hasta: params.hasta },
    });

    // El backend responde el array directo (sin envelope).
    const payload: unknown = response;
    const series = Array.isArray(payload)
      ? payload
      : payload && typeof payload === "object" && "data" in payload
        ? (payload as { data?: unknown }).data
        : null;
    if (Array.isArray(series) && series.every(isDailyAttendancePoint)) return series;
    logger.error("[timeRecordService.getDailyAttendance] Unexpected response shape:", payload);
    throw new Error("Respuesta invalida de /api/records/daily-attendance");
  },

  async getExportData(
    startDate: string,
    endDate: string,
    filters: Record<string, string> = {},
  ): Promise<AttendanceRecord[]> {
    const response = await apiClient.get(`${RECORDS_ENDPOINT}/export`, {
      params: { startDate, endDate, ...filters } as never,
    });

    if (isRecordArray(response)) return response;
    throw new Error("Respuesta invalida de /api/records/export");
  },

  async downloadExport(params: {
    startDate: string;
    endDate: string;
    format: "csv" | "xml" | "excel";
    employeeId?: string;
    name?: string;
    area?: string;
    workdayType?: string;
    status?: string;
    phase?: string;
    absenceKind?: string;
    reviewReason?: string;
    showAnomalies?: boolean;
    matchingView?: boolean;
  }): Promise<{ blob: Blob; filename: string }> {
    const queryParams: Record<string, string> = {
      startDate: params.startDate,
      endDate: params.endDate,
      format: params.format,
    };
    if (params.employeeId) queryParams.employeeId = params.employeeId;
    if (params.name) queryParams.name = params.name;
    if (params.area) queryParams.area = params.area;
    if (params.workdayType) queryParams.workdayType = params.workdayType;
    if (params.status) queryParams.status = params.status;
    if (params.phase) queryParams.phase = params.phase;
    if (params.absenceKind) queryParams.absenceKind = params.absenceKind;
    if (params.reviewReason) queryParams.reviewReason = params.reviewReason;
    if (params.showAnomalies) queryParams.showAnomalies = "true";
    if (params.matchingView) queryParams.matchingView = "true";

    const response = await apiClient.get(`${RECORDS_ENDPOINT}/export`, {
      params: queryParams as never,
      responseType: "binary",
    });

    const binary = response as unknown as BinaryResponse;
    const defaultExt = params.format === "excel" ? "xlsx" : params.format;
    return {
      blob: binary.blob,
      filename:
        binary.filename ?? `Marcajes_${params.startDate}_al_${params.endDate}.${defaultExt}`,
    };
  },

  async save(record: DailyTimeRecord): Promise<AttendanceRecord> {
    const response = await apiClient.post(RECORDS_ENDPOINT, {
      body: record,
    });

    if (response && typeof response === "object") return response as AttendanceRecord;
    throw new Error("Respuesta invalida al guardar registro");
  },

  async delete(id: string): Promise<void> {
    await apiClient.delete(`${RECORDS_ENDPOINT}/{id}`, {
      path: { id },
    });
  },

  async bulkSave(records: DailyTimeRecord[]): Promise<BulkSaveResult> {
    const response = await apiClient.post(`${RECORDS_ENDPOINT}/bulk`, {
      body: records,
    });

    if (isBulkSaveResult(response)) return response;
    throw new Error("Respuesta invalida en guardado masivo");
  },

  async punch(
    employeeId: string,
    source: string = "WEB",
    forcedType?: string,
    geolocation?: { latitude: number; longitude: number },
    authScope?: AuthTokenScope,
    options?: { skipAuthEvents?: boolean },
  ): Promise<PunchResponse> {
    const normalizedForcedType = normalizeForcedType(forcedType);

    const body: {
      employeeId: string;
      source: string;
      forcedType?: ForcedPunchType;
      latitude?: number;
      longitude?: number;
    } = {
      employeeId,
      source,
      forcedType: normalizedForcedType,
    };

    if (geolocation) {
      body.latitude = geolocation.latitude;
      body.longitude = geolocation.longitude;
    }

    const response = await apiClient.post(`${RECORDS_ENDPOINT}/punch`, {
      body,
      authScope,
      skipAuthEvents: options?.skipAuthEvents,
    });

    if (isPunchResponse(response)) return response;
    throw new Error("Respuesta invalida al registrar marcaje");
  },

  async resolveAnomaly(id: string, resolution: AnomalyResolution): Promise<AttendanceRecord> {
    const response = await apiClient.post(`${RECORDS_ENDPOINT}/{id}/resolve-anomaly`, {
      path: { id },
      body: { resolution },
    });

    if (response && typeof response === "object") return response as AttendanceRecord;
    throw new Error("Respuesta invalida al resolver anomalía");
  },
};
