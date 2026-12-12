import { useCallback, useEffect, useRef, useState } from "react";
import { useToasts } from "../../../hooks/useToasts";
import { emailService, type EmailConnectionState } from "../../../services/emailService";
import { EmailNotificationRules } from "../../../types";
import { useEmailRecipientsListQuery } from "../../../hooks/queries/useConfigQuery";
import { useAppForm } from "../../../hooks/useAppForm";
import { emailRulesFormSchema, sendTestEmailFormSchema } from "../../../schemas/forms/smtp";

/**
 * Spec 036 T10b (AC1, AC2, AC3): el formulario de **correo de prueba** del
 * centro de correo.
 *
 * Antes el borrador vivia en un `useState` y, si faltaba algun campo, se
 * avisaba con un `toast` ("Todos los campos son requeridos.") que no decia
 * cual era. Ahora:
 *
 * - el estado vive en `useAppForm` (spec 036 AC1);
 * - las reglas viven en el schema (`sendTestEmailFormSchema`: el destinatario
 *   es un correo valido y el asunto y el mensaje son obligatorios) (AC2);
 * - los errores salen junto al campo, con su mensaje en el mapa central (AC3).
 *
 * El payload no cambia: `{to, subject, message}` (spec 036 T13).
 */
export interface UseEmailCenterControllerOptions {
  /**
   * Avisa al contenedor de Configuración si hay reglas sin guardar (spec 151
   * AC4), para cortar el cambio de tab con confirmación de descarte.
   */
  onRulesDirtyChange?: (dirty: boolean) => void;
}

export type EmailRuleErrors = Partial<Record<keyof EmailNotificationRules, string>>;

