import { useState, useRef, useCallback, useMemo } from "react";
import { ClockingStatus, DailyTimeRecord } from "../../../types/index";
import { isAnomalyRecord, isOpenRecord } from "../../../utils/recordState";
import { useClockingEmployeeOptionsQuery } from "../../../hooks/queries/useEmployeesQuery";
import type { ClockingEmployeeOption } from "../../../services/employeeService";
import {
  useTimeRecordsQuery,
  useTimeRecordMutations,
} from "../../../hooks/queries/useTimeRecordsQuery";
import { useToasts } from "../../../hooks/useToasts";
import { useAuth } from "../../../hooks/useAuth";
import { normalizeString } from "../../../utils/stringUtils";
import type { ClockingActionType } from "../../../utils/clockingActionButtonStyles";
import { getContractClockingStatus } from "../../../utils/mappings";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { logger } from "../../../utils/logger";

export interface ClockingPanelState {
  searchTerm: string;
  selectedEmployeeId: string | null;
  selectedEmployee: ClockingEmployeeOption | null;
  clockStatus: ClockingStatus;
  isSubmitting: boolean;
  filteredEmployees: ClockingEmployeeOption[];
  statusLabels: Record<ClockingStatus, string>;
  isLoadingRecords: boolean;
  isRecordStatusUnavailable: boolean;
  openRecord: DailyTimeRecord | null;
}

export interface ClockingPanelActions {
  setSearchTerm: (term: string) => void;
  setSelectedEmployeeId: (id: string | null) => void;
  handleFocus: () => void;
  performActionAndReset: (type: ClockingActionType) => Promise<void>;
}

