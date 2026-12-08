import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import KpiFilterPanel from "../../../features/supervisor-dashboard/components/KpiFilterPanel";

// 31 de marzo de 2026 a mediodia UTC (09:00 en Chile): el dia 31 es el caso
// en que decrementar el mes sin ajustar el dia desborda al mes siguiente.
const businessNow = new Date("2026-03-31T12:00:00Z");

vi.mock("../../../hooks/useBusinessNow", () => ({
  useBusinessNow: () => businessNow,
  getBusinessNow: () => businessNow,
}));

vi.mock("../../../hooks/useEmployees", () => ({
  useEmployees: () => ({ activeEmployees: [], isLoadingEmployees: false }),
}));

describe("KpiFilterPanel navegación mensual con día 31", () => {
  it("«Mes anterior» retrocede a febrero y emite el mes completo", async () => {
    const user = userEvent.setup();
    const onFiltersChange = vi.fn();
    render(<KpiFilterPanel onFiltersChange={onFiltersChange} />);

    expect(screen.getByText(/marzo 2026/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mes anterior" }));
    expect(screen.getByText(/febrero 2026/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /calcular métricas/i }));
    expect(onFiltersChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ startDate: "2026-02-01", endDate: "2026-02-28" }),
    );
  });
});
