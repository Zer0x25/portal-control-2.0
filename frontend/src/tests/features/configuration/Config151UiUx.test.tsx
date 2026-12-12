import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEmailCenterController } from "../../../features/configuration/hooks/useEmailCenterController";
import { EmailCenterView } from "../../../features/configuration/views/EmailCenter.view";
import { ConfigurationContainer } from "../../../features/configuration/containers/Configuration.container";
import { useGlobalVariablesController } from "../../../features/configuration/hooks/useGlobalVariablesController";
import GlobalVariablesManagerView from "../../../features/configuration/views/GlobalVariablesManager.view";
import { useSmtpConfigController } from "../../../features/configuration/hooks/useSmtpConfigController";
import SmtpConfigModalView from "../../../features/configuration/components/SmtpConfigModal.view";
import { emailService } from "../../../services/emailService";
import { configService } from "../../../services/configService";
import { MemoryRouter } from "react-router";

const addToastMock = vi.fn();
const updateConfigMock = vi.fn();

vi.mock("../../../hooks/useToasts", () => ({
  useToasts: () => ({ addToast: addToastMock }),
}));

vi.mock("../../../hooks/useConfigMutations", () => ({
  useConfigMutations: () => ({ updateConfig: updateConfigMock, isPending: false }),
}));

vi.mock("../../../hooks/useEmployees", () => ({
  useEmployees: () => ({ employees: [] }),
}));

vi.mock("../../../hooks/useAuth", () => ({
  useAuth: () => ({ currentUser: { id: "u1", role: "Super_Administrador" } }),
}));

vi.mock("../../../services/authService", () => ({
  authService: {
    getToken: vi.fn(() => "token"),
    removeToken: vi.fn(),
  },
}));

