import type { FC } from "react";
import Button from "../../../components/ui/Button";
import Input from "../../../components/ui/Input";
import Switch from "../../../components/ui/Switch";
import Badge from "../../../components/ui/Badge";
import ConfirmationModal from "../../../components/ui/ConfirmationModal";
import {
  PlusCircleIcon,
  DeleteIcon,
  EnvelopeIcon,
  DocumentArrowUpIcon,
  DocumentTextIcon,
  ShieldIcon,
} from "../../../components/ui/icons/index";
import Card from "../../../components/ui/Card";
import Skeleton from "../../../components/ui/Skeleton";
import type { GlobalVariablesManagerController } from "../hooks/useGlobalVariablesController";

const GlobalVariablesManagerView: FC<GlobalVariablesManagerController> = (controller) => {
  const {
    isControlInternoEnabled,
    brandLogo,
    currentUser,
    areaList,
    workdayTypeList,
    emailRecipientsList,
    isMaxHoursLoading,
    isAreasLoading,
    isWorkdayTypesLoading,
    isEmailsLoading,
    fieldErrors,
    handleToggleControlInterno,
    isControlInternoDisableConfirmOpen,
    setIsControlInternoDisableConfirmOpen,
    handleConfirmDisableControlInterno,
    maxWeeklyHoursInputValue,
    setMaxWeeklyHoursInputValue,
    newAreaName,
    setNewAreaName,
    areaToDelete,
    setAreaToDelete,
    newWorkdayTypeName,
    setNewWorkdayTypeName,
    workdayTypeToDelete,
    setWorkdayTypeToDelete,
    newEmailRecipient,
    setNewEmailRecipient,
    emailRecipientToDelete,
    setEmailRecipientToDelete,
    policyFile,
    setPolicyFile,
    policyMeta,
    isUploadingPolicy,
    logoFile,
    setLogoFile,
    logoUrlInput,
    setLogoUrlInput,
    logoWidthInput,
    setLogoWidthInput,
    logoHeightInput,
    setLogoHeightInput,
    isUploadingLogo,
    isSavingLogo,
    handleUploadPolicy,
    handleUploadLogo,
    handleSaveLogoUrl,
    handleSaveLogoSize,
    handleResetLogo,
    handleSaveGlobalMaxHours,
    handleAddArea,
    handleDeleteArea,
    handleConfirmDeleteArea,
    handleAddWorkdayType,
    handleDeleteWorkdayType,
    handleConfirmDeleteWorkdayType,
    handleAddEmailRecipient,
    handleDeleteEmailRecipient,
    handleConfirmDeleteEmailRecipient,
    logoPreviewSrc,
  } = controller;

  return (
    <div className="space-y-8 pb-20">
      <Card
        className="overflow-hidden border border-token-border-technical shadow-sm bg-token-surface-card rounded-md group/mainCard"
        noPadding
      >
        <div className="px-8 py-8 bg-token-surface-stripe border-b border-token-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div>
            <h3 className="text-xl font-black text-token-text-primary uppercase tracking-tight leading-none">
              Panel de Parámetros Globales
            </h3>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-token-accent-brand mt-2">
              AJUSTES MAESTROS DE LÓGICA OPERATIVA
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Badge
              variant="success"
              showDot
              className="rounded-md px-3 py-1 font-black uppercase tracking-widest text-[10px]"
            >
              MOTOR ACTIVO
            </Badge>
          </div>
        </div>

        <div className="p-10 grid grid-cols-1 lg:grid-cols-2 gap-12">
          {/* Horas Semanales */}
          {/* Horas Semanales */}
          <section className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-token-accent-brand rounded-sm"></div>
              <div>
                <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                  Jornada Laboral
                </h4>
                <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                  LÍMITES LEGALES Y NORMATIVOS
                </p>
              </div>
            </div>
            <div className="bg-token-surface-card p-6 rounded-md border border-token-border-technical shadow-sm space-y-6">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSaveGlobalMaxHours();
                }}
                className="space-y-6"
              >
                {isMaxHoursLoading ? (
                  <Skeleton className="h-[52px] w-full" />
                ) : (
                  <Input
                    label="MÁXIMO SEMANAL PERMITIDO"
                    id="globalMaxWeeklyHours"
                    type="number"
                    value={maxWeeklyHoursInputValue}
                    onChange={(e) => setMaxWeeklyHoursInputValue(e.target.value)}
                    error={fieldErrors.maxHours}
                    min="1"
                    max="168"
                    className="font-black text-sm tracking-tight"
                  />
                )}
                <Button
                  type="submit"
                  disabled={isMaxHoursLoading}
                  className="w-full h-11 rounded-md bg-token-accent-brand text-white font-black uppercase tracking-widest text-[10px] shadow-lg shadow-token-accent-brand/20 hover:shadow-token-accent-brand/30"
                >
                  ACTUALIZAR LÓGICA DE JORNADA
                </Button>
              </form>
            </div>
          </section>

          {/* Áreas */}
          {/* Áreas */}
          <section className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-token-status-success rounded-sm"></div>
              <div>
                <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                  Departamentos
                </h4>
                <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                  ESTRUCTURA ORGANIZACIONAL
                </p>
              </div>
            </div>
            <div className="bg-token-surface-card p-6 rounded-md border border-token-border-technical shadow-sm space-y-6">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleAddArea();
                }}
              >
                <div className="flex items-end gap-3 flex-col sm:flex-row">
                  <div className="flex-1 w-full">
                    <Input
                      label="NUEVO DEPTO/ÁREA"
                      id="newAreaName"
                      value={newAreaName}
                      onChange={(e) => setNewAreaName(e.target.value)}
                      error={fieldErrors.area}
                      placeholder="Ej Logística"
                      className="font-black text-xs tracking-tight"
                    />
                  </div>
                  <Button
                    type="submit"
                    aria-label="Agregar nuevo departamento o área"
                    className="flex h-[52px] w-full shrink-0 items-center justify-center gap-2 rounded-md bg-token-accent-brand px-5 text-white shadow-lg shadow-token-accent-brand/20 sm:w-auto"
                  >
                    <PlusCircleIcon className="h-7 w-7" />
                    Agregar
                  </Button>
                </div>
              </form>
              <div className="mt-4 bg-token-surface-stripe rounded-md border border-token-border-subtle max-h-64 overflow-y-auto no-scrollbar shadow-inner">
                {isAreasLoading ? (
                  <div className="p-6 space-y-3" aria-label="Cargando departamentos">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : areaList.length > 0 ? (
                  <ul className="divide-y divide-token-border-subtle">
                    {areaList.map((area: string) => (
                      <li
                        key={area}
                        className="flex justify-between items-center px-6 py-4 text-sm group/item hover:bg-token-surface-active transition-all"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-1.5 h-1.5 rounded-full bg-token-status-success/40 group-hover/item:bg-token-status-success transition-colors" />
                          <span className="text-[11px] font-black text-token-text-secondary tracking-tight">
                            {area}
                          </span>
                        </div>
                        {area !== "Otros" ? (
                          <button
                            aria-label={`Eliminar área ${area}`}
                            className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-md bg-token-status-error/10 text-token-status-error-text hover:bg-token-status-error hover:text-token-text-onAccent transition-all border border-token-status-error/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-token-border-focus"
                            onClick={() => handleDeleteArea(area)}
                          >
                            <DeleteIcon className="w-4 h-4" />
                          </button>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1.5 typo-ui-badge font-black uppercase tracking-widest text-token-text-tertiary"
                            aria-label="Otros: protegido del sistema, no se puede eliminar"
                          >
                            <ShieldIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            Protegido
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="py-12 text-center">
                    <p className="text-xxs font-black uppercase tracking-[0.4em] text-token-text-tertiary">
                      SIN DEPARTAMENTOS REGISTRADOS
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Tipos de Jornada */}
          {/* Tipos de Jornada */}
          <section className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-token-status-colacion rounded-sm"></div>
              <div>
                <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                  Protocolos de Jornada
                </h4>
                <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                  CONFIGURACIÓN DE CONTRATOS
                </p>
              </div>
            </div>
            <div className="bg-token-surface-card p-6 rounded-md border border-token-border-technical shadow-sm space-y-6">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleAddWorkdayType();
                }}
              >
                <div className="flex items-end gap-3 flex-col sm:flex-row">
                  <div className="flex-1 w-full">
                    <Input
                      label="NUEVO PROTOCOLO/TIPO"
                      id="newWorkdayTypeName"
                      value={newWorkdayTypeName}
                      onChange={(e) => setNewWorkdayTypeName(e.target.value)}
                      error={fieldErrors.workdayType}
                      placeholder="Ej Full-Time"
                      className="font-black text-xs tracking-tight"
                    />
                  </div>
                  <Button
                    type="submit"
                    aria-label="Agregar nuevo protocolo o tipo de jornada"
                    className="flex h-[52px] w-full shrink-0 items-center justify-center gap-2 rounded-md bg-token-status-colacion px-5 text-token-text-onAccent shadow-lg shadow-token-status-colacion/20 sm:w-auto"
                  >
                    <PlusCircleIcon className="h-7 w-7" />
                    Agregar
                  </Button>
                </div>
              </form>
              <div className="mt-4 bg-token-surface-stripe rounded-md border border-token-border-subtle max-h-64 overflow-y-auto no-scrollbar shadow-inner">
                {isWorkdayTypesLoading ? (
                  <div className="p-6 space-y-3" aria-label="Cargando protocolos de jornada">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : workdayTypeList.length > 0 ? (
                  <ul className="divide-y divide-token-border-subtle">
                    {workdayTypeList.map((type: string) => (
                      <li
                        key={type}
                        className="flex justify-between items-center px-6 py-4 text-sm group/item hover:bg-token-surface-active transition-all"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-1.5 h-1.5 rounded-full bg-token-status-colacion/40 group-hover/item:bg-token-status-colacion transition-colors" />
                          <span className="text-[11px] font-black text-token-text-secondary tracking-tight">
                            {type}
                          </span>
                        </div>
                        {!["Artículo 22", "Full-Time", "Part-Time"].includes(type) ? (
                          <button
                            aria-label={`Eliminar protocolo ${type}`}
                            className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-md bg-token-status-error/10 text-token-status-error-text hover:bg-token-status-error hover:text-token-text-onAccent transition-all border border-token-status-error/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-token-border-focus"
                            onClick={() => handleDeleteWorkdayType(type)}
                          >
                            <DeleteIcon className="w-4 h-4" />
                          </button>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1.5 typo-ui-badge font-black uppercase tracking-widest text-token-text-tertiary"
                            aria-label={`${type}: protegido del sistema, no se puede eliminar`}
                          >
                            <ShieldIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            Protegido
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="py-12 text-center">
                    <p className="text-xxs font-black uppercase tracking-[0.4em] text-token-text-tertiary">
                      SIN PROTOCOLOS REGISTRADOS
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Correos */}
          {/* Correos */}
          <section id="alertas-email" tabIndex={-1} className="space-y-6 focus:outline-none">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-token-status-error rounded-sm"></div>
              <div>
                <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                  Central de Alertas Email
                </h4>
                <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                  SUSCRIPCIÓN A REPORTES AUTOMÁTICOS
                </p>
              </div>
            </div>
            <div className="bg-token-surface-card p-6 rounded-md border border-token-border-technical shadow-sm space-y-6">
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleAddEmailRecipient();
                }}
              >
                <div className="flex items-end gap-3 flex-col sm:flex-row">
                  <div className="flex-1 w-full">
                    <Input
                      label="REGISTRAR NUEVO RECEPTOR"
                      id="newEmailRecipient"
                      type="email"
                      value={newEmailRecipient}
                      onChange={(e) => setNewEmailRecipient(e.target.value)}
                      error={fieldErrors.emailRecipient}
                      placeholder="ejemplo@corporativo.cl"
                      className="font-black text-xs tracking-tight"
                    />
                  </div>
                  <Button
                    type="submit"
                    aria-label="Registrar nuevo receptor de correo"
                    className="flex h-[52px] w-full shrink-0 items-center justify-center gap-2 rounded-md bg-token-status-error px-5 text-token-text-onAccent shadow-lg shadow-token-status-error/20 sm:w-auto"
                  >
                    <EnvelopeIcon className="h-6 w-6" />
                    Agregar
                  </Button>
                </div>
              </form>
              <div className="mt-4 bg-token-surface-stripe rounded-md border border-token-border-subtle max-h-64 overflow-y-auto no-scrollbar shadow-inner">
                {isEmailsLoading ? (
                  <div className="p-6 space-y-3" aria-label="Cargando destinatarios de correo">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : emailRecipientsList.length > 0 ? (
                  <ul className="divide-y divide-token-border-subtle">
                    {emailRecipientsList.map((email: string) => (
                      <li
                        key={email}
                        className="flex justify-between items-center px-6 py-4 text-sm group/item hover:bg-token-surface-active transition-all"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-8 h-8 rounded-md bg-token-status-error/10 flex items-center justify-center border border-token-status-error/20 transition-transform group-hover/item:scale-110">
                            <EnvelopeIcon className="w-4 h-4 text-token-status-error-text" />
                          </div>
                          <span className="text-[11px] font-black text-token-text-secondary tracking-tight">
                            {email}
                          </span>
                        </div>
                        <button
                          aria-label={`Eliminar receptor ${email}`}
                          className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-md bg-token-status-error/10 text-token-status-error-text hover:bg-token-status-error hover:text-token-text-onAccent transition-all border border-token-status-error/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-token-border-focus"
                          onClick={() => handleDeleteEmailRecipient(email)}
                        >
                          <DeleteIcon className="w-4 h-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="py-12 text-center">
                    <p className="text-xxs font-black uppercase tracking-[0.4em] text-token-text-tertiary">
                      LISTA DE DIFUSIÓN VACÍA
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Modularidad (Control Interno) */}
          {/* Modularidad (Control Interno) */}
          <section className="flex h-full flex-col gap-6">
            <div className="flex items-center gap-3">
              <div className="w-1 h-6 bg-token-status-warning rounded-sm"></div>
              <div>
                <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                  Modularidad
                </h4>
                <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                  ACTIVAR/DESACTIVAR FUNCIONES EXTENDIDAS
                </p>
              </div>
            </div>
            <div
              className={`flex-1 bg-token-surface-card p-6 rounded-md border ${isControlInternoEnabled ? "border-token-border-technical/80 shadow-[0_0_15px_-5px_var(--token-border-technical)]" : "border-token-border-technical"} shadow-sm space-y-6 transition-all`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="text-[11px] font-black text-token-text-secondary uppercase tracking-wider">
                    Módulo Control Interno
                  </h5>
                  <p className="text-[10px] text-token-text-tertiary font-black uppercase tracking-tight mt-2 max-w-xs leading-relaxed">
                    Habilita funciones adicionales como Libro de Novedades, Medidores y
                    Comunicaciones.
                  </p>
                </div>
                <Switch
                  checked={isControlInternoEnabled}
                  aria-label="Habilitar módulo Control Interno"
                  onChange={(val) => handleToggleControlInterno(val)}
                  size="md"
                />
              </div>

              {isControlInternoEnabled && (
                <div className="p-3 bg-token-status-warning/10 rounded-md border border-token-status-warning/20 animate-in fade-in slide-in-from-top-1 duration-300">
                  <p className="text-xxs font-black text-token-status-warning-text uppercase tracking-widest text-center">
                    FUNCIONES ACTIVAS: LIBRO, MEDIDORES, NOTAS
                  </p>
                </div>
              )}
            </div>
          </section>

          {currentUser?.role === "Super_Administrador" && (
            <section className="flex h-full flex-col gap-6">
              <div className="flex items-center gap-3">
                <div className="w-1 h-6 bg-token-status-info rounded-sm"></div>
                <div>
                  <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                    Reglamento Empresarial
                  </h4>
                  <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                    PDF DINÁMICO POR CLIENTE
                  </p>
                </div>
              </div>
              <div className="flex-1 bg-token-surface-card p-6 rounded-md border border-token-border-technical shadow-sm space-y-6">
                <div className="space-y-3">
                  <label className="text-[10px] font-black uppercase tracking-widest text-token-text-secondary block">
                    Seleccionar PDF de reglamento
                  </label>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(event) => setPolicyFile(event.target.files?.[0] ?? null)}
                    aria-label="Seleccionar PDF de reglamento"
                    className="block w-full text-xs font-bold text-token-text-secondary file:mr-3 file:px-3 file:py-2 file:rounded-sm file:border file:border-token-border-technical file:bg-token-surface-stripe file:text-token-text-primary"
                  />
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button
                    onClick={handleUploadPolicy}
                    disabled={!policyFile || isUploadingPolicy}
                    className="h-10 px-4 bg-token-accent-brand text-white font-black uppercase tracking-widest text-[10px] rounded-sm"
                  >
                    <DocumentArrowUpIcon className="w-4 h-4 mr-2" />
                    {isUploadingPolicy ? "Subiendo..." : "Publicar Reglamento"}
                  </Button>
                  {policyMeta?.url && (
                    <a
                      href={policyMeta.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-4 inline-flex items-center rounded-sm border border-token-border-technical bg-token-surface-stripe text-token-text-primary text-[10px] font-black uppercase tracking-widest"
                    >
                      <DocumentTextIcon className="w-4 h-4 mr-2" />
                      Ver Actual
                    </a>
                  )}
                </div>

                {policyMeta && (
                  <div className="p-4 rounded-sm border border-token-border-subtle bg-token-surface-stripe text-[10px] font-bold text-token-text-secondary uppercase tracking-wide">
                    Archivo activo: {policyMeta.originalName} | Cargado por: {policyMeta.uploadedBy}{" "}
                    | Fecha: {new Date(policyMeta.uploadedAt).toLocaleString("es-CL")}
                  </div>
                )}
              </div>
            </section>
          )}

          {currentUser?.role === "Super_Administrador" && (
            <section className="space-y-6 lg:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-1 h-6 bg-token-accent-brand rounded-sm"></div>
                <div>
                  <h4 className="text-[11px] font-black text-token-text-primary uppercase tracking-[0.2em]">
                    Marca / Logo
                  </h4>
                  <p className="text-xxs font-black text-token-text-tertiary uppercase tracking-widest mt-0.5">
                    LOGO POR CLIENTE · LOGIN
                  </p>
                </div>
              </div>
              <div className="bg-token-surface-card p-5 rounded-md border border-token-border-technical shadow-sm">
                <div className="grid items-start gap-5 md:grid-cols-[220px_1fr]">
                  <div className="space-y-2">
                    <div className="flex h-24 items-center justify-center overflow-hidden rounded-sm border border-token-border-subtle bg-token-surface-stripe px-4">
                      {logoPreviewSrc ? (
                        <img
                          src={logoPreviewSrc}
                          alt="Vista previa del logo"
                          width={brandLogo?.width ?? 512}
                          height={brandLogo?.height ?? 188}
                          className="max-h-16 w-auto max-w-full"
                          decoding="async"
                        />
                      ) : (
                        <span className="px-2 text-center text-xxs font-black uppercase tracking-widest text-token-text-tertiary">
                          Logo por defecto
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-token-text-secondary">
                      {brandLogo
                        ? `${brandLogo.source.kind === "upload" ? "Archivo subido" : "URL remota"} · ${brandLogo.width}×${brandLogo.height} px`
                        : "El login usa el logo empaquetado (512×188)."}
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2.5">
                      <h5 className="text-[10px] font-black uppercase tracking-widest text-token-text-secondary">
                        Origen del logo{" "}
                        <span className="font-bold text-token-text-tertiary">
                          PNG, JPG o WebP · máx. 5 MB · o una URL HTTPS
                        </span>
                      </h5>
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(event) => setLogoFile(event.target.files?.[0] ?? null)}
                          aria-label="Subir imagen de logo"
                          className="block min-w-0 flex-1 text-xs font-bold text-token-text-secondary file:mr-3 file:rounded-sm file:border file:border-token-border-technical file:bg-token-surface-stripe file:px-3 file:py-2 file:text-token-text-primary"
                        />
                        <Button
                          onClick={handleUploadLogo}
                          disabled={!logoFile || isUploadingLogo}
                          className="h-10 shrink-0 rounded-sm bg-token-accent-brand px-4 text-[10px] font-black uppercase tracking-widest text-white"
                        >
                          {isUploadingLogo ? "Subiendo..." : "Publicar logo"}
                        </Button>
                      </div>
                      <div className="flex flex-col gap-2.5 sm:flex-row">
                        <Input
                          value={logoUrlInput}
                          onChange={(event) => setLogoUrlInput(event.target.value)}
                          placeholder="https://cliente.cl/logo.png"
                          aria-label="URL remota HTTPS del logo"
                          className="flex-1"
                        />
                        <Button
                          onClick={handleSaveLogoUrl}
                          disabled={!logoUrlInput.trim() || isSavingLogo}
                          className="h-10 shrink-0 rounded-sm px-4 text-[10px] font-black uppercase tracking-widest"
                        >
                          Guardar URL
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2.5 border-t border-token-border-subtle pt-4">
                      <h5 className="text-[10px] font-black uppercase tracking-widest text-token-text-secondary">
                        Tamaño en el login{" "}
                        <span className="font-bold text-token-text-tertiary">(16–512 px)</span>
                      </h5>
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                        <div className="w-full sm:w-32 sm:shrink-0">
                          <Input
                            type="number"
                            min={16}
                            max={512}
                            value={logoWidthInput}
                            onChange={(event) => setLogoWidthInput(event.target.value)}
                            placeholder="Ancho"
                            aria-label="Ancho del logo (px)"
                          />
                        </div>
                        <div className="w-full sm:w-32 sm:shrink-0">
                          <Input
                            type="number"
                            min={16}
                            max={512}
                            value={logoHeightInput}
                            onChange={(event) => setLogoHeightInput(event.target.value)}
                            placeholder="Alto"
                            aria-label="Alto del logo (px)"
                          />
                        </div>
                        <Button
                          onClick={handleSaveLogoSize}
                          disabled={!brandLogo || isSavingLogo}
                          className="h-10 shrink-0 rounded-sm px-4 text-[10px] font-black uppercase tracking-widest"
                        >
                          Guardar tamaño
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={handleResetLogo}
                          disabled={!brandLogo || isSavingLogo}
                          className="h-10 shrink-0 rounded-sm px-4 text-[10px] font-black uppercase tracking-widest"
                        >
                          Restablecer
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </Card>

      {/* isOpen con !== null: una línea vacía legacy ("") también debe
          poder abrir su confirmación de borrado. */}
      <ConfirmationModal
        isOpen={emailRecipientToDelete !== null}
        onClose={() => setEmailRecipientToDelete(null)}
        onConfirm={handleConfirmDeleteEmailRecipient}
        title="Eliminar Notificación"
        message={`¿Estás seguro de que deseas retirar a '${emailRecipientToDelete || "(línea vacía)"}' de la lista de envíos automáticos?`}
        confirmText="Confirmar Retiro"
        confirmVariant="danger"
      />

      <ConfirmationModal
        isOpen={areaToDelete !== null}
        onClose={() => setAreaToDelete(null)}
        onConfirm={handleConfirmDeleteArea}
        title="Eliminar Departamento"
        message={`¿Estás seguro de que deseas eliminar el área '${areaToDelete || "(línea vacía)"}'? Esta acción no se puede deshacer.`}
        confirmText="Eliminar Área"
        confirmVariant="danger"
      />

      <ConfirmationModal
        isOpen={workdayTypeToDelete !== null}
        onClose={() => setWorkdayTypeToDelete(null)}
        onConfirm={handleConfirmDeleteWorkdayType}
        title="Eliminar Tipo Contrato"
        message={`¿Estás seguro de que deseas eliminar la jornada '${workdayTypeToDelete || "(línea vacía)"}'?`}
        confirmText="Eliminar Tipo"
        confirmVariant="danger"
      />

      <ConfirmationModal
        isOpen={isControlInternoDisableConfirmOpen}
        onClose={() => setIsControlInternoDisableConfirmOpen(false)}
        onConfirm={handleConfirmDisableControlInterno}
        title="Desactivar Control Interno"
        message="Se desactivarán el Libro de Novedades, los Medidores y las Comunicaciones para todos los usuarios. ¿Continuar?"
        confirmText="Desactivar módulo"
        confirmVariant="danger"
      />
    </div>
  );
};

export default GlobalVariablesManagerView;
