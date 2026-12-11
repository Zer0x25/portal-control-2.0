import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { timeRecordService } from "../../services/timeRecordService";
import { leaveService } from "../../services/leaveService";
import type { AuthTokenScope } from "../../services/authToken";
import { AttendanceRecord, DailyTimeRecord } from "../../types/index";
import { LeaveRecord } from "../../types/scheduling";
import { useToasts } from "../useToasts";
import { useEffect, useState } from "react";
import { idbGetAll, idbPutBulk, STORES } from "../../utils/indexedDB";
import { queryKeys } from "../../lib/queryKeys";
import { logger } from "../../utils/logger";
import {
  deriveRecordAbsenceKind,
  deriveRecordPhase,
  isAnomalyRecord,
} from "../../utils/recordState";

export interface TimeRecordsFilterParams {
  pageSize: number;
  filters: {
    desde?: string;
    hasta?: string;
    name?: string;
    employeeId?: string; // Phase 5: Support direct filtering
    area?: string;
    workdayType?: string;
    status?: string;
    phase?: string;
    absenceKind?: string;
    reviewReason?: string;
    showAnomalies?: boolean;
  };
  /**
   * Puerta de carga: cuando es `false` la query no dispara fetch.
   * Permite esperar a que se resuelva el empleado/mes antes de pedir
   * (evita el volcado completo sin filtros). No se envía al backend.
   */
  enabled?: boolean;
  /** No usar IndexedDB ni datos anteriores para decisiones de marcaje. */
  allowCache?: boolean;
}

// --- Query --
export const useTimeRecordsQuery = (params: TimeRecordsFilterParams) => {
  const [cachedData, setCachedData] = useState<AttendanceRecord[] | null>(null);

  const buildCachedPage = (source: AttendanceRecord[], page: number) => {
    const {
      desde,
      hasta,
      name,
      employeeId,
      area,
      workdayType,
      status,
      phase,
      absenceKind,
      reviewReason,
      showAnomalies,
    } = params.filters || {};

    const filtered = source.filter((r) => {
      if (desde && r.date < desde) return false;
      if (hasta && r.date > hasta) return false;
      if (employeeId && r.employeeId !== employeeId) return false;
      if (area && r.employeeArea !== area) return false;
      if (workdayType && workdayType !== "TODOS" && r.employeeWorkdayType !== workdayType)
        return false;
      if (status && r.status !== status) return false;
      if (phase && deriveRecordPhase(r) !== phase) return false;
      if (absenceKind && deriveRecordAbsenceKind(r) !== absenceKind) return false;
      if (reviewReason && r.reviewReason !== reviewReason) return false;
      if (showAnomalies && !isAnomalyRecord(r)) return false;
      if (name && !r.employeeName.toLowerCase().includes(name.toLowerCase())) return false;
      return true;
    });

    const pageSize = params.pageSize;
    if (pageSize <= 0) {
      return {
        data: filtered,
        total: filtered.length,
        totalPages: 1,
        page: 1,
      };
    }

    const start = (page - 1) * pageSize;
    return {
      data: filtered.slice(start, start + pageSize),
      total: filtered.length,
      totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
      page,
    };
  };

  const getCachedPage = async (page: number) => {
    if (cachedData && cachedData.length > 0) {
      return buildCachedPage(cachedData, page);
    }

    const local = await idbGetAll<AttendanceRecord>(STORES.DAILY_TIME_RECORDS);
    if (!local || local.length === 0) return null;

    const sorted = [...local].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    setCachedData(sorted);
    return buildCachedPage(sorted, page);
  };

  useEffect(() => {
    if (params.allowCache === false) return;
    idbGetAll<AttendanceRecord>(STORES.DAILY_TIME_RECORDS).then((data) => {
      if (data && data.length > 0) {
        // Sort by date descending for better initial view
        const sorted = data.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setCachedData(sorted);
      }
    });
  }, [params.allowCache]);

  return useInfiniteQuery({
    queryKey: queryKeys.timeRecordsList(params),
    enabled: params.enabled ?? true,
    queryFn: async ({ pageParam = 1 }) => {
      try {
        const result = await timeRecordService.getAll({
          ...params,
          page: pageParam as number,
        });

        // Background persistence to IDB
        if (result.data && result.data.length > 0 && params.filters?.showAnomalies !== true) {
          idbPutBulk(STORES.DAILY_TIME_RECORDS, result.data, true).catch((err) =>
            logger.warn("Failed to persist time records to IDB:", err),
          );
        }

        // Inject page number if not present in response
        return {
          ...result,
          page: pageParam as number,
        };
      } catch (error) {
        if (params.allowCache === false) throw error;
        const cachedPage = await getCachedPage(pageParam as number);
        if (cachedPage) return cachedPage;
        throw error;
      }
    },
    getNextPageParam: (lastPage) => {
      if (lastPage.page < lastPage.totalPages) {
        return lastPage.page + 1;
      }
      return undefined;
    },
    initialPageParam: 1,
    placeholderData: (previousData) => {
      if (params.allowCache === false) return undefined;
      if (previousData) return previousData;
      if (cachedData && cachedData.length > 0) {
        const cachedPage = buildCachedPage(cachedData, 1);
        return {
          pages: [cachedPage],
          pageParams: [1],
        };
      }
      return undefined;
    },
    staleTime: params.allowCache === false ? 0 : 1000 * 60, // decisiones de marcaje requieren consulta reciente
    refetchOnMount: params.allowCache === false ? "always" : true,
  });
};