vi.mock("../../../services/configService", () => ({
  configService: {
    get: vi.fn().mockResolvedValue([]),
    getPublicCompanyPolicy: vi.fn().mockResolvedValue(null),
    getPublicBrandLogo: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("../../../services/emailService", () => ({
  emailService: {
    verifyStatus: vi.fn(),
    getRules: vi.fn(),
    saveRules: vi.fn(),
    sendTestEmail: vi.fn(),
    getConfig: vi.fn(),
    saveConfig: vi.fn(),
    verifyConnection: vi.fn(),
  },
}));

vi.mock("../../../features/configuration/components/SmtpConfigModal.container", () => ({
  default: () => <div data-testid="smtp-config-modal">SMTP-CONFIG-MODAL</div>,
}));

vi.mock("../../../features/configuration/components/GlobalVariablesView", () => ({
  default: () => <div>GLOBALS-CONTENT</div>,
}));

vi.mock("../../../features/configuration/containers/EmailCenter.container", async () => {
  const React = await import("react");
  return {
    default: function EmailCenterMock({
      onRulesDirtyChange,
    }: {
      onRulesDirtyChange?: (dirty: boolean) => void;
    }) {
      React.useLayoutEffect(() => {
        onRulesDirtyChange?.(true);
        return () => onRulesDirtyChange?.(false);
      }, [onRulesDirtyChange]);
      return <div>EMAIL-CONTENT</div>;
    },
  };
});

vi.mock("../../../features/configuration/containers/ScheduledReports.container", () => ({
  default: () => <div>SCHEDULED-CONTENT</div>,
}));

vi.mock("../../../features/configuration/containers/MasterDataExport.container", () => ({
  default: () => <div>MASTERDATA-CONTENT</div>,
}));

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};

const emptyRules = {
  autoCloseShift: { enabled: false, recipient: "" },
  latenessOver15: { enabled: false, recipient: "" },
  latenessOver60: { enabled: false, recipient: "" },
};

describe("spec 151 AC1-AC5: EmailCenter estados honestos y reglas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(emailService.getRules).mockResolvedValue(emptyRules);
    vi.mocked(emailService.verifyStatus).mockResolvedValue({
      success: true,
      message: "OK",
      state: "ok",
    });
    vi.mocked(emailService.saveRules).mockResolvedValue({ success: true, message: "Guardado" });
  });

  it("AC1: sin configurar no es error rojo y el banner trae CTA de configuración", () => {
    render(
      <EmailCenterView
        emailRecipientsList={[]}
        isEmailListLoading={false}
        status={{
          loading: false,
          success: false,
          message: "Servicio de correo no configurado. Por favor, configure el servidor SMTP.",
          state: "unconfigured",
        }}
        manualEmail={{ to: "", subject: "", message: "" }}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        isSending={false}
        isConfigModalOpen={false}
        rules={emptyRules}
        isLoadingRules={false}
        rulesLoadError={null}
        setIsConfigModalOpen={vi.fn()}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "test-email-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "test-email-form",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
      />,
    );

    expect(screen.getByText("SIN CONFIGURAR")).toBeInTheDocument();
    expect(screen.queryByText("ERROR DE ENLACE")).not.toBeInTheDocument();
    // CTA dentro del banner cuando no hay configuración
    expect(screen.getAllByText(/Configurar/)).toBeTruthy();
  });

  it("AC2: el footer del composer no miente cuando el envío está bloqueado", () => {
    render(
      <EmailCenterView
        emailRecipientsList={[]}
        isEmailListLoading={false}
        status={{
          loading: false,
          success: false,
          message: "Servicio de correo no configurado.",
          state: "unconfigured",
        }}
        manualEmail={{ to: "", subject: "", message: "" }}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        isSending={false}
        isConfigModalOpen={false}
        rules={emptyRules}
        isLoadingRules={false}
        rulesLoadError={null}
        setIsConfigModalOpen={vi.fn()}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "test-email-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "test-email-form",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
      />,
    );

    expect(screen.queryByText(/LISTO PARA DESPACHAR|LISTO PARA ENVIAR/i)).not.toBeInTheDocument();
    expect(screen.getByText(/CONFIGURA EL SMTP PARA ENVIAR/i)).toBeInTheDocument();
    // Header y footer: ambas acciones de envío nacen deshabilitadas sin SMTP.
    screen.getAllByRole("button", { name: /^ENVIAR$/i }).forEach((button) => {
      expect(button).toBeDisabled();
    });
  });

  it("composer: con SMTP operativo hay botón ENVIAR en header y footer, ambos habilitados", () => {
    render(
      <EmailCenterView
        emailRecipientsList={["admin@empresa.cl"]}
        isEmailListLoading={false}
        status={{ loading: false, success: true, message: "OK", state: "ok" }}
        manualEmail={{ to: "", subject: "", message: "" }}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        isSending={false}
        isConfigModalOpen={false}
        rules={emptyRules}
        isLoadingRules={false}
        rulesLoadError={null}
        setIsConfigModalOpen={vi.fn()}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "test-email-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "test-email-form",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
      />,
    );

    const sendButtons = screen.getAllByRole("button", { name: /^ENVIAR$/i });
    expect(sendButtons).toHaveLength(2);
    sendButtons.forEach((button) => expect(button).toBeEnabled());
    // El del header enlaza al form (está fuera de él en el DOM).
    expect(sendButtons[0]).toHaveAttribute("form", "test-email-form");
    expect(screen.getByText(/Listo para enviar/i)).toBeInTheDocument();
    expect(screen.queryByText("DRAFT COMPOSER")).not.toBeInTheDocument();
  });

  it("AC3/AC4: activar una regla no auto-asigna destinatario, error inline y dirty reportado", async () => {
    const onRulesDirtyChange = vi.fn();
    const { result } = renderHook(() => useEmailCenterController({ onRulesDirtyChange }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoadingRules).toBe(false));
    expect(result.current.rulesDirty).toBe(false);

    act(() => {
      result.current.handleRuleChange("autoCloseShift", "enabled", true);
    });

    // Sin auto-asignación silenciosa (AC3)
    expect(result.current.rules.autoCloseShift.recipient).toBe("");
    expect(result.current.rulesDirty).toBe(true);
    expect(onRulesDirtyChange).toHaveBeenCalledWith(true);

    await act(async () => {
      await result.current.handleSaveRules();
    });

    expect(emailService.saveRules).not.toHaveBeenCalled();
    expect(result.current.ruleErrors.autoCloseShift).toBeTruthy();
  });

  it("AC4: guardar con éxito limpia el dirty", async () => {
    const { result } = renderHook(() => useEmailCenterController(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoadingRules).toBe(false));

    act(() => {
      result.current.handleRuleChange("autoCloseShift", "enabled", true);
      result.current.handleRuleChange("autoCloseShift", "recipient", "admin@empresa.cl");
    });
    expect(result.current.rulesDirty).toBe(true);

    await act(async () => {
      await result.current.handleSaveRules();
    });

    expect(emailService.saveRules).toHaveBeenCalledTimes(1);
    expect(result.current.rulesDirty).toBe(false);
  });

  it("AC5: con lista vacía la ayuda de destinatarios ofrece administrarlos", () => {
    const onManageRecipients = vi.fn();
    render(
      <EmailCenterView
        emailRecipientsList={[]}
        isEmailListLoading={false}
        status={{ loading: false, success: true, message: "OK", state: "ok" }}
        manualEmail={{ to: "", subject: "", message: "" }}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        isSending={false}
        isConfigModalOpen={false}
        rules={emptyRules}
        isLoadingRules={false}
        rulesLoadError={null}
        setIsConfigModalOpen={vi.fn()}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "test-email-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "test-email-form",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
        onManageRecipients={onManageRecipients}
      />,
    );

    fireEvent.click(screen.getByRole("link", { name: /Administrar destinatarios/i }));
    expect(onManageRecipients).toHaveBeenCalledTimes(1);
  });

  it("AC12: el toggle de regla es un switch compartido, no un checkbox artesanal", () => {
    render(
      <EmailCenterView
        emailRecipientsList={["admin@empresa.cl"]}
        isEmailListLoading={false}
        status={{ loading: false, success: true, message: "OK", state: "ok" }}
        manualEmail={{ to: "", subject: "", message: "" }}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        isSending={false}
        isConfigModalOpen={false}
        rules={emptyRules}
        isLoadingRules={false}
        rulesLoadError={null}
        setIsConfigModalOpen={vi.fn()}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "test-email-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "test-email-form",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("switch", { name: "Habilitar regla: Cierres Masivos de Turno" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: "Habilitar regla: Cierres Masivos de Turno" }),
    ).not.toBeInTheDocument();
  });

  it("AC4: cambiar de tab con reglas sin guardar pide confirmación; cancelar conserva la edición", async () => {
    render(
      <MemoryRouter initialEntries={["/configuration?tab=email"]}>
        <ConfigurationContainer />
      </MemoryRouter>,
    );

    expect(await screen.findByText("EMAIL-CONTENT")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Variables Globales"));
    expect(await screen.findByText("Cambios sin guardar")).toBeInTheDocument();
    expect(screen.getByText("EMAIL-CONTENT")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Seguir editando/i }));
    await waitFor(() => expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument());
    expect(screen.getByText("EMAIL-CONTENT")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Variables Globales"));
    fireEvent.click(await screen.findByRole("button", { name: /Descartar y cambiar/i }));
    expect(await screen.findByText("GLOBALS-CONTENT")).toBeInTheDocument();
  });
});

