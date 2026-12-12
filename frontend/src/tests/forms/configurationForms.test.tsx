import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

import { useSeedingOptionsController } from "../../features/configuration/hooks/useSeedingOptionsController";
import { useEmailCenterController } from "../../features/configuration/hooks/useEmailCenterController";
import { useSmtpConfigController } from "../../features/configuration/hooks/useSmtpConfigController";
import { emailService } from "../../services/emailService";
import { useEmailRecipientsListQuery } from "../../hooks/queries/useConfigQuery";

/**
 * Spec 036 T10b/T10c (AC1, AC2, AC3, AC4, AC8): los formularios de
 * **simulacion de datos**, **correo de prueba** y **perfiles SMTP** migrados a
 * `useAppForm`.
 *
 * Lo que se fija aqui es lo que la migracion puede romper en silencio:
 *
 * 1. **El payload** sigue siendo identico al de antes (T13): los siete
 *    numeros de la simulacion, el trio `{to, subject, message}` del correo y
 *    el `MultiSmtpConfig` completo de los perfiles SMTP.
 * 2. **Los errores** son de campo y tienen mensaje (AC2, AC3): los rangos de
 *    la simulacion, los campos obligatorios del correo y los del perfil SMTP.
 * 3. **El doble envio** esta bloqueado (AC4).
 */

vi.mock("../../services/emailService", () => ({
  emailService: {
    verifyStatus: vi.fn(),
    getRules: vi.fn(),
    sendTestEmail: vi.fn(),
    saveRules: vi.fn(),
    getConfig: vi.fn(),
    saveConfig: vi.fn(),
    verifyConnection: vi.fn(),
  },
}));

vi.mock("../../hooks/queries/useConfigQuery", () => ({
  useEmailRecipientsListQuery: vi.fn(),
}));

const asJson = (payload: Record<string, unknown>): Record<string, unknown> =>
  JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;

