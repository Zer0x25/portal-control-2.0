import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useAuth } from "../../../hooks/useAuth";
import { useEmployees } from "../../../hooks/useEmployees";
import { useTimeRecords } from "../../../hooks/useTimeRecords";
import {
  useTimeRecordMutations,
  useUserClockingStatus,
} from "../../../hooks/queries/useTimeRecordsQuery";
import { useAllPendingCorrectionRequestsQuery } from "../../../hooks/queries/useAllPendingCorrectionRequestsQuery";
import { useToasts } from "../../../hooks/useToasts";
import { useScheduling } from "../../../hooks/useScheduling";
import { employeeService } from "../../../services/employeeService";
import { getContractAttendanceMetrics, getContractClockingStatus } from "../../../utils/mappings";
import * as kpiService from "../../../services/kpiService";
import { formatDateUTCISO, parseBusinessDateCL } from "../../../utils/dateUtils";
import { formatDecimalHoursToHHMM, formatDisplayDateTime } from "../../../utils/formatters";
import {
  DailyTimeRecord,
  TimeRecordField,
  CorrectionRequest,
  AugmentedTimeRecord,
} from "../../../types/index";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { useBusinessNow } from "../../../hooks/useBusinessNow";
import { logger } from "../../../utils/logger";
import { triggerBrowserDownload } from "../../../utils/triggerBrowserDownload";
import type { ClockingActionType } from "../../../utils/clockingActionButtonStyles";
import {
  explainDayState,
  findOpenRecord,
  type DayStateExplanation,
} from "../../../utils/recordState";