describe("afinamiento email: sin Verificar manual, un solo Configurar SMTP y Guardar legible", () => {
  const renderEmailCenter = (
    overrides: Partial<React.ComponentProps<typeof EmailCenterView>> = {},
  ) =>
    render(
      <EmailCenterView
        emailRecipientsList={["admin@empresa.cl"]}
        isEmailListLoading={false}
        status={{ loading: false, success: true, message: "OK", state: "ok" }}
        manualEmail={{ to: "", subject: "", message: "" }}
        getManualEmailError={vi.fn()}
        handleManualEmailChange={vi.fn()}
        isSending={false}
        isConfigModalOpen={false}
        rules={emptyRules}
        isLoadingRules={false}
        rulesLoadError={null}
        setIsConfigModalOpen={vi.fn()}
        handleRuleChange={vi.fn()}
        manualEmailFormProps={{
          id: "test-email-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "test-email-form",
        }}
        handleSaveRules={vi.fn()}
        handleCloseConfigModal={vi.fn()}
        {...overrides}
      />,
    );

  it("sin botón Verificar (la verificación es automática) y un único Configurar SMTP en estado ok", () => {
    const setIsConfigModalOpen = vi.fn();
    renderEmailCenter({ setIsConfigModalOpen });

    expect(screen.queryByRole("button", { name: /Verificar/i })).not.toBeInTheDocument();
    const smtpButtons = screen.getAllByRole("button", { name: /Configurar SMTP/i });
    expect(smtpButtons).toHaveLength(1);
    fireEvent.click(smtpButtons[0]);
    expect(setIsConfigModalOpen).toHaveBeenCalledWith(true);
  });

  it("sin configurar tampoco se duplica Configurar SMTP entre barra y banner", () => {
    renderEmailCenter({
      status: {
        loading: false,
        success: false,
        message: "Servicio de correo no configurado.",
        state: "unconfigured",
      },
    });

    expect(screen.queryByRole("button", { name: /Verificar/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Configurar SMTP/i })).toHaveLength(1);
  });

  it("Guardar sin cambios: sólido y legible aun deshabilitado, con hint de estado", () => {
    renderEmailCenter({ rulesDirty: false });

    const saveButton = screen.getByRole("button", { name: /Guardar Configuraciones de Alerta/i });
    expect(saveButton).toBeDisabled();
    // Nada de botón fantasma: fondo sólido con texto blanco, como ENVIAR.
    expect(saveButton.className).toContain("bg-(--sidebar-text-active)");
    expect(saveButton.className).toContain("text-white");
    expect(saveButton.className).not.toContain("disabled:opacity-40");
    expect(screen.getByText(/Sin cambios pendientes/i)).toBeInTheDocument();
  });

  it("Guardar con cambios: habilitado, sólido y con hint de cambios sin guardar", () => {
    renderEmailCenter({ rulesDirty: true });

    const saveButton = screen.getByRole("button", { name: /Guardar Configuraciones de Alerta/i });
    expect(saveButton).toBeEnabled();
    expect(saveButton.className).toContain("bg-(--sidebar-text-active)");
    expect(screen.getByText(/Tienes cambios sin guardar/i)).toBeInTheDocument();
  });
});

