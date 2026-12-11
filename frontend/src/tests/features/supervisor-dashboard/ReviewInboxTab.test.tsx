import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReviewInboxTab from "../../../features/supervisor-dashboard/components/ReviewInboxTab";
import { useTimeRecordsQuery } from "../../../hooks/queries/useTimeRecordsQuery";

const { mockNavigate, mockResolve } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockResolve: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("react-router", () => ({ useNavigate: () => mockNavigate }));
vi.mock("../../../hooks/useBusinessNow", () => ({
  useBusinessNow: () => new Date("2026-12-11T12:00:00.000Z"),
}));
vi.mock("../../../hooks/queries/useTimeRecordsQuery", () => ({
  useTimeRecordsQuery: vi.fn(),
  useTimeRecordMutations: () => ({
    resolveAnomalyMutation: { mutateAsync: mockResolve, isPending: false },
  }),
}));
vi.mock("../../../features/time-control/components/AnomalyResolutionModal", () => ({
  default: ({
    record,
    onEdit,
    onResolve,
    onClose,
  }: {
    record: { id: string; employeeName: string } | null;
    onEdit: (record: never) => void;
    onResolve: (id: string, resolution: string) => void;
    onClose: () => void;
  }) =>
    record ? (
      <div data-testid="review-resolution-modal">
        <span>{record.employeeName}</span>
        <button type="button" onClick={() => onResolve(record.id, "ABSENCE_MARK")}>
          Marcar como Ausente
        </button>
        <button
          type="button"
          onClick={() => {
            onEdit(record as never);
            onClose();
          }}
        >
          Editar Registro Manualmente
        </button>
      </div>
    ) : null,
}));

const baseRecord = {
  employeeId: "e1",
  employeeName: "Ana Prueba",
  employeePosition: "Operador",
  employeeArea: "Norte",
  employeeWorkdayType: "Normal",
  date: "2026-12-10",
  status: "AnomaliaManual",
  phase: "AnomaliaManual",
  absenceKind: null,
  reviewReason: null,
  entrada: "2026-12-10T08:00:00.000Z",
  salida: null,
};

const mockQueryResult = (over: Record<string, unknown> = {}) =>
  ({
    isLoading: false,
    isError: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    hasNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
    data: {
      pages: [
        {
          total: 3,
          page: 1,
          totalPages: 1,
          data: [
            { ...baseRecord, id: "break-1", reviewReason: "BREAK_INCOMPLETE" },
            {
              ...baseRecord,
              id: "MISSING-e1-2026-12-09",
              date: "2026-12-09",
              phase: null,
              status: "Ausente",
              entrada: null,
            },
            { ...baseRecord, id: "manual-1", employeeName: "Luis Soto" },
          ],
        },
      ],
    },
    ...over,
  }) as unknown as ReturnType<typeof useTimeRecordsQuery>;

describe("ReviewInboxTab (spec 146)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolve.mockResolvedValue(undefined);
    vi.mocked(useTimeRecordsQuery).mockImplementation(
      () => mockQueryResult() as ReturnType<typeof useTimeRecordsQuery>,
    );
  });

  it("agrupa físicas y virtuales por motivo con conteos y pide showAnomalies", async () => {
    render(<ReviewInboxTab />);

    expect(useTimeRecordsQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: expect.objectContaining({ showAnomalies: true, hasta: "2026-12-11" }),
      }),
    );
    expect(await screen.findByText("Colación incompleta")).toBeInTheDocument();
    expect(screen.getByText("Sin marcaje")).toBeInTheDocument();
    expect(screen.getByText("Anomalía manual")).toBeInTheDocument();
    expect(screen.getByText(/3 registro\(s\) por resolver/)).toBeInTheDocument();
  });

  it("abre el modal de resolución existente y resuelve de a una", async () => {
    render(<ReviewInboxTab />);

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Resolver anomalía de Ana Prueba del 2026-12-10",
      }),
    );
    expect(await screen.findByTestId("review-resolution-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Marcar como Ausente" }));

    await waitFor(() =>
      expect(mockResolve).toHaveBeenCalledWith({ id: "break-1", resolution: "ABSENCE_MARK" }),
    );
  });

  it("editar manualmente navega a control horario con el día y show=anomalies", async () => {
    render(<ReviewInboxTab />);

    fireEvent.click(await screen.findByRole("button", { name: /Resolver anomalía de Luis Soto/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar Registro Manualmente" }));

    expect(mockNavigate).toHaveBeenCalledWith(
      "/time-control?startDate=2026-12-10&endDate=2026-12-10&show=anomalies",
    );
  });

  it("muestra estado vacío cuando no hay anomalías en el período", async () => {
    vi.mocked(useTimeRecordsQuery).mockImplementation(
      () =>
        mockQueryResult({
          data: { pages: [{ total: 0, page: 1, totalPages: 1, data: [] }] },
        }) as ReturnType<typeof useTimeRecordsQuery>,
    );
    render(<ReviewInboxTab />);
    expect(await screen.findByText("Sin anomalías")).toBeInTheDocument();
  });
});