const getCurrentMonthYYYYMM = (now: Date) => {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

export const useWorkerPortalData = () => {
  const businessNow = useBusinessNow({ tickMs: null });
  const { currentUser } = useAuth();
  const {
    getEmployeeById,
    allEmployees,
    isLoadingEmployees: isEmployeesQueryLoading,
    refreshEmployees,
  } = useEmployees();
  const { punchMutation } = useTimeRecordMutations();
  const { addToast } = useToasts();
  const {
    requests,
    getEmployeeDailyScheduleInfo,
    isLoadingSchedulingData,
    fetchNextPage: fetchNextCorrectionRequestsPage,
    hasNextPage: hasMoreCorrectionRequests,
    isFetchingNextPage: isFetchingMoreCorrectionRequests,
    isLoadingCorrectionRequests,
    isErrorCorrectionRequests,
    isFetchNextPageCorrectionRequestsError,
    refetchCorrectionRequests,
  } = useScheduling();

  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    record: DailyTimeRecord | null;
    field: TimeRecordField | null;
  }>({
    isOpen: false,
    record: null,
    field: null,
  });
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getCurrentMonthYYYYMM(businessNow),
  );
  const isMobile = useMediaQuery("(max-width: 768px)");
  const [isResolvingEmployeeLink, setIsResolvingEmployeeLink] = useState(false);
  const [resolvedEmployee, setResolvedEmployee] = useState<ReturnType<
    typeof getEmployeeById
  > | null>(null);
  const hasTriedResolvingEmployeeLink = useRef(false);
  const isSubmittingClockingRef = useRef(false);

  const storeEmployee = useMemo(() => {
    if (currentUser?.employeeId) {
      const linkedEmployee = getEmployeeById(currentUser.employeeId);
      if (linkedEmployee) return linkedEmployee;
    }

    if (currentUser?.role === "Usuario" && allEmployees.length === 1) {
      return allEmployees[0] || null;
    }

    return null;
  }, [allEmployees, currentUser, getEmployeeById]);

  const employee = resolvedEmployee || storeEmployee;

  // Acotar en servidor (empleado + mes seleccionado): antes se pedía el
  // volcado completo (pageSize -1 sin filtros, ~1.7MB en staging) y se
  // filtraba en cliente. Sin empleado resuelto la query queda
  // deshabilitada: cero fetch hasta tener filtros válidos.
  const monthBounds = useMemo(() => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
    const monthPad = String(month).padStart(2, "0");
    return {
      desde: `${year}-${monthPad}-01`,
      hasta: `${year}-${monthPad}-${String(lastDay).padStart(2, "0")}`,
    };
  }, [selectedMonth]);

  const { allRecordsInDateRange: recordsData } = useTimeRecords({
    page: 1,
    pageSize: -1,
    filters: {
      employeeId: employee?.id,
      desde: monthBounds.desde,
      hasta: monthBounds.hasta,
    },
    enabled: Boolean(employee?.id),
  });

  // Estado de marcaje desde el último registro del empleado (1 sola fila),
  // válido incluso si el registro abierto es de un mes anterior al visible.
  const {
    lastRecord: latestEmployeeRecord,
    isFetching: isFetchingLatestEmployeeRecord,
    isError: isLatestEmployeeRecordError,
    refetch: refetchLatestEmployeeRecord,
  } = useUserClockingStatus(employee?.id);
  const isClockingStatusUncertain =
    Boolean(employee?.id) && (isFetchingLatestEmployeeRecord || isLatestEmployeeRecordError);
  const isClockingStatusLoading =
    Boolean(employee?.id) && isFetchingLatestEmployeeRecord && !isLatestEmployeeRecordError;

  const allPendingCorrectionsQuery = useAllPendingCorrectionRequestsQuery(Boolean(employee?.id));
  const allPendingCorrectionRequests = allPendingCorrectionsQuery.data;
  const isFetchingPendingCorrections = allPendingCorrectionsQuery.isFetching;
  const isPendingCorrectionsError = allPendingCorrectionsQuery.isError;
  const refetchPendingCorrections = allPendingCorrectionsQuery.refetch;
  const isPendingCorrectionsUncertain =
    Boolean(employee?.id) && (isFetchingPendingCorrections || isPendingCorrectionsError);

  useEffect(() => {
    if (!currentUser) {
      return;
    }

    if (currentUser.role !== "Usuario") {
      return;
    }

    if (storeEmployee) {
      hasTriedResolvingEmployeeLink.current = false;
      setResolvedEmployee(null);
      return;
    }
    if (isEmployeesQueryLoading || isResolvingEmployeeLink || hasTriedResolvingEmployeeLink.current)
      return;

    // Nota: sin cleanup que cancele el vuelo. `setIsResolvingEmployeeLink(true)`
    // re-renderiza y re-ejecuta este efecto (cambia un dep); si el cleanup
    // cancelara, el `cancelled` quedaría en true antes de que los awaits
    // resuelvan y la resolución colgaría en "cargando" para siempre.
    // `hasTriedResolvingEmployeeLink` ya garantiza un único vuelo; en React 18
    // un setState post-unmount es no-op seguro.
    const resolveEmployeeLink = async () => {
      hasTriedResolvingEmployeeLink.current = true;
      setIsResolvingEmployeeLink(true);
      try {
        await refreshEmployees();
        const directEmployees = await employeeService.getAll();
        if (currentUser.employeeId) {
          const linkedEmployee = directEmployees.find((item) => item.id === currentUser.employeeId);
          setResolvedEmployee(linkedEmployee || null);
        } else if (directEmployees.length === 1) {
          setResolvedEmployee(directEmployees[0]);
        } else {
          setResolvedEmployee(null);
        }
      } finally {
        setIsResolvingEmployeeLink(false);
      }
    };

    void resolveEmployeeLink();
  }, [
    currentUser,
    storeEmployee,
    isEmployeesQueryLoading,
    isResolvingEmployeeLink,
    refreshEmployees,
  ]);

  const monthOptions = useMemo(() => {
    const options: Array<{ value: string; label: string }> = [];
    const now = businessNow;
    const monthFormatter = new Intl.DateTimeFormat("es-CL", {
      month: "long",
      year: "numeric",
    });
    for (let i = 0; i < 12; i++) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = date.getFullYear();
      const month = date.getMonth();
      const value = `${year}-${String(month + 1).padStart(2, "0")}`;
      const label = monthFormatter.format(date);
      const capitalizedLabel = label.charAt(0).toUpperCase() + label.slice(1);
      options.push({ value, label: capitalizedLabel });
    }
    return options;
  }, [businessNow]);

  // Estado derivado de la última query del empleado. Mantenerlo en useState y
  // sincronizarlo con un efecto añadía un commit tras cada cambio del registro.
  const status =
    employee && !isClockingStatusUncertain && latestEmployeeRecord
      ? getContractClockingStatus(latestEmployeeRecord, () => "sin_turno")
      : "sin_turno";

  // Spec 142/143: hasOpenRecord se calcula tras enrichedRecords (abajo).

  const requestsMap = useMemo(() => {
    const map = new Map<string, CorrectionRequest>();
    if (employee) {
      [...requests, ...(allPendingCorrectionRequests || [])]
        .filter((r: CorrectionRequest) => r.employeeId === employee.id)
        .forEach((req: CorrectionRequest) => {
          const key = `${req.timeRecordId}-${req.recordField}`;
          const prev = map.get(key);
          if (!prev) {
            map.set(key, req);
            return;
          }
          // Antiregresión transversal: si hay múltiples solicitudes para el mismo
          // campo, priorizar pending sobre terminal, y ante igual prioridad la más nueva.
          const rank = (s: CorrectionRequest["status"]) => (s === "pending" ? 1 : 0);
          if (rank(req.status) !== rank(prev.status)) {
            if (rank(req.status) > rank(prev.status)) map.set(key, req);
            return;
          }
          if ((req.createdAt || 0) >= (prev.createdAt || 0)) map.set(key, req);
        });
    }
    return map;
  }, [requests, allPendingCorrectionRequests, employee]);

  const correctionRequests = useMemo(
    () =>
      employee
        ? requests
            .filter((request: CorrectionRequest) => request.employeeId === employee.id)
            .sort((a, b) => b.createdAt - a.createdAt)
        : [],
    [requests, employee],
  );

  const enrichedRecords = useMemo(() => {
    if (!employee) return [];

    return ((recordsData || []) as AugmentedTimeRecord[])
      .filter((r) => r.employeeId === employee.id && r.date.startsWith(selectedMonth))
      .map((record) => {
        const scheduleInfo = getEmployeeDailyScheduleInfo(
          employee.id,
          parseBusinessDateCL(record.date),
        );
        const hours = getContractAttendanceMetrics(record, () => ({
          scheduledHours: 0,
          workedHours: 0,
          overtimeHours: 0,
          isDayOffWorked: false,
        }));
        return {
          ...record,
          ...hours,
          scheduleInfo,
        };
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.entradaTimestamp || 0) - (a.entradaTimestamp || 0);
      });
  }, [recordsData, employee, getEmployeeDailyScheduleInfo, selectedMonth]);

  // Spec 142/143: fila abierta real entre el último registro y el detalle
  // del mes (ayer o anomalía abierta incluidas) para habilitar "Fin Jornada".
  const hasOpenRecord = Boolean(
    findOpenRecord([
      ...(latestEmployeeRecord ? [latestEmployeeRecord as unknown as DailyTimeRecord] : []),
      ...enrichedRecords,
    ]),
  );

  // Spec 148: explicación en lenguaje simple del estado actual. Sin registro
  // relevante no se afirma una ausencia: se indica falta de turno asignado.
  const statusExplanation = useMemo<DayStateExplanation | null>(() => {
    if (isClockingStatusUncertain) return null;
    const relevant =
      findOpenRecord([
        ...(latestEmployeeRecord ? [latestEmployeeRecord as unknown as DailyTimeRecord] : []),
        ...enrichedRecords,
      ]) ??
      (latestEmployeeRecord as unknown as DailyTimeRecord | undefined) ??
      enrichedRecords[0] ??
      null;
    if (!relevant) {
      return {
        title: "Sin turno asignado",
        detail:
          "No aparece un turno asignado para hoy. Si esperabas trabajar hoy, contacta a tu supervisor.",
      };
    }
    return explainDayState(relevant);
  }, [enrichedRecords, isClockingStatusUncertain, latestEmployeeRecord]);

  const getPeriodDates = useCallback(() => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const start = parseBusinessDateCL(`${year}-${String(month).padStart(2, "0")}-01`);
    const end = parseBusinessDateCL(
      `${year}-${String(month).padStart(2, "0")}-${new Date(Date.UTC(year, month, 0, 12)).getUTCDate().toString().padStart(2, "0")}`,
    );
    return { startDate: start, endDate: end };
  }, [selectedMonth]);

  const handleExportPDF = useCallback(async () => {
    if (!employee) {
      addToast("Empleado no encontrado para exportar.", "error");
      return;
    }

    const { startDate, endDate } = getPeriodDates();
    const startISO = formatDateUTCISO(startDate);
    const endISO = formatDateUTCISO(endDate);

    try {
      const { blob, filename } = await kpiService.downloadReportPDF({
        startDate: startISO,
        endDate: endISO,
        employeeId: employee.id,
      });
      triggerBrowserDownload(blob, filename);
      addToast("PDF descargado correctamente", "success");
    } catch (error) {
      logger.error("Error al descargar PDF:", error);
      addToast("Error al descargar el PDF", "error");
    }
  }, [employee, getPeriodDates, addToast]);

  const handleClockingAction = useCallback(
    async (type: ClockingActionType) => {
      if (isClockingStatusUncertain) return;
      if (!employee || !currentUser) {
        addToast("Empleado no encontrado.", "error");
        return;
      }
      // Anti doble-click (spec 030): sin esto, dos toques rápidos disparan dos
      // punches y el usuario ve el error duplicado.
      if (isSubmittingClockingRef.current) return;
      isSubmittingClockingRef.current = true;

      // Contrato canónico API: PunchSchema exige camelCase
      // (entrada|salida|inicioColacion|finColacion).
      let backendAction: "entrada" | "inicioColacion" | "finColacion" | "salida" | undefined;

      switch (type) {
        case "jornada_inicio":
          backendAction = "entrada";
          break;
        case "colacion_inicio":
          backendAction = "inicioColacion";
          break;
        case "colacion_fin":
          backendAction = "finColacion";
          break;
        case "jornada_fin":
          backendAction = "salida";
          break;
      }

      try {
        const result = await punchMutation.mutateAsync({
          employeeId: employee.id,
          source: "WEB",
          forcedType: backendAction,
          suppressErrorToast: true,
        });

        if (result.success) {
          addToast(`Acción registrada: ${result.action}`, "success");
        } else {
          addToast(`Error: ${result.action}`, "error");
        }
      } catch (error: unknown) {
        logger.error("Clocking error:", error);
        // El onError de la mutación está suprimido aquí: este es el único toast.
        // Ante denegación de negocio (licencia, jornada cerrada...) se muestra
        // el mensaje del backend en vez del genérico (spec 030).
        const backendMessage = error instanceof Error ? error.message : "";
        const isBusinessDenial =
          /licencia|vacaci|permiso|entrada activa|jornada.*cerrada|colaci|registrada|bloqueada|segundos/i.test(
            backendMessage,
          );
        addToast(
          isBusinessDenial && backendMessage
            ? backendMessage
            : "Error de conexión al registrar marcaje.",
          "error",
        );
      } finally {
        isSubmittingClockingRef.current = false;
      }
    },
    [employee, currentUser, punchMutation, addToast, isClockingStatusUncertain],
  );

  const retryClockingStatus = useCallback(async () => {
    await refetchLatestEmployeeRecord();
  }, [refetchLatestEmployeeRecord]);

  const retryPendingCorrectionRequests = useCallback(async () => {
    await refetchPendingCorrections();
  }, [refetchPendingCorrections]);

  const loadMoreCorrectionRequests = useCallback(() => {
    if (hasMoreCorrectionRequests && !isFetchingMoreCorrectionRequests) {
      void fetchNextCorrectionRequestsPage();
    }
  }, [
    fetchNextCorrectionRequestsPage,
    hasMoreCorrectionRequests,
    isFetchingMoreCorrectionRequests,
  ]);

  const retryCorrectionRequests = useCallback(async () => {
    if (isFetchNextPageCorrectionRequestsError && hasMoreCorrectionRequests) {
      await fetchNextCorrectionRequestsPage();
      return;
    }
    await refetchCorrectionRequests();
  }, [
    fetchNextCorrectionRequestsPage,
    hasMoreCorrectionRequests,
    isFetchNextPageCorrectionRequestsError,
    refetchCorrectionRequests,
  ]);

  const openCorrectionModal = useCallback(
    (record: DailyTimeRecord, field: TimeRecordField) => {
      if (
        isPendingCorrectionsUncertain ||
        requestsMap.get(`${record.id}-${field}`)?.status === "pending"
      ) {
        return;
      }
      setModalState({ isOpen: true, record, field });
    },
    [isPendingCorrectionsUncertain, requestsMap],
  );

  return {
    currentUser,
    employee,
    isLoadingEmployees:
      currentUser?.role === "Usuario" &&
      !storeEmployee &&
      (isEmployeesQueryLoading || isResolvingEmployeeLink),
    isLoadingSchedulingData,
    modalState,
    setModalState,
    selectedMonth,
    setSelectedMonth,
    isMobile,
    monthOptions,
    enrichedRecords,
    status,
    statusExplanation,
    hasOpenRecord,
    isClockingStatusUncertain,
    isClockingStatusLoading,
    isClockingStatusError: Boolean(employee?.id) && isLatestEmployeeRecordError,
    retryClockingStatus,
    isPendingCorrectionsUncertain,
    isPendingCorrectionsError: Boolean(employee?.id) && isPendingCorrectionsError,
    retryPendingCorrectionRequests,
    requestsMap,
    correctionRequests,
    isLoadingCorrectionRequests,
    isErrorCorrectionRequests: isErrorCorrectionRequests || isFetchNextPageCorrectionRequestsError,
    isCorrectionRequestsNextPageError: isFetchNextPageCorrectionRequestsError,
    retryCorrectionRequests,
    hasMoreCorrectionRequests: Boolean(hasMoreCorrectionRequests),
    isFetchingMoreCorrectionRequests,
    loadMoreCorrectionRequests,
    handleExportPDF,
    handleClockingAction,
    openCorrectionModal,
    formatDisplayDateTime,
    formatDecimalHoursToHHMM,
  } as const;
};