describe("spec 151 AC6-AC9: Variables Globales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateConfigMock.mockResolvedValue(undefined);
    vi.mocked(configService.get).mockImplementation(async (key: string) => {
      if (key === "area_list") return ["Logística", "Otros"];
      if (key === "workday_types") return ["Artículo 22", "Full-Time", "Part-Time"];
      if (key === "email_recipients") return [];
      if (key === "global_max_hours") return 44;
      return null;
    });
  });

  it("AC6: duplicado y correo inválido se reportan junto al campo, sin llamar updateConfig", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.areaList).toContain("Logística"));

    act(() => {
      result.current.setNewAreaName("logística");
    });
    await act(async () => {
      await result.current.handleAddArea();
    });
    expect(result.current.fieldErrors.area).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalled();

    act(() => {
      result.current.setNewEmailRecipient("no-es-un-correo");
    });
    await act(async () => {
      await result.current.handleAddEmailRecipient();
    });
    expect(result.current.fieldErrors.emailRecipient).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalled();

    act(() => {
      result.current.setMaxWeeklyHoursInputValue("999");
    });
    await act(async () => {
      await result.current.handleSaveGlobalMaxHours();
    });
    expect(result.current.fieldErrors.maxHours).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalled();
  });

  it("AC9: apagar Control Interno pide confirmación antes de persistir", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.handleToggleControlInterno(false);
    });
    expect(result.current.isControlInternoDisableConfirmOpen).toBe(true);
    expect(updateConfigMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleConfirmDisableControlInterno();
    });
    expect(updateConfigMock).toHaveBeenCalledWith({
      key: "is_control_interno_enabled",
      value: false,
    });
    expect(result.current.isControlInternoDisableConfirmOpen).toBe(false);
  });

  it("AC7/AC8: en carga no hay falso vacío; protegidos marcados y borrar siempre visible", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.areaList).toContain("Logística"));

    const { rerender } = render(<GlobalVariablesManagerView {...result.current} />);
    expect(screen.getAllByText("Protegido").length).toBeGreaterThan(0);
    expect(
      screen.getByLabelText("Otros: protegido del sistema, no se puede eliminar"),
    ).toBeInTheDocument();
    const deleteButton = screen.getByLabelText("Eliminar área Logística");
    expect(deleteButton.className).not.toContain("opacity-0");

    rerender(<GlobalVariablesManagerView {...result.current} isAreasLoading areaList={[]} />);
    expect(screen.queryByText("SIN DEPARTAMENTOS REGISTRADOS")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Cargando departamentos")).toBeInTheDocument();
  });

  it("AC6: Enter en el input de área envía el formulario y muestra el error inline", async () => {
    const Harness = () => {
      const controller = useGlobalVariablesController();
      return <GlobalVariablesManagerView {...controller} />;
    };

    render(<Harness />, { wrapper: createWrapper() });
    expect(await screen.findByText("Logística")).toBeInTheDocument();

    const input = screen.getByLabelText("NUEVO DEPTO/ÁREA");
    fireEvent.change(input, { target: { value: "logística" } });
    const form = input.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    expect(await screen.findByText("El área ya existe.")).toBeInTheDocument();
    expect(updateConfigMock).not.toHaveBeenCalled();
  });
});

