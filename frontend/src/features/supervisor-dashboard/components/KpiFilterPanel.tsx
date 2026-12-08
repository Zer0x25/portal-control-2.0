import React, { useState, useEffect, FC } from "react";
import { addMonths, subMonths } from "date-fns";
import { useEmployees } from "../../../hooks/useEmployees";
import { useBusinessNow } from "../../../hooks/useBusinessNow";
import { usePeriodNavigator } from "../../../hooks/usePeriodNavigator";
import {
  compareBusinessDate,
  addBusinessDaysChile,
  getBusinessDateRangePreset,
  getChileDateISO,
  parseDateAsUTC,
} from "../../../utils/dateUtils";
import { isBusinessDateCL } from "../../../utils/timePolicy";
import {
  FunnelIcon,
  UsersIcon,
  MapPinIcon,
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "../../../components/ui/icons/index";
import { Employee } from "../../../types/index";
import CalendarMonthSelector from "../../../components/ui/CalendarMonthSelector";
import FilterSelect from "../../../components/ui/FilterSelect";
import LoadingSpinner from "../../../components/ui/LoadingSpinner";

interface KpiFilterPanelProps {
  onFiltersChange: (filters: {
    employees: Employee[];
    startDate: string | null;
    endDate: string | null;
  }) => void;
  isLoading?: boolean;
}

/**
 * 🛠️ KpiFilterPanel: Sistema de Filtrado Analítico
 * Refactorizado bajo el estándar Industrial-Elegant
 */
const KpiFilterPanel: FC<KpiFilterPanelProps> = ({ onFiltersChange, isLoading }) => {
  const businessNow = useBusinessNow({ tickMs: null });
  const periodNavigator = usePeriodNavigator("month");
  const { activeEmployees, isLoadingEmployees } = useEmployees();

  const [selectedArea, setSelectedArea] = useState<string>("");
  const [selectedWorkdayType, setSelectedWorkdayType] = useState<string>("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");

  type PeriodMode = "month" | "quarter" | "semester" | "year" | "custom";
  const [periodMode, setPeriodMode] = useState<PeriodMode>("month");
  const [customStartDate, setCustomStartDate] = useState<string>(getChileDateISO());
  const [customEndDate, setCustomEndDate] = useState<string>(getChileDateISO());
  // Ancla editable de los presets (trimestre/semestre/año): permite navegar
  // hacia atrás y hacia adelante sin quedar anclado al periodo actual.
  const [presetAnchor, setPresetAnchor] = useState<Date>(() => new Date(businessNow));

  const { startDate, endDate } = (() => {
    switch (periodMode) {
      case "custom":
        return {
          startDate: customStartDate,
          endDate: customEndDate,
        };
      case "quarter":
        return getBusinessDateRangePreset("quarter", presetAnchor);
      case "semester":
        return getBusinessDateRangePreset("semester", presetAnchor);
      case "year":
        return getBusinessDateRangePreset("year", presetAnchor);
      default: {
        return getBusinessDateRangePreset("month", periodNavigator.currentDate);
      }
    }
  })();

  useEffect(() => {
    setSelectedWorkdayType("");
    setSelectedArea("");
    setSelectedEmployeeId("");
  }, [startDate, endDate]);

  const employeesInDateRange = activeEmployees;

  const availableWorkdayTypes = Array.from(
    new Set(employeesInDateRange.map((e) => e.workdayType).filter(Boolean)),
  ).sort((a, b) => String(a).localeCompare(String(b))) as string[];

  const employeesAfterWorkdayTypeFilter = (() => {
    if (!selectedWorkdayType) return employeesInDateRange;
    return employeesInDateRange.filter((e) => e.workdayType === selectedWorkdayType);
  })();

  const availableAreas = Array.from(
    new Set(employeesAfterWorkdayTypeFilter.map((e) => e.area).filter(Boolean)),
  ).sort((a, b) => String(a).localeCompare(String(b))) as string[];

  const employeesForEmployeeDropdown = (() => {
    if (!selectedArea) return employeesAfterWorkdayTypeFilter;
    return employeesAfterWorkdayTypeFilter.filter((e) => e.area === selectedArea);
  })();

  const employeesToAnalyze = (() => {
    if (!selectedEmployeeId) return employeesForEmployeeDropdown;
    return employeesForEmployeeDropdown.filter((emp) => emp.id === selectedEmployeeId);
  })();

  const handleApplyFilters = () => {
    onFiltersChange({
      employees: employeesToAnalyze,
      startDate,
      endDate,
    });
  };

  const handleMonthChange = (newDate: Date) => {
    periodNavigator.setCurrentDate(newDate);
  };

  // subMonths clampa el dia al ultimo del mes destino; restar el mes a mano
  // con setUTCMonth desborda con dias 29-31 (31 mar -> 3 mar: no retrocede).
  const handlePrevMonth = () => {
    handleMonthChange(subMonths(periodNavigator.currentDate, 1));
  };

  const handleNextMonth = () => {
    if (periodNavigator.isViewingCurrentPeriod) return;
    periodNavigator.handleNext();
  };

  const presetStepMonths = periodMode === "year" ? 12 : periodMode === "semester" ? 6 : 3;

  const shiftPresetAnchor = (delta: number) => {
    const shifted = addMonths(presetAnchor, delta * presetStepMonths);
    // El ancla arranca en el periodo en curso y solo puede retroceder.
    if (shifted > businessNow) return;
    setPresetAnchor(shifted);
  };

  // El botón "Siguiente" se desactiva al llegar al periodo en curso.
  const presetShiftDisabled =
    periodMode !== "month" && addMonths(presetAnchor, presetStepMonths) > businessNow;

  const presetLabel = (() => {
    if (periodMode === "year") return `Año ${presetAnchor.getFullYear()}`;
    if (periodMode === "semester") {
      return `Semestre ${presetAnchor.getMonth() < 6 ? "1" : "2"} ${presetAnchor.getFullYear()}`;
    }
    return `Trimestre ${Math.floor(presetAnchor.getMonth() / 3) + 1} ${presetAnchor.getFullYear()}`;
  })();

  // Navegación del rango personalizado: desplaza inicio y término por la
  // duración inclusive del rango (mínimo 1 día), igual que los presets
  // avanzan por trimestres/semestres/años completos sin superposiciones.
  const customRangeDays = (() => {
    const start = parseDateAsUTC(customStartDate).getTime();
    const end = parseDateAsUTC(customEndDate).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 1;
    return Math.max(Math.round((end - start) / 86_400_000) + 1, 1);
  })();

  const shiftCustomRange = (delta: number) => {
    if (!isBusinessDateCL(customStartDate) || !isBusinessDateCL(customEndDate)) return;
    const shiftDays = customRangeDays * delta;
    const nextStart = addBusinessDaysChile(customStartDate, shiftDays);
    const nextEnd = addBusinessDaysChile(customEndDate, shiftDays);
    // El termino del rango nunca avanza mas alla del dia en curso.
    if (compareBusinessDate(nextEnd, getChileDateISO(businessNow)) > 0) return;
    setCustomStartDate(nextStart);
    setCustomEndDate(nextEnd);
  };

  // La flecha "Siguiente" se desactiva cuando el proximo salto pasaria el
  // dia en curso (el rango puede terminar en el dia actual, igual que el
  // preset del mes en curso termina hoy).
  const customNextDisabled =
    periodMode === "custom" &&
    isBusinessDateCL(customEndDate) &&
    compareBusinessDate(
      addBusinessDaysChile(customEndDate, customRangeDays),
      getChileDateISO(businessNow),
    ) > 0;

  if (isLoadingEmployees)
    return (
      <div className="p-8 text-center text-token-text-tertiary font-black uppercase tracking-widest text-[10px] animate-pulse">
        Sincronizando parámetros de equipo...
      </div>
    );

  return (
    <div className="w-full min-w-0 space-y-8">
      {/* Search Header and Period Presets */}
      <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-token-border-subtle pb-6 gap-6">
        <h2 className="text-[11px] font-black text-token-accent-brand uppercase tracking-[0.2em] flex items-center gap-3">
          <div className="w-1.5 h-1.5 rounded-full bg-token-accent-brand animate-pulse" />
          Análisis Operativo Estratégico
        </h2>

        <div className="flex flex-wrap bg-token-surface-stripe p-1 rounded-sm border border-token-border-technical">
          {(["month", "quarter", "semester", "year", "custom"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={periodMode === mode}
              onClick={() => setPeriodMode(mode)}
              className={`px-4 py-1.5 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm ${
                periodMode === mode
                  ? "bg-token-accent-brand text-token-text-onAccent shadow-sm"
                  : "text-token-text-tertiary hover:text-token-text-primary hover:bg-token-surface-active"
              }`}
            >
              {mode === "month" && "Mensual"}
              {mode === "quarter" && "Trimestral"}
              {mode === "semester" && "Semestral"}
              {mode === "year" && "Anual"}
              {mode === "custom" && "Personalizado"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col xl:flex-row xl:items-end gap-10">
        <div className="min-w-0 shrink-0">
          {periodMode === "month" ? (
            <CalendarMonthSelector
              currentDate={periodNavigator.currentDate}
              onChange={handleMonthChange}
              label="VENTANA CRONOLÓGICA"
              viewMode="month"
              onPrev={handlePrevMonth}
              onNext={handleNextMonth}
            />
          ) : periodMode === "custom" ? (
            <div className="flex flex-col min-w-[260px] animate-in fade-in slide-in-from-left-4 duration-300">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-token-text-secondary mb-2 ml-1">
                Periodo de Consulta
              </p>
              <div className="flex items-center gap-1 bg-token-surface-card p-1 rounded-sm border border-token-border-subtle group transition-colors shadow-sm">
                <button
                  type="button"
                  onClick={() => shiftCustomRange(-1)}
                  title="Anterior"
                  className="p-2 rounded-sm hover:bg-token-surface-active transition-all active:scale-95 border border-transparent hover:border-token-border-subtle text-token-text-tertiary"
                >
                  <ChevronLeftIcon className="w-3.5 h-3.5" />
                </button>
                {/* Igual que en TimeRecordFilters: el titulo de la capsula
                    ("Periodo de Consulta") describe el grupo y las etiquetas
                    quedan accesibles via aria-label, sin apilar una segunda
                    linea de etiquetas dentro de la capsula. */}
                <input
                  id="kpi-custom-start"
                  type="date"
                  value={customStartDate}
                  max={customEndDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  aria-label="Fecha de inicio del periodo personalizado"
                  className="min-w-0 flex-1 basis-0 h-[30px] bg-transparent border-none rounded-sm px-2 text-[12px] font-bold text-token-text-primary hover:bg-token-surface-active focus:ring-1 focus:ring-token-accent-brand outline-none transition-all"
                />
                <span
                  aria-hidden="true"
                  className="shrink-0 text-token-text-tertiary text-[10px] font-black uppercase tracking-widest"
                >
                  a
                </span>
                <input
                  id="kpi-custom-end"
                  type="date"
                  value={customEndDate}
                  min={customStartDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  aria-label="Fecha de término del periodo personalizado"
                  className="min-w-0 flex-1 basis-0 h-[30px] bg-transparent border-none rounded-sm px-2 text-[12px] font-bold text-token-text-primary hover:bg-token-surface-active focus:ring-1 focus:ring-token-accent-brand outline-none transition-all"
                />
                <button
                  type="button"
                  onClick={() => shiftCustomRange(1)}
                  disabled={customNextDisabled}
                  title="Siguiente"
                  className="p-2 rounded-sm transition-all border border-transparent text-token-text-tertiary disabled:opacity-20 disabled:cursor-not-allowed enabled:hover:bg-token-surface-active enabled:hover:border-token-border-subtle enabled:active:scale-95"
                >
                  <ChevronRightIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col min-w-[160px]">
              <p
                aria-live="polite"
                className="text-[10px] font-black uppercase tracking-[0.2em] text-token-text-secondary mb-2 ml-1"
              >
                Periodo de Consulta
              </p>
              <div className="flex items-center gap-1.5 bg-token-surface-card p-1 rounded-sm border border-token-border-subtle shadow-sm">
                <button
                  type="button"
                  onClick={() => shiftPresetAnchor(-1)}
                  title="Anterior"
                  className="p-2 rounded-sm hover:bg-token-surface-active transition-all active:scale-95 border border-transparent hover:border-token-border-subtle text-token-text-tertiary"
                >
                  <ChevronLeftIcon className="w-3.5 h-3.5" />
                </button>
                <p className="flex-1 px-2 text-center text-[13px] font-bold capitalize tracking-tight text-token-text-primary leading-none whitespace-nowrap">
                  {presetLabel}
                </p>
                <button
                  type="button"
                  onClick={() => shiftPresetAnchor(1)}
                  disabled={presetShiftDisabled}
                  title="Siguiente"
                  className="p-2 rounded-sm transition-all border border-transparent text-token-text-tertiary disabled:opacity-20 disabled:cursor-not-allowed enabled:hover:bg-token-surface-active enabled:hover:border-token-border-subtle enabled:active:scale-95"
                >
                  <ChevronRightIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="grow grid grid-cols-1 md:grid-cols-3 xl:grid-cols-4 gap-6">
          <FilterSelect
            id="kpi-workday-type"
            label="Tipo de Jornada"
            icon={<FunnelIcon className="w-4 h-4" />}
            value={selectedWorkdayType}
            onChange={(e) => setSelectedWorkdayType(e.target.value)}
            options={[
              { value: "", label: "Todas las Jornadas" },
              ...availableWorkdayTypes.map((t) => ({ value: t, label: t })),
            ]}
          />

          <FilterSelect
            id="kpi-area"
            label="Filtrar por Área"
            icon={<MapPinIcon className="w-4 h-4" />}
            value={selectedArea}
            onChange={(e) => setSelectedArea(e.target.value)}
            options={[
              { value: "", label: "Todas las Áreas" },
              ...availableAreas.map((a) => ({ value: a, label: a })),
            ]}
          />

          <FilterSelect
            id="kpi-employee"
            label="Especificar Colaborador"
            icon={<UsersIcon className="w-4 h-4" />}
            value={selectedEmployeeId}
            onChange={(e) => setSelectedEmployeeId(e.target.value)}
            containerClassName="md:col-span-1 xl:col-span-2"
            options={[
              { value: "", label: "Todos los Empleados" },
              ...employeesForEmployeeDropdown.map((e) => ({ value: e.id, label: e.name })),
            ]}
          />
        </div>
      </div>

      <div className="flex justify-end pt-2">
        <button
          onClick={handleApplyFilters}
          disabled={isLoading}
          className={`group relative flex items-center gap-3 px-8 py-3.5 rounded-sm font-black text-[12px] uppercase tracking-[0.15em] shadow-lg transition duration-300 ${
            isLoading
              ? "bg-token-accent-brand text-token-text-onAccent cursor-not-allowed shadow-none opacity-60"
              : "bg-token-accent-brand text-token-text-onAccent shadow-token-accent-brand/20 hover:bg-token-accent-brand/90 hover:-translate-y-0.5 active:translate-y-0"
          }`}
        >
          <div className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity rounded-sm" />
          {isLoading ? (
            <LoadingSpinner size="xs" variant="onAccent" />
          ) : (
            <CalendarDaysIcon className="w-4 h-4" />
          )}
          {isLoading ? "Calculando..." : "Calcular Métricas"}
          <div
            className={`w-1.5 h-1.5 rounded-full bg-white ml-1 ${
              isLoading ? "animate-bounce" : "animate-pulse"
            }`}
          />
        </button>
      </div>
    </div>
  );
};

export default KpiFilterPanel;
