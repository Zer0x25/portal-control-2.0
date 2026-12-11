import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OperationalKpisPanel from "../../../features/supervisor-dashboard/components/analytics/OperationalKpisPanel";
import { useOperationalKpis } from "../../../features/supervisor-dashboard/hooks/useOperationalKpis";

vi.mock("../../../features/supervisor-dashboard/hooks/useOperationalKpis", () => ({
  useOperationalKpis: vi.fn(),
}));

const fixture = (over: Record<string, unknown> = {}) =>
  ({
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    startDate: "2026-11-12",
    endDate: "2026-12-11",
    data: {
      period: { startDate: "2026-11-12", endDate: "2026-12-11" },
      punchRejections: {
        total: 3,
        byReason: [
          { key: "ON_LEAVE", count: 2 },
          { key: "PUNCH_COOLDOWN", count: 1 },
        ],
      },
      longOpenShifts: {
        thresholdHours: 14,
        count: 1,
        examples: [
          {
            employeeId: "e1",
            employeeName: "Ana Prueba",
            date: "2026-12-09",
            entrada: "2026-12-09T08:00:00.000Z",
            openHours: 52.5,
          },
        ],
      },
      multiTramoDays: {
        count: 1,
        examples: [
          { employeeId: "e1", employeeName: "Ana Prueba", date: "2026-12-10", records: 2 },
        ],
      },
      absencesByKind: [{ key: "Vacaciones", count: 4 }],
      reviewReasons: [{ key: "BREAK_INCOMPLETE", count: 5 }],
    },
    ...over,
  }) as unknown as ReturnType<typeof useOperationalKpis>;

describe("OperationalKpisPanel (spec 147)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useOperationalKpis).mockImplementation(
      () => fixture() as ReturnType<typeof useOperationalKpis>,
    );
  });

  it("muestra los cinco indicadores del período (30 días por defecto)", () => {
    render(<OperationalKpisPanel />);

    expect(useOperationalKpis).toHaveBeenCalledWith(29);
    expect(screen.getByText("Rechazos de marcación")).toBeInTheDocument();
    expect(screen.getByText("Licencia, vacaciones o permiso vigente")).toBeInTheDocument();
    expect(screen.getByText("Doble marcación muy rápida")).toBeInTheDocument();
    expect(screen.getByText("Abiertas > 14 h")).toBeInTheDocument();
    expect(screen.getByText("Ana Prueba · 2026-12-09")).toBeInTheDocument();
    expect(screen.getByText("52.5 h")).toBeInTheDocument();
    expect(screen.getByText("Días multi-tramo")).toBeInTheDocument();
    expect(screen.getByText("2 registros")).toBeInTheDocument();
    expect(screen.getByText("Ausencias por tipo")).toBeInTheDocument();
    expect(screen.getByText("Motivos de revisión")).toBeInTheDocument();
    expect(screen.getByText("Colación incompleta")).toBeInTheDocument();
  });

  it("cambia el rango a 7 días al presionar el botón", () => {
    render(<OperationalKpisPanel />);
    fireEvent.click(screen.getByRole("button", { name: "7 días" }));
    expect(useOperationalKpis).toHaveBeenLastCalledWith(6);
  });

  it("muestra error con reintento si la query falla", async () => {
    vi.mocked(useOperationalKpis).mockImplementation(
      () =>
        fixture({
          isError: true,
          data: undefined,
        }) as ReturnType<typeof useOperationalKpis>,
    );
    render(<OperationalKpisPanel />);
    expect(await screen.findByText("Error de carga")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