export const useUserClockingStatus = (employeeId?: string) => {
  const query = useQuery({
    queryKey: queryKeys.timeRecordsLast(employeeId),
    queryFn: async () => {
      if (!employeeId) return null;
      // Fetch only the latest record for this employee
      const result = await timeRecordService.getAll({
        page: 1,
        pageSize: 1,
        filters: { employeeId },
      });
      return result.data[0] || null;
    },
    enabled: !!employeeId,
    staleTime: 1000 * 30, // 30 seconds
    refetchInterval: 1000 * 60, // 1 minute auto-refresh
  });

  const lastRecord = query.data;
  let status: "in" | "out" | "not_employee" | "unknown";
  let time = "";

  if (!employeeId) {
    status = "not_employee";
  } else if (query.isLoading) {
    status = "unknown";
  } else if (lastRecord) {
    if (!lastRecord.salida) {
      status = "in";
      time = lastRecord.entrada?.split("T")[1]?.substring(0, 5) || "";
    } else {
      status = "out";
      time = lastRecord.salida?.split("T")[1]?.substring(0, 5) || "";
    }
  } else {
    status = "out"; // No records ever
  }

  return {
    status,
    time,
    lastRecord,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    refetch: query.refetch,
  };
};

export interface PunchMutationInput {
  employeeId: string;
  source?: string;
  forcedType?: string;
  latitude?: number;
  longitude?: number;
  authScope?: AuthTokenScope;
  /**
   * El llamante muestra su propio toast en el catch: evita el toast genérico
   * del onError para no duplicar el error (spec 030).
   */
  suppressErrorToast?: boolean;
}

// --- Mutations ---
export const useTimeRecordMutations = () => {
  const queryClient = useQueryClient();
  const { addToast } = useToasts();
  type CreateLeavePayload = Omit<LeaveRecord, "id" | "lastModified" | "syncStatus" | "isDeleted">;

  const punchMutation = useMutation({
    mutationFn: async (data: PunchMutationInput) => {
      const geolocation =
        typeof data.latitude === "number" && typeof data.longitude === "number"
          ? { latitude: data.latitude, longitude: data.longitude }
          : undefined;
      return await timeRecordService.punch(
        data.employeeId,
        data.source,
        data.forcedType,
        geolocation,
        data.authScope,
        { skipAuthEvents: data.authScope === "kiosk" },
      );
    },
    onSuccess: (result) => {
      if (result.success) {
        // Invalidate both lists and dashboard
        queryClient.invalidateQueries({ queryKey: queryKeys.timeRecords() });
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard() });
        queryClient.invalidateQueries({ queryKey: queryKeys.employees() }); // Emps status changes
      } else {
        addToast("Error al marcar", "error");
      }
    },
    onError: (error: unknown, variables?: PunchMutationInput) => {
      // El llamante con catch propio ya avisa: no duplicar el toast.
      if (variables?.suppressErrorToast) return;
      const message = error instanceof Error ? error.message : "Error de conexión";
      addToast(message, "error");
    },
  });

  const updateRecordMutation = useMutation({
    mutationFn: async (record: DailyTimeRecord) => {
      return await timeRecordService.save(record);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.timeRecords() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard() });
      queryClient.invalidateQueries({ queryKey: queryKeys.auditLogs() });
      addToast("Registro actualizado", "success");
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : "Error al actualizar registro";
      addToast(message, "error");
    },
  });

  const deleteRecordMutation = useMutation({
    mutationFn: async (id: string) => {
      return await timeRecordService.delete(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.timeRecords() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard() });
      addToast("Registro eliminado", "success");
    },
    onError: () => {
      addToast("Error al eliminar registro", "error");
    },
  });

  const createLeaveMutation = useMutation({
    mutationFn: async (data: CreateLeavePayload) => {
      return await leaveService.createLeave(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.timeRecords() });
      queryClient.invalidateQueries({ queryKey: queryKeys.leaves() });
      addToast("Licencia/Permiso registrado", "success");
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : "Error al registrar licencia";
      addToast(message, "error");
    },
  });

  const resolveAnomalyMutation = useMutation({
    mutationFn: async (data: {
      id: string;
      resolution:
        "ABSENCE_MARK" | "SHIFT_HOURS_ACK" | "PERMIT_MARK" | "DAY_OFF_MARK" | "VACATION_MARK";
    }) => {
      return await timeRecordService.resolveAnomaly(data.id, data.resolution);
    },
    onSuccess: (_record) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.timeRecords() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard() });
      addToast("Anomalía resuelta", "success");
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : "Error al resolver anomalía";
      addToast(message, "error");
    },
  });

  return {
    punchMutation,
    updateRecordMutation,
    deleteRecordMutation,
    createLeaveMutation,
    resolveAnomalyMutation,
  };
};