describe("useSeedingOptionsController (spec 036 T10b)", () => {
  it("entrega los siete numeros con la forma exacta", async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const { result } = renderHook(() => useSeedingOptionsController({ onClose, onConfirm }));

    await act(async () => {
      result.current.handleNumberChange("employees", "42");
      result.current.handleNumberChange("days", "30");
      result.current.submit();
    });

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    const payload = asJson(onConfirm.mock.calls[0][0] as Record<string, unknown>);
    expect(Object.keys(payload).sort()).toEqual(
      [
        "basePatternsCount",
        "correctionRequestRatio",
        "days",
        "employees",
        "leaveRatio",
        "quickNotesCount",
        "shiftReportsPerDay",
      ].sort(),
    );
    expect(payload.employees).toBe(42);
    expect(payload.days).toBe(30);
    expect(onClose).toHaveBeenCalled();
  });

  it("exige al menos un empleado y un dia como error de campo", async () => {
    const onConfirm = vi.fn();
    const { result } = renderHook(() =>
      useSeedingOptionsController({ onClose: vi.fn(), onConfirm }),
    );

    await act(async () => {
      result.current.handleNumberChange("employees", "0");
      result.current.handleNumberChange("days", "0");
      result.current.submit();
    });

    await waitFor(() => expect(result.current.getError("employees")).toBeDefined());
    expect(result.current.getError("days")).toBeDefined();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("exige los rangos de la pantalla como error de campo", async () => {
    const onConfirm = vi.fn();
    const { result } = renderHook(() =>
      useSeedingOptionsController({ onClose: vi.fn(), onConfirm }),
    );

    await act(async () => {
      result.current.handleNumberChange("leaveRatio", "120");
      result.current.handleNumberChange("shiftReportsPerDay", "9");
      result.current.submit();
    });

    await waitFor(() => expect(result.current.getError("leaveRatio")).toBeDefined());
    expect(result.current.getError("shiftReportsPerDay")).toBeDefined();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("los presets reinician el formulario", async () => {
    const onConfirm = vi.fn();
    const { result } = renderHook(() =>
      useSeedingOptionsController({ onClose: vi.fn(), onConfirm }),
    );

    await act(async () => {
      result.current.handleNumberChange("employees", "999");
      result.current.applyQuickSeedPreset();
    });

    expect(result.current.values.employees).toBe(15);
    expect(result.current.values.days).toBe(3);

    await act(async () => {
      result.current.applyIncrementalPreset();
    });

    expect(result.current.incrementalLevel).toBe(1);
    expect(result.current.values.employees).toBe(15);

    await act(async () => {
      result.current.applyIncrementalPreset();
    });

    expect(result.current.incrementalLevel).toBe(2);
    expect(result.current.values.employees).toBe(30);
  });

  it("bloquea el doble envio", async () => {
    const onConfirm = vi.fn();
    const { result } = renderHook(() =>
      useSeedingOptionsController({ onClose: vi.fn(), onConfirm }),
    );

    await act(async () => {
      result.current.submit();
      result.current.submit();
    });

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });
});

describe("useEmailCenterController (spec 036 T10b)", () => {
  beforeEach(() => {
    vi.mocked(useEmailRecipientsListQuery).mockReturnValue({
      data: ["admin@portal.test"],
      isLoading: false,
    } as never);
    vi.mocked(emailService.verifyStatus).mockResolvedValue({
      success: true,
      message: "Operativo",
    });
    vi.mocked(emailService.getRules).mockResolvedValue({
      autoCloseShift: { enabled: false, recipient: "" },
      latenessOver15: { enabled: false, recipient: "" },
      latenessOver60: { enabled: false, recipient: "" },
    });
    vi.mocked(emailService.sendTestEmail).mockResolvedValue({
      success: true,
      message: "Correo enviado",
    });
  });

  it("envia el correo de prueba con el trio to/subject/message", async () => {
    const { result } = renderHook(() => useEmailCenterController());

    await act(async () => {
      result.current.handleManualEmailChange("to", "admin@portal.test");
      result.current.handleManualEmailChange("subject", "Prueba");
      result.current.handleManualEmailChange("message", "Mensaje");
      result.current.handleManualSend();
    });

    await waitFor(() => expect(emailService.sendTestEmail).toHaveBeenCalledTimes(1));
    expect(emailService.sendTestEmail).toHaveBeenCalledWith(
      "admin@portal.test",
      "Prueba",
      "Mensaje",
    );
  });

  it("exige el destinatario, el asunto y el mensaje como error de campo", async () => {
    const { result } = renderHook(() => useEmailCenterController());

    await act(async () => {
      result.current.handleManualEmailChange("to", "no-es-un-correo");
      result.current.handleManualSend();
    });

    await waitFor(() => expect(result.current.getManualEmailError("to")).toBeDefined());
    expect(result.current.getManualEmailError("subject")).toBeDefined();
    expect(result.current.getManualEmailError("message")).toBeDefined();
    expect(emailService.sendTestEmail).not.toHaveBeenCalled();
  });

  it("bloquea el doble envio", async () => {
    const { result } = renderHook(() => useEmailCenterController());

    await act(async () => {
      result.current.handleManualEmailChange("to", "admin@portal.test");
      result.current.handleManualEmailChange("subject", "Prueba");
      result.current.handleManualEmailChange("message", "Mensaje");
      result.current.handleManualSend();
      result.current.handleManualSend();
    });

    await waitFor(() => expect(emailService.sendTestEmail).toHaveBeenCalledTimes(1));
  });
});

describe("useSmtpConfigController (spec 036 T10c)", () => {
  beforeEach(() => {
    vi.mocked(emailService.getConfig).mockResolvedValue(null);
    vi.mocked(emailService.saveConfig).mockResolvedValue({
      success: true,
      message: "Guardado",
    });
    vi.mocked(emailService.verifyConnection).mockResolvedValue({
      success: true,
      message: "Conexion correcta",
    });
  });

  it("entrega el MultiSmtpConfig completo con el perfil editado", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleFieldChange("host", "smtp.example.com");
      result.current.handleFieldChange("user", "user@example.com");
      result.current.handleFieldChange("pass", "clave-secreta");
      result.current.handleFieldChange("fromEmail", "noreply@example.com");
      result.current.submit();
    });

    await waitFor(() => expect(emailService.saveConfig).toHaveBeenCalledTimes(1));
    const payload = vi.mocked(emailService.saveConfig).mock.calls[0][0];
    expect(payload.activeProfileIndex).toBe(0);
    expect(payload.profiles).toHaveLength(3);
    expect(payload.profiles[0].host).toBe("smtp.example.com");
    expect(payload.profiles[0].user).toBe("user@example.com");
    expect(payload.profiles[0].pass).toBe("clave-secreta");
    expect(payload.profiles[0].fromEmail).toBe("noreply@example.com");
    expect(payload.profiles[0].secure).toBe(false);
    // Los otros dos perfiles no se tocan.
    expect(payload.profiles[1].host).toBe("");
    expect(payload.profiles[2].host).toBe("");
  });

  it("exige los campos obligatorios del perfil como error de campo", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleFieldChange("fromName", "");
      result.current.submit();
    });

    await waitFor(() => expect(result.current.getError("host")).toBeDefined());
    expect(result.current.getError("user")).toBeDefined();
    expect(result.current.getError("pass")).toBeDefined();
    expect(result.current.getError("fromName")).toBeDefined();
    expect(result.current.getError("fromEmail")).toBeDefined();
    expect(emailService.saveConfig).not.toHaveBeenCalled();
  });

  it("conserva lo editado al cambiar de perfil", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleFieldChange("host", "smtp.example.com");
      result.current.selectSlot(1);
    });

    expect(result.current.currentSlot).toBe(1);
    expect(result.current.values.host).toBe("");

    await act(async () => {
      result.current.selectSlot(0);
    });

    expect(result.current.values.host).toBe("smtp.example.com");
  });

  it("los presets cambian el servidor del perfil", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.applyPreset("google");
    });

    expect(result.current.values.host).toBe("smtp.gmail.com");
    expect(result.current.values.port).toBe(587);

    await act(async () => {
      result.current.applyPreset("outlook");
    });

    expect(result.current.values.host).toBe("smtp.office365.com");
  });

  it("marca el perfil editado como el de salida", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.selectSlot(2);
    });

    await act(async () => {
      result.current.handleSetActive();
    });

    expect(result.current.activeProfileIndex).toBe(2);
  });

  it("bloquea el doble envio", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleFieldChange("host", "smtp.example.com");
      result.current.handleFieldChange("user", "user@example.com");
      result.current.handleFieldChange("pass", "clave-secreta");
      result.current.handleFieldChange("fromEmail", "noreply@example.com");
      result.current.submit();
      result.current.submit();
    });

    await waitFor(() => expect(emailService.saveConfig).toHaveBeenCalledTimes(1));
  });

  it("sincroniza puerto y TLS automaticamente entre 587 y 465 sin pisar puertos personalizados", async () => {
    const { result } = renderHook(() =>
      useSmtpConfigController({ isOpen: true, onClose: vi.fn() }),
    );

    // Spec 151 AC11: la carga inicial fija el snapshot limpio; la UI no muestra
    // el formulario hasta que termina, así que se espera ese momento.
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.handleFieldChange("secure", true);
    });
    expect(result.current.values.port).toBe(465);

    await act(async () => {
      result.current.handleFieldChange("secure", false);
    });
    expect(result.current.values.port).toBe(587);

    await act(async () => {
      result.current.handleFieldChange("port", 465);
    });
    expect(result.current.values.secure).toBe(true);

    await act(async () => {
      result.current.handleFieldChange("port", 587);
    });
    expect(result.current.values.secure).toBe(false);

    await act(async () => {
      result.current.handleFieldChange("port", 2525);
      result.current.handleFieldChange("secure", true);
    });
    expect(result.current.values.port).toBe(2525);
    expect(result.current.values.secure).toBe(true);
  });
});
