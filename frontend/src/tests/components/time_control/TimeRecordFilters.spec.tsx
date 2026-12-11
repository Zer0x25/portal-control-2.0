import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import TimeRecordFilters from "../../../features/time-control/components/TimeRecordFilters";
import { useClockingEmployeeOptionsQuery } from "../../../hooks/queries/useEmployeesQuery";
import { useTimeRecordsQuery } from "../../../hooks/queries/useTimeRecordsQuery";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { QuickFilterMode } from "../../../features/time-control/hooks/useTimeRecordFilters";
import { DailyTimeRecord } from "../../../types";
import type { ClockingEmployeeOption } from "../../../services/employeeService";

// Mock hooks
vi.mock("../../../hooks/queries/useEmployeesQuery", () => ({
  useClockingEmployeeOptionsQuery: vi.fn(),
}));
vi.mock("../../../hooks/queries/useTimeRecordsQuery", () => ({
  useTimeRecordsQuery: vi.fn(),
}));
vi.mock("../../../hooks/useMediaQuery");

// Mock UI components
vi.mock("../../../components/ui/Button", () => ({
  default: ({
    children,
    onClick,
    disabled,
    title,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    title?: string;
  }) => (
    <button onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  ),
}));

vi.mock("../../../components/ui/Input", () => ({
  default: ({
    label,
    value,
    onChange,
    type,
  }: {
    label: string;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    type: string;
  }) => (
    <div>
      <label htmlFor={label}>{label}</label>
      <input id={label} type={type} value={value} onChange={onChange} />
    </div>
  ),
}));

describe("TimeRecordFilters Component", () => {
  const mockOnClientFilterChange = vi.fn();
  const mockOnDateFilterChange = vi.fn();
  const mockOnQuickFilterClick = vi.fn();
  const mockOnApplyCustomFilters = vi.fn();
  const mockOnClearFilters = vi.fn();

  const mockEmployees: ClockingEmployeeOption[] = [
    {
      id: "1",
      name: "Juan",
      position: "Operador",
      area: "Area 1",
      workdayType: "Full Time",
      status: "Activo",
    },
    {
      id: "2",
      name: "Maria",
      position: "Operador",
      area: "Area 2",
      workdayType: "Part Time",
      status: "Activo",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useClockingEmployeeOptionsQuery).mockReturnValue({
      data: mockEmployees,
    } as ReturnType<typeof useClockingEmployeeOptionsQuery>);
    vi.mocked(useTimeRecordsQuery).mockReturnValue({
      data: { pages: [{ data: [{ employeeId: "1", status: "Completado" } as DailyTimeRecord] }] },
      isLoading: false,
    } as ReturnType<typeof useTimeRecordsQuery>);
    vi.mocked(useMediaQuery).mockReturnValue(false); // Desktop by default
  });

  const defaultProps = {
    clientFilters: {
      name: "",
      area: "",
      workdayType: "",
      phase: "",
      absenceKind: "",
      reviewReason: "",
    },
    dateFilters: { desde: "2026-02-01", hasta: "2026-02-17", is24h: false },
    onClientFilterChange: mockOnClientFilterChange,
    onDateFilterChange: mockOnDateFilterChange,
    onQuickFilterClick: mockOnQuickFilterClick,
    onApplyCustomFilters: mockOnApplyCustomFilters,
    onClearFilters: mockOnClearFilters,
    isApplyButtonEnabled: true,
    periodDisplayText: "Febrero 2026",
    activeQuickFilter: null as QuickFilterMode,
  };

  it("should render filter controls correctly", () => {
    render(<TimeRecordFilters {...defaultProps} />);

    expect(useTimeRecordsQuery).toHaveBeenCalledWith({
      pageSize: 50,
      allowCache: false,
      filters: {},
      enabled: true,
    });
    expect(screen.getByRole("combobox", { name: /Tipo Jornada/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Área Operativa/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Fase/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Tipo de ausencia/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Motivo de revisión/i })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /Estado/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: /Fase/i }), {
      target: { value: "AnomaliaManual" },
    });
    expect(mockOnClientFilterChange).toHaveBeenCalledWith({ phase: "AnomaliaManual" });
    fireEvent.change(screen.getByRole("combobox", { name: /Motivo de revisión/i }), {
      target: { value: "BREAK_INCOMPLETE" },
    });
    expect(mockOnClientFilterChange).toHaveBeenCalledWith({ reviewReason: "BREAK_INCOMPLETE" });
    expect(screen.getByLabelText(/Desde/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Hasta/i)).toBeInTheDocument();
  });

  it("loads later pages and includes historical categories beyond the first 50 records", () => {
    const fetchNextPage = vi.fn();
    vi.mocked(useTimeRecordsQuery).mockReturnValue({
      data: {
        pages: [
          {
            data: Array.from({ length: 50 }, () => ({
              employeeArea: "Área inicial",
              employeeWorkdayType: "Inicial",
            })),
          },
          { data: [{ employeeArea: "Área histórica", employeeWorkdayType: "Histórica" }] },
        ],
      },
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage,
    } as unknown as ReturnType<typeof useTimeRecordsQuery>);
    render(<TimeRecordFilters {...defaultProps} />);
    expect(fetchNextPage).toHaveBeenCalledOnce();
    expect(screen.getByRole("option", { name: "Área histórica" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Histórica" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: /Área Operativa/i }), {
      target: { value: "Área histórica" },
    });
    expect(mockOnClientFilterChange).toHaveBeenCalledWith({ area: "Área histórica" });
  });

  it("should call onClientFilterChange when changing workday type", () => {
    render(<TimeRecordFilters {...defaultProps} />);
    const select = screen.getByRole("combobox", { name: /Tipo Jornada/i });

    fireEvent.change(select, { target: { value: "Full Time" } });
    expect(mockOnClientFilterChange).toHaveBeenCalledWith({ workdayType: "Full Time" });
  });

  it("should call onQuickFilterClick when clicking a quick filter", () => {
    render(<TimeRecordFilters {...defaultProps} />);
    const weekBtn = screen.getByText("7d");

    fireEvent.click(weekBtn);
    expect(mockOnQuickFilterClick).toHaveBeenCalledWith("week");
  });

  it("should call onApplyCustomFilters when clicking Aplicar", () => {
    render(<TimeRecordFilters {...defaultProps} />);
    const applyBtn = screen.getByText(/Aplicar/i);

    fireEvent.click(applyBtn);
    expect(mockOnApplyCustomFilters).toHaveBeenCalled();
  });

  it("should call onClearFilters when clicking Limpiar", () => {
    render(<TimeRecordFilters {...defaultProps} />);
    const clearBtn = screen.getByTitle(/Limpiar Filtros/i);

    fireEvent.click(clearBtn);
    expect(mockOnClearFilters).toHaveBeenCalled();
  });

  it("should show/hide filters in mobile view", () => {
    vi.mocked(useMediaQuery).mockReturnValue(true); // Mobile
    render(<TimeRecordFilters {...defaultProps} />);

    expect(useTimeRecordsQuery).toHaveBeenLastCalledWith({
      pageSize: 50,
      allowCache: false,
      filters: {},
      enabled: false,
    });
    const toggleBtn = screen.getByText(/Mostrar Filtros/i);
    fireEvent.click(toggleBtn);

    expect(screen.getByText(/Ocultar Filtros/i)).toBeInTheDocument();
    expect(useTimeRecordsQuery).toHaveBeenLastCalledWith({
      pageSize: 50,
      allowCache: false,
      filters: {},
      enabled: true,
    });
  });
});
