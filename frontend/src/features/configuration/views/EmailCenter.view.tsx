/* UI-PROTECTED: EDIT ONLY WITH HUMAN APPROVAL
   Presentational layer for Email Center feature.
*/

import React from "react";
import Card from "../../../components/ui/Card";
import Container from "../../../components/ui/Container";
import {
  ExclamationTriangleIcon,
  EnvelopeIcon,
  PaperAirplaneIcon,
  ArrowPathIcon,
  CogIcon,
  BellIcon,
  ShieldIcon,
  DocumentTextIcon,
} from "../../../components/ui/icons/index";
import SmtpConfigModal from "../components/SmtpConfigModal.container";
import Button from "../../../components/ui/Button";
import FilterSelect from "../../../components/ui/FilterSelect";
import Switch from "../../../components/ui/Switch";
import ConfirmationModal from "../../../components/ui/ConfirmationModal";
import { ROUTES } from "../../../constants";
import type { EmailNotificationRules } from "../../../types";
import type { SendTestEmailFormValues } from "../../../schemas/forms/smtp";

interface EmailServiceStatus {
  loading: boolean;
  success: boolean;
  message: string;
  /** Spec 151 AC1: "unconfigured" se distingue de un error de conexión real. */
  state?: "ok" | "unconfigured" | "error";
}

type EmailRuleKey = "autoCloseShift" | "latenessOver15" | "latenessOver60";

interface RuleEditorProps {
  id: string;
  title: string;
  description: string;
  rule: { enabled: boolean; recipient: string };
  onFieldChange: (field: "enabled" | "recipient", value: boolean | string) => void;
  emailRecipientsList: string[];
  /** Error de validación de esta regla, junto al selector (spec 151 AC3). */
  error?: string;
}

