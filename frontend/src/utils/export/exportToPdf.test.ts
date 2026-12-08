import { afterEach, describe, expect, it, vi } from "vitest";
import { exportCalendarToPDF, exportShiftReportToPDF } from "./exportToPdf";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("calendar print", () => {
  it("reports when the browser blocks the print window", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    vi.spyOn(window, "alert").mockImplementation(() => {});
    expect(exportCalendarToPDF("Turnos", "marzo", "", [], [], () => "")).toBe(false);
  });
  it("escapes title, period, filters and headings", () => {
    const write = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({
      document: { open: vi.fn(), write, close: vi.fn() },
    } as unknown as Window);
    expect(exportCalendarToPDF("<title>", "<period>", '"filtro"', ["<día>"], [], () => "")).toBe(
      true,
    );
    const html = String(write.mock.calls[0][0]);
    expect(html).toContain("&lt;title&gt;");
    expect(html).toContain("&lt;period&gt;");
    expect(html).toContain("&quot;filtro&quot;");
    expect(html).toContain("&lt;día&gt;");
  });
  it("prints entry type and arrival mode for visit and provider entries", () => {
    const write = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({
      document: { open: vi.fn(), write, close: vi.fn() },
    } as unknown as Window);
    expect(
      exportShiftReportToPDF(
        {
          folio: "001",
          date: "2026-12-08",
          shiftName: "Día",
          logEntries: [],
          supplierEntries: [
            {
              entryType: "visit",
              arrivalMode: "pedestrian",
              time: "09:15",
              company: "Consultora",
              driverName: "Ana",
              reason: "Reunión",
              licensePlate: "",
              paxCount: 1,
            },
            {
              entryType: "provider",
              arrivalMode: "vehicle",
              time: "10:00",
              company: "ACME",
              driverName: "Bruno",
              reason: "Entrega",
              licensePlate: "AB1234",
              paxCount: 2,
            },
          ],
        },
        "Responsable",
      ),
    ).toBe(true);
    const html = String(write.mock.calls[0][0]);
    expect(html).toContain("Ingresos de Proveedores y Visitas");
    expect(html).toContain('<span class="supplier-badge">Visita</span>');
    expect(html).toContain('<span class="supplier-badge">A pie</span>');
    expect(html).toContain('<span class="supplier-badge">Proveedor</span>');
    expect(html).toContain('<span class="supplier-badge">Automóvil</span>');
    expect(html).toContain("Patente: AB1234");
    // Solo la visita a pie carece de patente: no debe imprimirse una patente vacía.
    expect(html).not.toContain("Patente: </span>");
    expect(html).not.toContain("Patente: <");
  });
  it("prints legacy entries without classification badges", () => {
    const write = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({
      document: { open: vi.fn(), write, close: vi.fn() },
    } as unknown as Window);
    exportShiftReportToPDF(
      {
        folio: "002",
        date: "2026-12-08",
        shiftName: "Día",
        logEntries: [],
        supplierEntries: [
          {
            time: "08:00",
            company: "Legacy",
            driverName: "Carlos",
            reason: "Mantención",
            licensePlate: "AA-BB-11",
            paxCount: 1,
          },
        ],
      },
      "Responsable",
    );
    const html = String(write.mock.calls[0][0]);
    expect(html).not.toContain('<span class="supplier-badge">');
    expect(html).toContain("Patente: AA-BB-11");
  });
  it("marks only the local current calendar date, not the adjacent UTC anchor", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    const write = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({
      document: { open: vi.fn(), write, close: vi.fn() },
    } as unknown as Window);
    exportCalendarToPDF(
      "Turnos",
      "noviembre",
      "",
      [],
      [new Date("2026-11-16T00:00:00Z"), new Date("2026-11-17T00:00:00Z")],
      () => "",
    );
    const html = String(write.mock.calls[0][0]);
    expect(html).toMatch(/calendar-cell today[^]*?day-number">16<\/div>/);
    expect(html).toMatch(/calendar-cell "[^]*?day-number">17<\/div>/);
  });
});
