import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { MasterDataExportView } from "../../../features/configuration/views/MasterDataExport.view";
import { EmailCenterView } from "../../../features/configuration/views/EmailCenter.view";

vi.mock("../../../components/ui/DatePickerDialog", () => ({
  default: () => <div data-testid="date-picker-dialog">DATE-PICKER</div>,
}));

vi.mock("../../../features/configuration/components/SmtpConfigModal.container", () => ({
  default: () => <div data-testid="smtp-config-modal">SMTP-CONFIG-MODAL</div>,
}));

describe("Configuration SubViews Coverage (Tanda 5)", () => {
  it("renders MasterDataExportView wrapped with canonical Container", () => {
    const handleExport = vi.fn();
    render(
      <MasterDataExportView
        startDate="2026-03-01"
        endDate="2026-03-31"
        isStartDatePickerOpen={false}
        isEndDatePickerOpen={false}
        exporting={false}
        todayStr="2026-03-15"
        setEndDate={vi.fn()}
        setIsStartDatePickerOpen={vi.fn()}
        setIsEndDatePickerOpen={vi.fn()}
        handleStartDateChange={vi.fn()}
        handleExport={handleExport}
      />,
    );

    expect(screen.getByTestId("page-container")).toBeInTheDocument();
    expect(screen.getByText("Módulo de Exportación")).toBeInTheDocument();
    expect(screen.getByText("Exportación CSV / XML")).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha de Inicio")).toHaveAttribute("id", "export-start-date");
    expect(screen.getByLabelText("Fecha de Término")).toHaveAttribute("id", "export-end-date");

    const csvButton = screen.getByRole("button", { name: /Planilla Operativa \(CSV\)/i });
    fireEvent.click(csvButton);
    expect(handleExport).toHaveBeenCalledWith("csv");
  });

  it("renders EmailCenterView wrapped with canonical Container", () => {
    const setIsConfigModalOpen = vi.fn();
    render(
      <EmailCenterView
        emailRecipientsList={["admin@portal.test"]}
        isEmailListLoading={false}
        status={{ loading: false, success: true, message: "OK" }}
        manualEmail={{ to: "test@example.com", subject: "Prueba", message: "Mensaje" }}
        isSending={false}
        isConfigModalOpen={false}
        rules={
          {
            autoCloseShift: { enabled: true, recipient: "admin@portal.test" },
            latenessOver15: { enabled: true, recipient: "admin@portal.test" },
            latenessOver60: { enabled: false, recipient: "admin@portal.test" },
          } as never
        }
        isLoadingRules={false}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        setIsConfigModalOpen={setIsConfigModalOpen}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "app-form-email",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "app-form-email",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
      />,
    );

    expect(screen.getByTestId("page-container")).toBeInTheDocument();
    // La verificación es automática: sin botón Verificar manual y con un
    // único acceso a Configurar SMTP junto al estado.
    expect(screen.queryByRole("button", { name: /Verificar/i })).not.toBeInTheDocument();
    expect(screen.getByText("SERVICIO NOMINAL")).toBeInTheDocument();

    const smtpButton = screen.getByRole("button", { name: /Configurar SMTP/i });
    fireEvent.click(smtpButton);
    expect(setIsConfigModalOpen).toHaveBeenCalledWith(true);
  });
});