const RuleEditor: React.FC<RuleEditorProps> = ({
  id,
  title,
  description,
  rule,
  onFieldChange,
  emailRecipientsList,
  error,
}) => {
  return (
    <div className="group relative p-6 rounded-sm bg-token-surface-card border border-token-border-technical hover:border-(--sidebar-text-active)/30 transition duration-300 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <h3 className="text-[11px] font-bold text-token-text-primary uppercase tracking-widest mb-2 flex items-center gap-2">
            <BellIcon className="w-4 h-4 text-(--sidebar-text-active)" />
            {title}
          </h3>
          <p className="text-[10px] text-token-text-tertiary font-bold leading-relaxed uppercase tracking-tight opacity-70">
            {description}
          </p>
        </div>

        <Switch
          id={id}
          checked={rule.enabled}
          aria-label={`Habilitar regla: ${title}`}
          onChange={(value) => onFieldChange("enabled", value)}
          size="sm"
          className="shrink-0"
        />
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity,visibility] duration-300 ${rule.enabled ? "grid-rows-[1fr] opacity-100 visible" : "grid-rows-[0fr] opacity-0 invisible"}`}
      >
        <div className="overflow-hidden">
          <div className="mt-6 pt-6 border-t border-token-border-technical">
            <FilterSelect
              id={`${id}-recipient`}
              label="Destinatario del Reporte"
              icon={<EnvelopeIcon className="w-4 h-4" />}
              value={rule.recipient}
              error={error}
              onChange={(e) => onFieldChange("recipient", e.target.value)}
              options={[
                { value: "", label: "Seleccionar Correo..." },
                ...emailRecipientsList.map((email) => ({ value: email, label: email })),
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export interface EmailCenterViewProps {
  emailRecipientsList: string[];
  isEmailListLoading: boolean;
  status: EmailServiceStatus;
  /** Valores del formulario del correo de prueba. */
  manualEmail: SendTestEmailFormValues;
  /** Mensaje de error de un campo del correo de prueba. */
  getManualEmailError: (field: string) => string | undefined;
  /** Escribe un campo del correo de prueba. */
  handleManualEmailChange: (field: "to" | "subject" | "message", value: string) => void;
  isSending: boolean;
  isConfigModalOpen: boolean;
  rules: EmailNotificationRules;
  isLoadingRules: boolean;
  rulesLoadError?: string | null;
  isSavingRules?: boolean;
  setIsConfigModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  checkStatus: () => Promise<void>;
  handleRuleChange: (
    ruleKey: keyof EmailNotificationRules,
    field: "enabled" | "recipient",
    value: boolean | string,
  ) => void;
  /** Props del `<form>` del correo de prueba (id, `noValidate` y `onSubmit`). */
  manualEmailFormProps: {
    id: string;
    noValidate: true;
    onSubmit: (event: { preventDefault: () => void }) => void;
    "data-app-form": string;
  };
  handleSaveRules: () => Promise<void>;
  handleCloseConfigModal: () => void;
  /** Hay reglas editadas sin guardar (spec 151 AC4). */
  rulesDirty?: boolean;
  /** Errores de validación por regla (spec 151 AC3). */
  ruleErrors?: Partial<Record<EmailRuleKey, string>>;
  /** Navega a la administración de destinatarios en Variables (spec 151 AC5). */
  onManageRecipients?: () => void;
  /** Confirmación de descarte al ir a destinatarios con reglas sin guardar (AC4). */
  isManageDiscardOpen?: boolean;
  onConfirmManageDiscard?: () => void;
  onCancelManageDiscard?: () => void;
}

export const EmailCenterView: React.FC<EmailCenterViewProps> = ({
  emailRecipientsList,
  isEmailListLoading,
  status,
  manualEmail,
  getManualEmailError,
  handleManualEmailChange,
  isSending,
  isConfigModalOpen,
  rules,
  isLoadingRules,
  rulesLoadError = null,
  isSavingRules = false,
  setIsConfigModalOpen,
  checkStatus,
  handleRuleChange,
  manualEmailFormProps,
  handleSaveRules,
  handleCloseConfigModal,
  rulesDirty = false,
  ruleErrors,
  onManageRecipients,
  isManageDiscardOpen = false,
  onConfirmManageDiscard,
  onCancelManageDiscard,
}) => {
  const toError = getManualEmailError("to");
  const subjectError = getManualEmailError("subject");
  const messageError = getManualEmailError("message");

  // Spec 151 AC1/AC2: "sin configurar" no es un error de enlace, y el composer
  // no puede decir "listo" mientras el envío está bloqueado por el estado.
  const connectionState: "checking" | "ok" | "unconfigured" | "error" = status.loading
    ? "checking"
    : (status.state ??
      (status.success ? "ok" : /no configurado/i.test(status.message) ? "unconfigured" : "error"));
  const dispatchHintId = `${manualEmailFormProps.id}-dispatch-hint`;
  const dispatchHint =
    connectionState === "checking"
      ? "Verificando conexión…"
      : connectionState === "ok"
        ? isSending
          ? "Sincronizando…"
          : "Listo para enviar"
        : connectionState === "unconfigured"
          ? "Configura el SMTP para enviar"
          : "Sin conexión: revisa el servidor SMTP";
  const banner = {
    checking: {
      iconBox: "bg-token-surface-stripe border-token-border-technical text-token-text-tertiary",
      icon: <ArrowPathIcon className="w-8 h-8 animate-spin" />,
      heading: "VALIDANDO...",
      headingClass: "text-token-text-primary",
    },
    ok: {
      iconBox: "bg-(--status-success)/10 border-(--status-success)/20 text-(--status-success)",
      icon: <ShieldIcon className="w-8 h-8" />,
      heading: "SERVICIO NOMINAL",
      headingClass: "text-(--status-success)",
    },
    unconfigured: {
      iconBox:
        "bg-token-status-warning/10 border-token-status-warning/20 text-token-status-warning-text",
      icon: <CogIcon className="w-8 h-8" />,
      heading: "SIN CONFIGURAR",
      headingClass: "text-token-status-warning-text",
    },
    error: {
      iconBox: "bg-(--status-error)/10 border-(--status-error)/20 text-(--status-error)",
      icon: <ExclamationTriangleIcon className="w-8 h-8" />,
      heading: "ERROR DE ENLACE",
      headingClass: "text-(--status-error)",
    },
  }[connectionState];

  return (
    <Container noPadding data-ui-protected className="space-y-6">
      <div className="flex justify-end gap-2 mb-4">
        <Button
          variant="secondary"
          onClick={() => setIsConfigModalOpen(true)}
          className="h-10 px-4 bg-token-surface-card border-token-border-technical hover:bg-token-surface-active rounded-sm"
        >
          <CogIcon className="w-4 h-4 mr-2 text-(--sidebar-text-active)" />
          <span className="text-[11px] font-bold uppercase tracking-widest">Configurar SMTP</span>
        </Button>
        <Button
          variant="primary"
          onClick={checkStatus}
          disabled={status.loading}
          className="h-10 px-4 bg-(--sidebar-text-active) text-white shadow-lg shadow-(--sidebar-text-active)/20 rounded-sm border-none"
        >
          <ArrowPathIcon className={`w-4 h-4 mr-2 ${status.loading ? "animate-spin" : ""}`} />
          <span className="text-[11px] font-bold uppercase tracking-widest">Verificar</span>
        </Button>
      </div>

      <Card variant="premium" className="overflow-hidden border-token-border-technical" noPadding>
        <div className="p-6 md:p-8 flex items-center justify-between flex-wrap gap-6 bg-token-surface-stripe">
          <div className="flex items-center gap-6">
            <div className={`p-4 rounded-sm border ${banner.iconBox}`}>{banner.icon}</div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-token-text-tertiary mb-1">
                Estado de Conexión
              </p>
              <h3
                className={`text-2xl font-black uppercase tracking-tighter ${banner.headingClass}`}
              >
                {banner.heading}
              </h3>
              <p className="text-[11px] font-bold uppercase tracking-tight text-token-text-tertiary opacity-70">
                {status.message}
              </p>
            </div>
          </div>

          {connectionState === "ok" && (
            <div className="flex items-center gap-2 px-4 py-2 rounded-sm bg-(--status-success)/10 border border-(--status-success)/20 text-(--status-success) text-[10px] font-bold uppercase tracking-widest">
              <div className="w-2 h-2 rounded-full bg-(--status-success) animate-pulse" />
              Conectividad Certificada
            </div>
          )}

          {(connectionState === "unconfigured" || connectionState === "error") && (
            <Button
              variant="primary"
              onClick={() => setIsConfigModalOpen(true)}
              className="h-10 px-4 bg-(--sidebar-text-active) text-white shadow-lg shadow-(--sidebar-text-active)/20 rounded-sm border-none"
            >
              <CogIcon className="w-4 h-4 mr-2" />
              <span className="text-[11px] font-bold uppercase tracking-widest">
                Configurar SMTP
              </span>
            </Button>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <Card
          variant="premium"
          className="p-0 overflow-hidden border-token-border-technical flex flex-col"
          noPadding
        >
          <div className="bg-token-surface-header border-b border-token-border-technical px-8 py-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-sm bg-(--sidebar-text-active)/10 flex items-center justify-center border border-(--sidebar-text-active)/20">
                <PaperAirplaneIcon className="w-5 h-5 text-(--sidebar-text-active) transform -rotate-45" />
              </div>
              <div>
                <h2 className="text-[10px] font-bold uppercase tracking-[0.2em] text-token-text-primary">
                  Nueva Comunicación
                </h2>
                <p className="text-xxs text-token-text-tertiary font-bold uppercase tracking-widest mt-0.5 opacity-60">
                  Correo de prueba
                </p>
              </div>
            </div>
            {/* Acción visible sin scrollear: el form está debajo del header,
                por eso enlaza con `form=` en vez de ser type=submit directo. */}
            <Button
              type="submit"
              form={manualEmailFormProps.id}
              disabled={isSending || connectionState !== "ok"}
              aria-describedby={connectionState !== "ok" ? dispatchHintId : undefined}
              title={
                connectionState === "unconfigured"
                  ? "Configura el servidor SMTP para enviar"
                  : connectionState === "error"
                    ? "Sin conexión con el servidor SMTP"
                    : undefined
              }
              className="h-9 px-4 bg-(--sidebar-text-active) text-white font-bold uppercase text-[10px] tracking-[0.2em] shadow-lg shadow-(--sidebar-text-active)/20 rounded-sm disabled:opacity-30 border-none shrink-0"
            >
              {isSending ? (
                <ArrowPathIcon className="w-4 h-4 animate-spin" />
              ) : (
                <PaperAirplaneIcon className="w-4 h-4 mr-2" />
              )}
              {isSending ? "ENVIANDO..." : "ENVIAR"}
            </Button>
          </div>

          <form {...manualEmailFormProps} className="flex flex-col h-full bg-token-surface-stripe">
            <div className="px-8 py-4 border-b border-token-border-technical flex items-center group/field hover:bg-token-surface-active transition-colors">
              <label className="w-24 text-[10px] font-bold uppercase tracking-widest text-token-text-tertiary">
                Para:
              </label>
              <div className="flex-1">
                <input
                  id={`${manualEmailFormProps.id}-to`}
                  type="email"
                  value={manualEmail.to}
                  onChange={(e) => handleManualEmailChange("to", e.target.value)}
                  required
                  placeholder="DESTINATARIO@DOMINIO.COM"
                  aria-label="Para, destinatario del correo"
                  aria-invalid={toError ? "true" : undefined}
                  aria-describedby={toError ? `${manualEmailFormProps.id}-to-error` : undefined}
                  className="w-full bg-transparent border-none outline-none text-[12px] font-bold tracking-tight text-token-text-primary placeholder:text-token-text-tertiary/40 focus:ring-0"
                />
                {toError && (
                  <p
                    id={`${manualEmailFormProps.id}-to-error`}
                    className="text-[10px] font-black uppercase tracking-widest text-token-status-error"
                  >
                    {toError}
                  </p>
                )}
              </div>
              <EnvelopeIcon className="w-4 h-4 text-token-text-tertiary group-hover/field:text-(--sidebar-text-active) transition-colors" />
            </div>

            <div className="px-8 py-4 border-b border-token-border-technical flex items-center group/field hover:bg-token-surface-active transition-colors">
              <label className="w-24 text-[10px] font-bold uppercase tracking-widest text-token-text-tertiary">
                Asunto:
              </label>
              <div className="flex-1">
                <input
                  id={`${manualEmailFormProps.id}-subject`}
                  type="text"
                  value={manualEmail.subject}
                  onChange={(e) => handleManualEmailChange("subject", e.target.value)}
                  required
                  placeholder="TÍTULO DE LA COMUNICACIÓN"
                  aria-label="Asunto de la comunicación"
                  aria-invalid={subjectError ? "true" : undefined}
                  aria-describedby={
                    subjectError ? `${manualEmailFormProps.id}-subject-error` : undefined
                  }
                  className="w-full bg-transparent border-none outline-none text-[12px] font-bold tracking-tight text-token-text-primary placeholder:text-token-text-tertiary/40 focus:ring-0"
                />
                {subjectError && (
                  <p
                    id={`${manualEmailFormProps.id}-subject-error`}
                    className="text-[10px] font-black uppercase tracking-widest text-token-status-error"
                  >
                    {subjectError}
                  </p>
                )}
              </div>
              <DocumentTextIcon className="w-4 h-4 text-token-text-tertiary group-hover/field:text-(--sidebar-text-active) transition-colors" />
            </div>

            <div className="flex-1 min-h-[300px] p-8 bg-token-surface-card">
              <textarea
                id={`${manualEmailFormProps.id}-message`}
                value={manualEmail.message}
                onChange={(e) => handleManualEmailChange("message", e.target.value)}
                required
                placeholder="ESCRIBA SU MENSAJE AQUÍ..."
                aria-label="Mensaje de la comunicación"
                aria-invalid={messageError ? "true" : undefined}
                aria-describedby={
                  messageError ? `${manualEmailFormProps.id}-message-error` : undefined
                }
                className="w-full h-full bg-transparent border-none outline-none text-[13px] font-bold tracking-tight leading-relaxed text-token-text-secondary placeholder:text-token-text-tertiary/40 focus:ring-0 resize-none"
              />
              {messageError && (
                <p
                  id={`${manualEmailFormProps.id}-message-error`}
                  className="text-[10px] font-black uppercase tracking-widest text-token-status-error"
                >
                  {messageError}
                </p>
              )}
            </div>

            <div className="px-8 py-6 bg-token-surface-header border-t border-token-border-technical flex items-center justify-between">
              <p
                id={dispatchHintId}
                className="text-[10px] font-bold text-token-text-tertiary uppercase tracking-widest opacity-60"
              >
                {dispatchHint}
              </p>

              <Button
                type="submit"
                disabled={isSending || connectionState !== "ok"}
                aria-describedby={connectionState !== "ok" ? dispatchHintId : undefined}
                title={
                  connectionState === "unconfigured"
                    ? "Configura el servidor SMTP para enviar"
                    : connectionState === "error"
                      ? "Sin conexión con el servidor SMTP"
                      : undefined
                }
                className="h-11 px-8 bg-(--sidebar-text-active) text-white font-bold uppercase text-[10px] tracking-[0.2em] shadow-lg shadow-(--sidebar-text-active)/20 rounded-sm disabled:opacity-30 border-none"
              >
                {isSending ? (
                  <ArrowPathIcon className="w-5 h-5 animate-spin" />
                ) : (
                  <PaperAirplaneIcon className="w-4 h-4 mr-2" />
                )}
                {isSending ? "ENVIANDO..." : "ENVIAR"}
              </Button>
            </div>
          </form>
        </Card>

        <Card
          variant="premium"
          className="p-8 flex flex-col h-full border-token-border-technical"
          noPadding
        >
          <div className="flex items-center gap-3 border-b border-token-border-technical pb-6 mb-8">
            <div className="w-1 h-6 bg-(--sidebar-text-active) rounded-full"></div>
            <h2 className="text-[12px] font-bold uppercase tracking-[0.2em] text-token-text-primary">
              Notificaciones Automáticas
            </h2>
            {rulesDirty && (
              <span className="px-2.5 py-1 rounded-sm bg-token-status-warning/10 border border-token-status-warning/30 text-token-status-warning-text typo-ui-badge font-black uppercase tracking-widest">
                Sin guardar
              </span>
            )}
          </div>

          {!isEmailListLoading && emailRecipientsList.length === 0 && (
            <div className="mb-6 p-4 rounded-sm border border-token-border-technical bg-token-surface-stripe">
              <p className="text-[11px] font-bold text-token-text-secondary leading-relaxed">
                Las reglas envían sus alertas a la lista de destinatarios, que hoy está vacía.
              </p>
              <a
                href={`${ROUTES.CONFIGURATION}?tab=variables`}
                onClick={(event) => {
                  if (!onManageRecipients) return;
                  event.preventDefault();
                  onManageRecipients();
                }}
                className="mt-2 inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-token-accent-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-token-border-focus rounded-sm"
              >
                <EnvelopeIcon className="w-4 h-4" />
                Administrar destinatarios
              </a>
            </div>
          )}

          {isLoadingRules || isEmailListLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 text-token-text-tertiary">
              <ArrowPathIcon className="w-10 h-10 animate-spin text-(--sidebar-text-active)" />
              <p className="text-[10px] font-bold uppercase tracking-widest">
                Sincronizando Motor de Reglas
              </p>
            </div>
          ) : rulesLoadError ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 text-(--status-error) p-6 text-center">
              <ExclamationTriangleIcon className="w-10 h-10" />
              <p className="text-[11px] font-bold uppercase tracking-wider">{rulesLoadError}</p>
              <Button
                onClick={handleSaveRules}
                disabled
                className="w-full h-14 bg-token-surface-card border border-(--sidebar-text-active) text-(--sidebar-text-active) text-[11px] font-bold uppercase tracking-[0.2em] rounded-sm opacity-40"
              >
                Guardar Configuraciones de Alerta
              </Button>
            </div>
          ) : (
            <div className="space-y-4 flex-1">
              <RuleEditor
                id="rule-autoCloseShift"
                title="Cierres Masivos de Turno"
                description="Alerta sobre jornadas críticas detectadas (>14h)."
                rule={rules.autoCloseShift}
                error={ruleErrors?.autoCloseShift}
                onFieldChange={(field, value) => handleRuleChange("autoCloseShift", field, value)}
                emailRecipientsList={emailRecipientsList}
              />
              <RuleEditor
                id="rule-latenessOver15"
                title="Desviación de Ingreso (>15m)"
                description="Detecta retrasos moderados en el cronograma."
                rule={rules.latenessOver15}
                error={ruleErrors?.latenessOver15}
                onFieldChange={(field, value) => handleRuleChange("latenessOver15", field, value)}
                emailRecipientsList={emailRecipientsList}
              />
              <RuleEditor
                id="rule-latenessOver60"
                title="Atrasos Críticos (>60m)"
                description="Notificación de urgencia por ausencias prolongadas."
                rule={rules.latenessOver60}
                error={ruleErrors?.latenessOver60}
                onFieldChange={(field, value) => handleRuleChange("latenessOver60", field, value)}
                emailRecipientsList={emailRecipientsList}
              />

              <div className="mt-8 pt-6 border-t border-token-border-technical">
                <Button
                  onClick={handleSaveRules}
                  disabled={isSavingRules || Boolean(rulesLoadError) || !rulesDirty}
                  loading={isSavingRules}
                  className="w-full h-14 bg-token-surface-card border border-(--sidebar-text-active) text-(--sidebar-text-active) hover:bg-(--sidebar-text-active) hover:text-white text-[11px] font-bold uppercase tracking-[0.2em] transition-all rounded-sm disabled:opacity-40"
                >
                  {isSavingRules ? "Guardando..." : "Guardar Configuraciones de Alerta"}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <SmtpConfigModal isOpen={isConfigModalOpen} onClose={handleCloseConfigModal} />

      <ConfirmationModal
        isOpen={isManageDiscardOpen}
        onClose={() => onCancelManageDiscard?.()}
        onConfirm={() => onConfirmManageDiscard?.()}
        title="Cambios sin guardar"
        message="Tienes configuraciones de alerta sin guardar. Si vas a administrar destinatarios, esos cambios se perderán."
        confirmText="Descartar y continuar"
        cancelText="Seguir editando"
        confirmVariant="danger"
      />
    </Container>
  );
};
