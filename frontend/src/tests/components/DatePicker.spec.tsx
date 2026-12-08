import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DatePickerCalendar, default as DatePicker } from "../../components/ui/DatePicker";
import DatePickerDialog from "../../components/ui/DatePickerDialog";
import CinematicModal from "../../components/ui/CinematicModal";
import { useState } from "react";

/**
 * Spec 031 T11 (AC7): unico date picker componible y accesible por teclado.
 */

const SELECTED = new Date(2026, 9, 20, 12, 0, 0); // 20-10-2026

function renderCalendar(props: Partial<React.ComponentProps<typeof DatePickerCalendar>> = {}) {
  const onSelect = vi.fn();
  render(
    <DatePickerCalendar
      selectedDate={SELECTED}
      onSelect={onSelect}
      initialMonth={SELECTED}
      {...props}
    />,
  );
  return { onSelect };
}

describe("DatePickerCalendar (spec 031 AC7)", () => {
  it("expone una grilla accesible con celdas y encabezados de columna", () => {
    renderCalendar();
    expect(screen.getByRole("grid")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "LU",
      "MA",
      "MI",
      "JU",
      "VI",
      "SÁ",
      "DO",
    ]);
    expect(screen.getAllByRole("gridcell").length).toBeGreaterThan(27);
  });

  it("la semana empieza en lunes (weekStartsOn: 1)", () => {
    renderCalendar();
    const firstRow = screen.getAllByRole("row")[1];
    const firstCell = firstRow.querySelector("[data-date]");
    expect(firstCell?.getAttribute("data-date")).toBe("2026-09-28");
  });

  it.each([
    [2026, 10, 42, "2026-10-26", "2026-12-06"],
    [2021, 1, 28, "2021-02-01", "2021-02-28"],
    [2026, 8, 35, "2026-08-31", "2026-10-04"],
  ])("muestra semanas completas para %i-%i", (year, month, count, first, last) => {
    const date = new Date(year, month, 15, 12);
    renderCalendar({ selectedDate: date, initialMonth: date });
    const cells = screen.getAllByRole("gridcell");
    expect(cells).toHaveLength(count);
    expect(cells[0].querySelector("[data-date]")).toHaveAttribute("data-date", first);
    expect(cells.at(-1)?.querySelector("[data-date]")).toHaveAttribute("data-date", last);
    for (const row of screen.getAllByRole("row").slice(1)) {
      expect(row.querySelectorAll('[role="gridcell"]')).toHaveLength(7);
    }
  });

  it("navega con flechas y mueve el foco al dia siguiente", async () => {
    renderCalendar();
    const current = document.querySelector<HTMLElement>('[data-date="2026-10-20"]');
    expect(current).not.toBeNull();
    current?.focus();

    fireEvent.keyDown(screen.getByRole("grid"), { key: "ArrowRight" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-21"),
    );

    fireEvent.keyDown(screen.getByRole("grid"), { key: "ArrowDown" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-28"),
    );

    fireEvent.keyDown(screen.getByRole("grid"), { key: "ArrowLeft" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-27"),
    );

    fireEvent.keyDown(screen.getByRole("grid"), { key: "ArrowUp" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-20"),
    );
  });

  it("Home/End saltan al inicio y fin de semana", async () => {
    renderCalendar();
    document.querySelector<HTMLElement>('[data-date="2026-10-20"]')?.focus();

    fireEvent.keyDown(screen.getByRole("grid"), { key: "End" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-25"),
    );

    fireEvent.keyDown(screen.getByRole("grid"), { key: "Home" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-19"),
    );
  });

  it("PageUp/PageDown cambian de mes", async () => {
    renderCalendar();
    document.querySelector<HTMLElement>('[data-date="2026-10-20"]')?.focus();

    fireEvent.keyDown(screen.getByRole("grid"), { key: "PageDown" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-11-20"),
    );

    fireEvent.keyDown(screen.getByRole("grid"), { key: "PageUp" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-date")).toBe("2026-10-20"),
    );
  });

  it("selecciona un dia con el raton y emite YYYY-MM-DD", () => {
    const { onSelect } = renderCalendar();
    fireEvent.click(document.querySelector<HTMLElement>('[data-date="2026-10-15"]')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    const emitted = onSelect.mock.calls[0][0] as Date;
    expect(emitted.getFullYear()).toBe(2026);
    expect(emitted.getMonth()).toBe(9);
    expect(emitted.getDate()).toBe(15);
  });

  it("deshabilita fechas fuera de rango e incluye ambos días límite", () => {
    const { onSelect } = renderCalendar({
      minDate: new Date(2026, 9, 15, 12),
      maxDate: new Date(2026, 9, 22, 12),
    });
    const day = (date: string) => document.querySelector<HTMLElement>(`[data-date="${date}"]`)!;
    expect(day("2026-10-14")).toBeDisabled();
    expect(day("2026-10-15")).toBeEnabled();
    expect(day("2026-10-22")).toBeEnabled();
    expect(day("2026-10-23")).toBeDisabled();
    fireEvent.click(day("2026-10-14"));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(day("2026-10-15"));
    fireEvent.click(day("2026-10-22"));
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("mantiene un día accesible por Tab tras cambiar el mes", async () => {
    renderCalendar();
    fireEvent.click(screen.getByRole("button", { name: "Mes siguiente" }));
    const entry = screen.getByRole("grid").querySelector<HTMLElement>('[data-date][tabindex="0"]');
    expect(entry).toHaveAttribute("data-date", "2026-11-01");
    entry?.focus();
    fireEvent.keyDown(entry!, { key: "ArrowRight" });
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-date", "2026-11-02"));
  });
});

describe("DatePicker componible (spec 031 AC7)", () => {
  it("abre el panel, expone el calendario y emite el valor", () => {
    const onChange = vi.fn();
    render(<DatePicker id="fecha" label="Fecha" value="" onChange={onChange} />);

    const trigger = screen.getByRole("button", { name: /^Fecha$/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("grid")).toBeInTheDocument();

    const now = new Date();
    const expectedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-15`;
    const dateButton = document.querySelector<HTMLElement>(`[data-date="${expectedDate}"]`);
    expect(dateButton).not.toBeNull();

    fireEvent.click(dateButton!);
    expect(onChange).toHaveBeenCalledWith(expectedDate);
  });

  it("Escape cierra el panel y devuelve el foco al disparador", () => {
    render(<DatePicker id="fecha" label="Fecha" value="" onChange={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: /^Fecha$/i });
    fireEvent.click(trigger);
    expect(screen.getByRole("grid")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("grid")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("DatePickerDialog (spec 031 AC7)", () => {
  it("impide aplicar una fecha inicial o el día de hoy fuera de los límites", () => {
    const onSelect = vi.fn();
    render(
      <DatePickerDialog
        isOpen
        onClose={vi.fn()}
        onSelect={onSelect}
        initialDate="2000-01-01"
        minDate="2999-01-01"
      />,
    );
    expect(screen.getByRole("button", { name: "Hoy" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeDisabled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("descarta una selección sin aplicar al volver a abrir", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <DatePickerDialog isOpen onClose={vi.fn()} onSelect={onSelect} initialDate="2026-10-20" />,
    );
    fireEvent.click(document.querySelector<HTMLElement>('[data-date="2026-10-15"]')!);
    rerender(
      <DatePickerDialog
        isOpen={false}
        onClose={vi.fn()}
        onSelect={onSelect}
        initialDate="2026-10-20"
      />,
    );
    rerender(
      <DatePickerDialog isOpen onClose={vi.fn()} onSelect={onSelect} initialDate="2026-10-20" />,
    );
    fireEvent.click(screen.getByRole("button", { name: /aplicar/i }));
    expect(onSelect).toHaveBeenCalledWith("2026-10-20");
  });

  it("aísla el diálogo padre y devuelve el foco al cerrar el calendario", () => {
    function NestedDialogs() {
      const [open, setOpen] = useState(false);
      return (
        <CinematicModal isOpen onClose={vi.fn()} title="Historial">
          <button onClick={() => setOpen(true)}>Filtrar fecha</button>
          <DatePickerDialog isOpen={open} onClose={() => setOpen(false)} onSelect={vi.fn()} />
        </CinematicModal>
      );
    }

    render(<NestedDialogs />);
    const trigger = screen.getByRole("button", { name: "Filtrar fecha" });
    trigger.focus();
    fireEvent.click(trigger);
    const calendar = screen.getByRole("dialog", { name: /seleccionar fecha/i });
    const parent = screen.getByRole("dialog", { name: "Historial" });
    // Apilado visual: el picker comparte la capa del padre (z-50) y su portal
    // va despues en el DOM, por lo que pinta encima y no detras del modal.
    expect(calendar.parentElement?.className).toContain("z-50");
    expect(calendar.parentElement?.className).not.toContain("z-40");
    expect(parent.parentElement?.className).toContain("z-50");
    const bodyChildren = Array.from(document.body.children);
    expect(bodyChildren.indexOf(calendar.parentElement!)).toBeGreaterThan(
      bodyChildren.indexOf(parent.parentElement!),
    );
    expect(calendar).toHaveFocus();
    expect(trigger.closest("[inert]")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /seleccionar fecha/i })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Historial" })).toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("reutiliza la grilla accesible y confirma la fecha", () => {
    const onSelect = vi.fn();
    render(
      <DatePickerDialog isOpen onClose={vi.fn()} onSelect={onSelect} initialDate="2026-10-20" />,
    );

    expect(screen.getByRole("grid")).toBeInTheDocument();
    fireEvent.click(document.querySelector<HTMLElement>('[data-date="2026-10-15"]')!);
    fireEvent.click(screen.getByRole("button", { name: /aplicar/i }));
    expect(onSelect).toHaveBeenCalledWith("2026-10-15");
  });
});