describe("afinamiento variables: sin líneas vacías y botón Agregar legible", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateConfigMock.mockResolvedValue(undefined);
    vi.mocked(configService.get).mockImplementation(async (key: string) => {
      if (key === "area_list") return ["Logística", "Otros"];
      if (key === "workday_types") return ["Artículo 22", "Full-Time", "Part-Time"];
      if (key === "email_recipients") return [];
      if (key === "global_max_hours") return 44;
      return null;
    });
  });

  it("agregar con el campo vacío o solo espacios muestra error inline y no persiste", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.areaList).toContain("Logística"));

    // Vacío: antes pasaba porque requiredText solo recortaba espacios.
    await act(async () => {
      await result.current.handleAddArea();
    });
    expect(result.current.fieldErrors.area).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ key: "area_list" }),
    );

    act(() => {
      result.current.setNewWorkdayTypeName("   ");
    });
    await act(async () => {
      await result.current.handleAddWorkdayType();
    });
    expect(result.current.fieldErrors.workdayType).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ key: "workday_types" }),
    );
  });

  it("el botón de agregar es legible: texto Agregar, altura del campo e icono grande", async () => {
    const Harness = () => {
      const controller = useGlobalVariablesController();
      return <GlobalVariablesManagerView {...controller} />;
    };
    render(<Harness />, { wrapper: createWrapper() });
    expect(await screen.findByText("Logística")).toBeInTheDocument();

    const addArea = screen.getByRole("button", { name: "Agregar nuevo departamento o área" });
    expect(addArea.textContent).toContain("Agregar");
    expect(addArea.className).toContain("h-[52px]");
    expect(addArea.querySelector("svg")?.getAttribute("class")).toContain("w-7");

    const addType = screen.getByRole("button", {
      name: "Agregar nuevo protocolo o tipo de jornada",
    });
    expect(addType.textContent).toContain("Agregar");
    expect(addType.className).toContain("h-[52px]");
  });

  it("una línea vacía ya persistida en Departamentos sí se puede eliminar", async () => {
    vi.mocked(configService.get).mockImplementation(async (key: string) => {
      if (key === "area_list") return ["Logística", ""];
      if (key === "workday_types") return ["Artículo 22", "Full-Time", "Part-Time"];
      if (key === "email_recipients") return [];
      if (key === "global_max_hours") return 44;
      return null;
    });
    const Harness = () => {
      const controller = useGlobalVariablesController();
      return <GlobalVariablesManagerView {...controller} />;
    };
    render(<Harness />, { wrapper: createWrapper() });
    expect(await screen.findByText("Logística")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar área" }));
    expect(await screen.findByText("Eliminar Departamento")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar Área" }));
    await waitFor(() =>
      expect(updateConfigMock).toHaveBeenCalledWith({
        key: "area_list",
        value: ["Logística"],
      }),
    );
  });

  it("una línea vacía ya persistida en Protocolos sí se puede eliminar", async () => {
    vi.mocked(configService.get).mockImplementation(async (key: string) => {
      if (key === "area_list") return ["Logística", "Otros"];
      if (key === "workday_types") return ["Full-Time", ""];
      if (key === "email_recipients") return [];
      if (key === "global_max_hours") return 44;
      return null;
    });
    const Harness = () => {
      const controller = useGlobalVariablesController();
      return <GlobalVariablesManagerView {...controller} />;
    };
    render(<Harness />, { wrapper: createWrapper() });
    expect(await screen.findByText("Logística")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Eliminar protocolo" }));
    expect(await screen.findByText("Eliminar Tipo Contrato")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Eliminar Tipo/i }));
    await waitFor(() =>
      expect(updateConfigMock).toHaveBeenCalledWith({
        key: "workday_types",
        value: ["Full-Time"],
      }),
    );
  });

  it("Central de Alertas: el vacío lo bloquea la validación de correo y no persiste", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.areaList).toContain("Logística"));

    await act(async () => {
      await result.current.handleAddEmailRecipient();
    });
    expect(result.current.fieldErrors.emailRecipient).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ key: "email_recipients" }),
    );

    act(() => {
      result.current.setNewEmailRecipient("no-es-un-correo");
    });
    await act(async () => {
      await result.current.handleAddEmailRecipient();
    });
    expect(result.current.fieldErrors.emailRecipient).toBeTruthy();
    expect(updateConfigMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ key: "email_recipients" }),
    );
  });

  it("Central de Alertas: botón Agregar legible, igual que en Departamentos y Protocolos", async () => {
    const Harness = () => {
      const controller = useGlobalVariablesController();
      return <GlobalVariablesManagerView {...controller} />;
    };
    render(<Harness />, { wrapper: createWrapper() });
    expect(await screen.findByText("Logística")).toBeInTheDocument();

    const addEmail = screen.getByRole("button", { name: "Registrar nuevo receptor de correo" });
    expect(addEmail.textContent).toContain("Agregar");
    expect(addEmail.className).toContain("h-[52px]");
  });

  it("una línea vacía ya persistida en correos sí se puede eliminar", async () => {
    vi.mocked(configService.get).mockImplementation(async (key: string) => {
      if (key === "area_list") return ["Logística", "Otros"];
      if (key === "workday_types") return ["Artículo 22", "Full-Time", "Part-Time"];
      if (key === "email_recipients") return ["admin@empresa.cl", ""];
      if (key === "global_max_hours") return 44;
      return null;
    });
    const Harness = () => {
      const controller = useGlobalVariablesController();
      return <GlobalVariablesManagerView {...controller} />;
    };
    render(<Harness />, { wrapper: createWrapper() });
    expect(await screen.findByText("Logística")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Eliminar receptor" }));
    expect(await screen.findByText("Eliminar Notificación")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar Retiro/i }));
    await waitFor(() =>
      expect(updateConfigMock).toHaveBeenCalledWith({
        key: "email_recipients",
        value: ["admin@empresa.cl"],
      }),
    );
  });
});