export const useEmailCenterController = (options: UseEmailCenterControllerOptions = {}) => {
  const { addToast } = useToasts();
  const { data: emailRecipientsList = [], isLoading: isEmailListLoading } =
    useEmailRecipientsListQuery();

  const onRulesDirtyChangeRef = useRef(options.onRulesDirtyChange);

  useEffect(() => {
    onRulesDirtyChangeRef.current = options.onRulesDirtyChange;
  }, [options.onRulesDirtyChange]);

  const [status, setStatus] = useState<{
    loading: boolean;
    success: boolean;
    message: string;
    state: EmailConnectionState;
  }>({ loading: true, success: false, message: "Verificando...", state: "error" });
  const [isSending, setIsSending] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);

  const [rules, setRules] = useState<EmailNotificationRules>({
    autoCloseShift: { enabled: false, recipient: "" },
    latenessOver15: { enabled: false, recipient: "" },
    latenessOver60: { enabled: false, recipient: "" },
  });
  const [isLoadingRules, setIsLoadingRules] = useState(true);
  const [rulesLoadError, setRulesLoadError] = useState<string | null>(null);
  const [isSavingRules, setIsSavingRules] = useState(false);
  /** Snapshot de las reglas tal como están en el servidor (spec 151 AC4). */
  const [savedRulesSnapshot, setSavedRulesSnapshot] = useState<EmailNotificationRules | null>(null);
  /** Errores de validación por regla, junto a la regla (spec 151 AC3). */
  const [ruleErrors, setRuleErrors] = useState<EmailRuleErrors>({});

  const rulesDirty =
    savedRulesSnapshot !== null && JSON.stringify(rules) !== JSON.stringify(savedRulesSnapshot);

  useEffect(() => {
    onRulesDirtyChangeRef.current?.(rulesDirty);
  }, [rulesDirty]);

  useEffect(
    () => () => {
      onRulesDirtyChangeRef.current?.(false);
    },
    [],
  );

  /** Formulario del correo de prueba. */
  const manualEmailForm = useAppForm({
    schema: sendTestEmailFormSchema,
    defaultValues: { to: "", subject: "", message: "" },
    onSubmit: async (values) => {
      setIsSending(true);
      const result = await emailService.sendTestEmail(values.to, values.subject, values.message);
      if (result.success) {
        addToast(result.message, "success");
        manualEmailForm.reset({ to: "", subject: "", message: "" });
      } else {
        addToast(result.message, "error");
      }
      setIsSending(false);
    },
  });

  const { setValue } = manualEmailForm;

  /** Escribe un campo del correo de prueba. */
  const handleManualEmailChange = (field: "to" | "subject" | "message", value: string) => {
    setValue(field, value);
  };

  // The same status action is returned to callers and used by the mount effect.
  const checkStatus = useCallback(async () => {
    setStatus({ loading: true, success: false, message: "Verificando...", state: "error" });
    const result = await emailService.verifyStatus();
    setStatus({
      loading: false,
      success: result.success,
      message: result.message,
      // El servicio tipifica el estado (spec 151 AC1); el fallback por mensaje
      // cubre mocks/services anteriores que solo devuelven {success,message}.
      state:
        result.state ??
        (result.success ? "ok" : /no configurado/i.test(result.message) ? "unconfigured" : "error"),
    });
  }, []);

  useEffect(() => {
    checkStatus();
    const loadRules = async () => {
      setIsLoadingRules(true);
      setRulesLoadError(null);
      try {
        const storedRules = await emailService.getRules();
        setRules(storedRules);
        setSavedRulesSnapshot(storedRules);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "No se pudieron cargar las reglas de notificación.";
        setRulesLoadError(message);
        addToast(message, "error");
      } finally {
        setIsLoadingRules(false);
      }
    };
    loadRules();
  }, [checkStatus, addToast]);

  const handleRuleChange = (
    ruleKey: keyof EmailNotificationRules,
    field: "enabled" | "recipient",
    value: boolean | string,
  ) => {
    // Spec 151 AC3: activar una regla ya no auto-asigna el primer destinatario
    // en silencio; el usuario lo elige en el selector de la regla.
    setRuleErrors((prev) => (prev[ruleKey] ? { ...prev, [ruleKey]: undefined } : prev));
    setRules((prevRules) => ({
      ...prevRules,
      [ruleKey]: { ...prevRules[ruleKey], [field]: value },
    }));
  };

  const handleSaveRules = async () => {
    if (rulesLoadError) {
      addToast(rulesLoadError, "error");
      return;
    }
    const parsed = emailRulesFormSchema.safeParse(rules);
    if (!parsed.success) {
      // Spec 151 AC3: el error va junto a la regla, no como toast genérico.
      const errors: EmailRuleErrors = {};
      for (const issue of parsed.error.issues) {
        const ruleKey = issue.path[0];
        if (
          typeof ruleKey === "string" &&
          ruleKey in rules &&
          !errors[ruleKey as keyof EmailNotificationRules]
        ) {
          errors[ruleKey as keyof EmailNotificationRules] = issue.message;
        }
      }
      setRuleErrors(
        Object.keys(errors).length > 0
          ? errors
          : { autoCloseShift: "Las reglas de notificación no son válidas." },
      );
      return;
    }
    setRuleErrors({});
    setIsSavingRules(true);
    try {
      const result = await emailService.saveRules(parsed.data);
      if (result.success) {
        setSavedRulesSnapshot(parsed.data);
        addToast("Configuración de reglas guardada.", "success");
      } else {
        addToast(result.message, "error");
      }
    } finally {
      setIsSavingRules(false);
    }
  };

  const handleCloseConfigModal = () => {
    setIsConfigModalOpen(false);
    checkStatus();
  };

  return {
    emailRecipientsList,
    isEmailListLoading,
    status,
    manualEmail: manualEmailForm.values,
    getManualEmailError: manualEmailForm.getError,
    handleManualEmailChange,
    isSending,
    isConfigModalOpen,
    rules,
    isLoadingRules,
    rulesLoadError,
    isSavingRules,
    rulesDirty,
    ruleErrors,
    setIsConfigModalOpen,
    checkStatus,
    handleRuleChange,
    handleManualSend: manualEmailForm.submit,
    manualEmailFormProps: manualEmailForm.formProps,
    handleSaveRules,
    handleCloseConfigModal,
  };
};
