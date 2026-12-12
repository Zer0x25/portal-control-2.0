import type { Meta, StoryObj } from "@storybook/react-vite";
import { EmailCenterView } from "./EmailCenter.view";

/**
 * Spec 151: estados nuevos del Centro de Correos (banner no-configurado,
 * composer bloqueado con motivo, reglas con dirty y error inline).
 * El modal SMTP interior permanece cerrado en las historias.
 */
const meta = {
  title: "Design System/features/configuration/views/EmailCenter",
  component: EmailCenterView,
  args: {
    emailRecipientsList: ["admin@empresa.cl", "turno@empresa.cl"],
    isEmailListLoading: false,
    status: { loading: false, success: true, message: "SMTP operativo", state: "ok" },
    manualEmail: { to: "", subject: "", message: "" },
    getManualEmailError: () => undefined,
    handleManualEmailChange: () => undefined,
    isSending: false,
    isConfigModalOpen: false,
    rules: {
      autoCloseShift: { enabled: true, recipient: "admin@empresa.cl" },
      latenessOver15: { enabled: false, recipient: "" },
      latenessOver60: { enabled: false, recipient: "" },
    },
    isLoadingRules: false,
    rulesLoadError: null,
    isSavingRules: false,
    rulesDirty: false,
    ruleErrors: {},
    setIsConfigModalOpen: () => undefined,
    checkStatus: async () => undefined,
    handleRuleChange: () => undefined,
    manualEmailFormProps: {
      id: "email-center-story",
      noValidate: true,
      onSubmit: () => undefined,
      "data-app-form": "email-center-story",
    },
    handleSaveRules: async () => undefined,
    handleCloseConfigModal: () => undefined,
    onManageRecipients: () => undefined,
  },
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Archivo: src/features/configuration/views/EmailCenter.view.tsx (spec 151: estados AC1-AC5).",
      },
    },
  },
} satisfies Meta<typeof EmailCenterView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ServiceOk: Story = {};

export const Unconfigured: Story = {
  args: {
    emailRecipientsList: [],
    status: {
      loading: false,
      success: false,
      message: "Servicio de correo no configurado. Por favor, configure el servidor SMTP.",
      state: "unconfigured",
    },
  },
};

export const RuleValidationError: Story = {
  args: {
    rules: {
      autoCloseShift: { enabled: true, recipient: "" },
      latenessOver15: { enabled: false, recipient: "" },
      latenessOver60: { enabled: false, recipient: "" },
    },
    rulesDirty: true,
    ruleErrors: {
      autoCloseShift: "Una regla activa requiere destinatario.",
    },
  },
};