describe("spec 151 AC10-AC12: modal SMTP", () => {
  const storedConfig = {
    activeProfileIndex: 0,
    profiles: [
      {
        host: "smtp.empresa.cl",
        port: 587,
        secure: false,
        user: "notificaciones@empresa.cl",
        pass: "secret",
        fromName: "Portal",
        fromEmail: "notificaciones@empresa.cl",
      },
      {
        host: "",
        port: 587,
        secure: false,
        user: "",
        pass: "",
        fromName: "Portal Control Interno",
        fromEmail: "",
      },
      {
        host: "",
        port: 587,
        secure: false,
        user: "",
        pass: "",
        fromName: "Portal Control Interno",
        fromEmail: "",
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(emailService.getConfig).mockResolvedValue(storedConfig);
  });

  it("AC11: cerrar con cambios sin guardar pide descarte; cancelar conserva la edición", async () => {
    const onClose = vi.fn();
    const { result } = renderHook(() => useSmtpConfigController({ isOpen: true, onClose }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isDirty).toBe(false);

    act(() => {
      result.current.handleFieldChange("host", "smtp.otra.cl");
    });
    expect(result.current.isDirty).toBe(true);

    act(() => {
      result.current.requestClose();
    });
    expect(result.current.isDiscardConfirmOpen).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      result.current.cancelDiscardClose();
    });
    expect(result.current.isDiscardConfirmOpen).toBe(false);
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      result.current.requestClose();
      result.current.confirmDiscardClose();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("AC11: marcar principal avisa que se aplica al guardar, no que ya persistió", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.selectSlot(1);
      result.current.handleSetActive();
    });

    expect(addToastMock).toHaveBeenCalledWith(expect.stringContaining("al guardar"), "info");
  });

  it("AC10/AC12: un solo scroll, footer presente y toggle SSL como switch compartido", () => {
    render(
      <SmtpConfigModalView
        isOpen={true}
        onClose={vi.fn()}
        values={{
          host: "smtp.empresa.cl",
          port: 587,
          secure: false,
          user: "notificaciones@empresa.cl",
          pass: "secret",
          fromName: "Portal",
          fromEmail: "notificaciones@empresa.cl",
        }}
        getError={vi.fn()}
        handleFieldChange={vi.fn()}
        applyPreset={vi.fn()}
        handleTestConnection={vi.fn()}
        handleSetActive={vi.fn()}
        selectSlot={vi.fn()}
        currentSlot={0}
        activeProfileIndex={0}
        isLoading={false}
        isVerifying={false}
        isSubmitting={false}
        formProps={{
          id: "smtp-form",
          noValidate: true,
          onSubmit: vi.fn(),
          "data-app-form": "smtp-form",
        }}
      />,
    );

    const dialog = screen.getByRole("dialog");
    // Un único contenedor con scroll vertical dentro del modal.
    expect(dialog.querySelectorAll(".overflow-y-auto").length).toBe(1);
    expect(screen.getByRole("button", { name: /Guardar Todo/i })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /SSL\/TLS implícito/i })).toBeInTheDocument();
    expect(screen.queryByText(/Bóveda de Configuración/)).not.toBeInTheDocument();
  });
});