export const useClockingPanel = (): ClockingPanelState & ClockingPanelActions => {
  const { data: activeEmployees = [] } = useClockingEmployeeOptionsQuery();
  const { punchMutation } = useTimeRecordMutations();
  const { addToast } = useToasts();
  const { currentUser } = useAuth();
  const isMobile = useMediaQuery("(max-width: 768px)");
  const containerRef = useRef<HTMLDivElement>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedEmployeeId, _setSelectedEmployeeId] = useState<string | null>(null);
  const setSelectedEmployeeId = useCallback(
    (id: string | null) => {
      _setSelectedEmployeeId(id);
      if (!id) {
        setSearchTerm("");
        return;
      }
      const employee = activeEmployees.find((e) => e.id === id);
      if (employee) {
        setSearchTerm(employee.name);
      }
    },
    [activeEmployees],
  );
  const isSubmittingRef = useRef(false);

  // Query for the selected employee's latest record
  const {
    data: employeeRecordsQuery,
    isLoading,
    isFetching,
    isError,
    isPlaceholderData,
  } = useTimeRecordsQuery({
    pageSize: 5,
    allowCache: false,
    enabled: Boolean(selectedEmployeeId),
    filters: {
      desde: "",
      hasta: "",
      employeeId: selectedEmployeeId || undefined,
    },
  });
  const isLoadingRecords = Boolean(
    selectedEmployeeId && (isLoading || isFetching || isPlaceholderData),
  );
  const latestRecord = employeeRecordsQuery?.pages[0]?.data[0];
  const isRecordStatusUnavailable = Boolean(
    selectedEmployeeId &&
    (isError || !employeeRecordsQuery || (latestRecord && !latestRecord.clockingStatus)),
  );
  const clockStatus: ClockingStatus = latestRecord
    ? getContractClockingStatus(latestRecord, () => "sin_turno")
    : "sin_turno";

  // Spec 142: fila abierta real entre los últimos registros (hoy, ayer o
  // anomalía abierta sin salida) para habilitar acciones desde ella y no
  // solo desde el estado derivado del registro de hoy.
  const openRecord =
    ((employeeRecordsQuery?.pages[0]?.data ?? []) as unknown as DailyTimeRecord[]).find(
      (r) =>
        !r.isDeleted && Boolean(r.entrada && !r.salida) && (isOpenRecord(r) || isAnomalyRecord(r)),
    ) ?? null;

  const selectedEmployee = activeEmployees.find((e) => e.id === selectedEmployeeId) || null;

  const handleSearchTermChange = useCallback(
    (term: string) => {
      setSearchTerm(term);

      if (!selectedEmployeeId) return;

      const currentSelected = activeEmployees.find((e) => e.id === selectedEmployeeId);
      if (!currentSelected) {
        _setSelectedEmployeeId(null);
        return;
      }

      if (!term.trim()) {
        _setSelectedEmployeeId(null);
        return;
      }

      const isSameAsSelected =
        normalizeString(currentSelected.name).toLowerCase() === normalizeString(term).toLowerCase();

      if (!isSameAsSelected) {
        _setSelectedEmployeeId(null);
      }
    },
    [activeEmployees, selectedEmployeeId],
  );

  const handleFocus = () => {
    if (isMobile && containerRef.current) {
      setTimeout(() => {
        containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 300);
    }
  };

  const handleRecordAction = async (type: ClockingActionType): Promise<boolean> => {
    if (!selectedEmployeeId) {
      addToast("Por favor, seleccione un empleado.", "warning");
      return false;
    }
    const employee = activeEmployees.find((e) => e.id === selectedEmployeeId);
    if (!employee || !currentUser) {
      addToast("Empleado o usuario actual no encontrado.", "error");
      return false;
    }

    let backendAction: "entrada" | "inicio_colacion" | "fin_colacion" | "salida" | undefined;
    switch (type) {
      case "jornada_inicio":
        backendAction = "entrada";
        break;
      case "colacion_inicio":
        backendAction = "inicio_colacion";
        break;
      case "colacion_fin":
        backendAction = "fin_colacion";
        break;
      case "jornada_fin":
        backendAction = "salida";
        break;
    }

    try {
      const result = await punchMutation.mutateAsync({
        employeeId: employee.id,
        source: "OPERATOR",
        forcedType: backendAction,
      });

      if (result.success) {
        addToast(`Acción registrada exitosamente: ${result.action}`, "success");
        return true;
      }
      return true;
    } catch (error: unknown) {
      logger.error("Clocking error:", error);
      return false;
    }
  };

  const performActionAndReset = async (type: ClockingActionType) => {
    if (
      !selectedEmployeeId ||
      isLoadingRecords ||
      isRecordStatusUnavailable ||
      isSubmittingRef.current
    ) {
      if (!selectedEmployeeId) addToast("Por favor, seleccione un empleado.", "warning");
      return;
    }

    isSubmittingRef.current = true;
    const success = await handleRecordAction(type);
    isSubmittingRef.current = false;
    if (success) {
      setSearchTerm("");
      setSelectedEmployeeId(null);
    }
  };

  const filteredEmployees = useMemo(() => {
    if (!searchTerm || selectedEmployeeId) return [];

    const normalizedSearchTerm = normalizeString(searchTerm).toLowerCase();
    return activeEmployees
      .filter((employee) =>
        normalizeString(employee.name).toLowerCase().includes(normalizedSearchTerm),
      )
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [activeEmployees, searchTerm, selectedEmployeeId]);

  const statusLabels: Record<ClockingStatus, string> = {
    sin_turno: "Sin Turno / Fuera de Jornada",
    en_jornada: "En Jornada",
    en_colacion: "En Colación",
    terminada: "Jornada Terminada",
    anomalia: "Jornada Cerrada (Anomalía)",
    por_iniciar: "Por Iniciar",
    ausente: "Ausente",
  };

  return {
    // State
    searchTerm,
    selectedEmployeeId,
    selectedEmployee,
    clockStatus,
    isSubmitting: punchMutation.isPending,
    filteredEmployees,
    statusLabels,
    isLoadingRecords,
    isRecordStatusUnavailable,
    openRecord,

    // Actions
    setSearchTerm: handleSearchTermChange,
    setSelectedEmployeeId,
    handleFocus,
    performActionAndReset,
  };
};