describe("afinamiento variables: Reglamento junto a Modularidad y Marca/Logo compacta", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateConfigMock.mockResolvedValue(undefined);
    vi.mocked(configService.get).mockImplementation(async (key: string) => {
      if (key === "area_list") return ["Logística", "Otros"];
      if (key === "workday_types") return ["Artículo 22", "Full-Time", "Part-Time"];
      if (key === "email_recipients") return [];
      if (key === "global_max_hours") return 44;
      return null;
    });
  });

  it("Reglamento ocupa la columna vecina de Modularidad (sin span completo) y ambas igualan altura", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.areaList).toContain("Logística"));

    render(<GlobalVariablesManagerView {...result.current} />);

    const modularidad = screen.getByRole("heading", { name: "Modularidad" }).closest("section");
    const reglamento = screen
      .getByRole("heading", { name: "Reglamento Empresarial" })
      .closest("section");
    expect(modularidad).not.toBeNull();
    expect(reglamento).not.toBeNull();
    // Vecinas en el grid de 2 columnas: ninguna abarca la fila completa.
    expect(modularidad?.className).not.toContain("lg:col-span-2");
    expect(reglamento?.className).not.toContain("lg:col-span-2");
    // Reglamento va inmediatamente después de Modularidad en el DOM/fila.
    expect(
      modularidad?.compareDocumentPosition(reglamento as HTMLElement) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Cards de la misma fila con igual altura.
    expect(modularidad?.className).toContain("h-full");
    expect(reglamento?.className).toContain("h-full");
  });

  it("Marca/Logo: layout horizontal compacto, acciones agrupadas y funcionalidad intacta", async () => {
    const { result } = renderHook(() => useGlobalVariablesController(), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.areaList).toContain("Logística"));

    render(
      <GlobalVariablesManagerView
        {...result.current}
        brandLogo={{
          source: { kind: "url", ref: "https://cliente.cl/logo.png" },
          width: 240,
          height: 96,
        }}
        logoPreviewSrc="https://cliente.cl/logo.png"
        logoWidthInput="240"
        logoHeightInput="96"
      />,
    );

    const marca = screen.getByRole("heading", { name: "Marca / Logo" }).closest("section");
    expect(marca).not.toBeNull();

    // Fuera los tres bloques repetidos con el mismo peso visual.
    expect(screen.queryByText("Subir imagen (PNG, JPG o WebP, máx. 5 MB)")).not.toBeInTheDocument();
    expect(screen.queryByText("O usar URL remota (HTTPS)")).not.toBeInTheDocument();
    expect(screen.queryByText("Tamaño (16–512 px)")).not.toBeInTheDocument();
    // Agrupados: origen (archivo o URL) y tamaño.
    expect(screen.getByText("Origen del logo")).toBeInTheDocument();
    expect(screen.getByText(/Tamaño en el login/)).toBeInTheDocument();

    // Layout horizontal: preview a un costado y controles al otro.
    expect(marca?.querySelector('[class*="md:grid-cols"]')).not.toBeNull();
    const preview = screen.getByAltText("Vista previa del logo");
    expect(preview.parentElement?.className).not.toContain("w-40");

    // Toda la funcionalidad sigue disponible con sus etiquetas accesibles.
    expect(screen.getByLabelText("Subir imagen de logo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Publicar logo/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Guardar URL/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Guardar tamaño/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Restablecer/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("https://cliente.cl/logo.png")).toBeInTheDocument();
  });
});

describe("spec 151 AC4/AC5: enlace a destinatarios con reglas sin guardar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(emailService.getRules).mockResolvedValue(emptyRules);
    vi.mocked(emailService.verifyStatus).mockResolvedValue({
      success: true,
      message: "OK",
      state: "ok",
    });
  });

  it("frena con confirmación antes de navegar a Variables", async () => {
    // El mock global del container sirve al test de ConfigurationContainer;
    // acá se carga el real con importActual.
    const actual = await vi.importActual<
      typeof import("../../../features/configuration/containers/EmailCenter.container")
    >("../../../features/configuration/containers/EmailCenter.container");
    const RealEmailCenterContainer = actual.default;

    render(
      <MemoryRouter>
        <RealEmailCenterContainer />
      </MemoryRouter>,
      { wrapper: createWrapper() },
    );

    const ruleSwitch = await screen.findByRole("switch", {
      name: "Habilitar regla: Cierres Masivos de Turno",
    });
    fireEvent.click(ruleSwitch);

    fireEvent.click(screen.getByRole("link", { name: /Administrar destinatarios/i }));

    expect(await screen.findByText("Cambios sin guardar")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Seguir editando/i }));
    await waitFor(() => expect(screen.queryByText("Cambios sin guardar")).not.toBeInTheDocument());
  });
});
