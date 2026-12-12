import { useEffect, useState } from "react";
import { useToasts } from "../../../hooks/useToasts";
import { useEmployees } from "../../../hooks/useEmployees";
import { useAuth } from "../../../hooks/useAuth";
import { configService } from "../../../services/configService";
import {
  useGlobalMaxWeeklyHoursQuery,
  useAreaListQuery,
  useWorkdayTypeListQuery,
  useEmailRecipientsListQuery,
  useControlInternoEnabledQuery,
  useBrandLogoQuery,
} from "../../../hooks/queries/useConfigQuery";
import { useConfigMutations } from "../../../hooks/useConfigMutations";
import type { BrandLogo as BrandLogoValue } from "../../../services/configService";
import {
  addAreaFormSchema,
  addEmailRecipientFormSchema,
  addWorkdayTypeFormSchema,
  maxWeeklyHoursFormSchema,
} from "../../../schemas/forms/globalVariables";

/** Errores de validación junto a cada campo de Variables (spec 151 AC6). */
export interface GlobalVariableFieldErrors {
  maxHours?: string;
  area?: string;
  workdayType?: string;
  emailRecipient?: string;
}

export const useGlobalVariablesController = () => {
  const { data: globalMaxWeeklyHours = 44, isLoading: isMaxHoursLoading } =
    useGlobalMaxWeeklyHoursQuery();

  const { data: areaListArr = [], isLoading: isAreasLoading } = useAreaListQuery();

  const { data: workdayTypeListArr = [], isLoading: isWorkdayTypesLoading } =
    useWorkdayTypeListQuery();

  const { data: emailRecipientsListArr = [], isLoading: isEmailsLoading } =
    useEmailRecipientsListQuery();

  const { data: isControlInternoEnabled = true, isLoading: isControlInternoLoading } =
    useControlInternoEnabledQuery();

  const { data: brandLogo, refetch: refetchBrandLogo } = useBrandLogoQuery();

  const { updateConfig } = useConfigMutations();

  const { employees } = useEmployees();

  const { currentUser } = useAuth();

  const { addToast } = useToasts();

  const areaList = areaListArr || [];

  const workdayTypeList = workdayTypeListArr || [];

  const emailRecipientsList = emailRecipientsListArr || [];

  const isLoading =
    isMaxHoursLoading ||
    isAreasLoading ||
    isWorkdayTypesLoading ||
    isEmailsLoading ||
    isControlInternoLoading;

  const [maxWeeklyHoursInputValue, setMaxWeeklyHoursInputValue] = useState<string>("");

  const [newAreaName, setNewAreaName] = useState("");

  const [areaToDelete, setAreaToDelete] = useState<string | null>(null);

  const [newWorkdayTypeName, setNewWorkdayTypeName] = useState("");

  const [workdayTypeToDelete, setWorkdayTypeToDelete] = useState<string | null>(null);

  const [newEmailRecipient, setNewEmailRecipient] = useState("");

  const [emailRecipientToDelete, setEmailRecipientToDelete] = useState<string | null>(null);

  const [policyFile, setPolicyFile] = useState<File | null>(null);

  const [policyMeta, setPolicyMeta] = useState<{
    url: string;
    originalName: string;
    size: number;
    uploadedAt: string;
    uploadedBy: string;
  } | null>(null);

  const [isUploadingPolicy, setIsUploadingPolicy] = useState(false);

  const [logoFile, setLogoFile] = useState<File | null>(null);

  const [logoUrlInput, setLogoUrlInput] = useState("");

  const [logoWidthInput, setLogoWidthInput] = useState("512");

  const [logoHeightInput, setLogoHeightInput] = useState("188");

  const [isUploadingLogo, setIsUploadingLogo] = useState(false);

  const [isSavingLogo, setIsSavingLogo] = useState(false);

  // Spec 151 AC6: errores de campo (antes solo toast tras el click).
  const [fieldErrors, setFieldErrors] = useState<GlobalVariableFieldErrors>({});

  // Spec 151 AC9: apagar el módulo pide confirmación antes de persistir.
  const [isControlInternoDisableConfirmOpen, setIsControlInternoDisableConfirmOpen] =
    useState(false);

  useEffect(() => {
    if (!isLoading) {
      setMaxWeeklyHoursInputValue(String(globalMaxWeeklyHours));
    }
  }, [globalMaxWeeklyHours, isLoading]);

  useEffect(() => {
    if (brandLogo) {
      setLogoWidthInput(String(brandLogo.width));
      setLogoHeightInput(String(brandLogo.height));
    } else if (brandLogo === null) {
      setLogoWidthInput("512");
      setLogoHeightInput("188");
    }
  }, [brandLogo]);

  useEffect(() => {
    configService
      .getPublicCompanyPolicy()
      .then((meta) => setPolicyMeta(meta))
      .catch(() => undefined);
  }, []);

  const handleUploadPolicy = async () => {
    if (!policyFile) {
      addToast("Selecciona un PDF antes de subirlo.", "warning");
      return;
    }

    if (policyFile.type !== "application/pdf") {
      addToast("Solo se permiten archivos PDF.", "error");
      return;
    }

    try {
      setIsUploadingPolicy(true);
      const result = await configService.uploadCompanyPolicy(policyFile);
      setPolicyMeta(result);
      setPolicyFile(null);
      addToast("Reglamento actualizado correctamente.", "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo actualizar el reglamento";
      addToast(message, "error");
    } finally {
      setIsUploadingPolicy(false);
    }
  };

  const parseLogoSize = (): { width: number; height: number } | null => {
    const width = Number.parseInt(logoWidthInput, 10);
    const height = Number.parseInt(logoHeightInput, 10);
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 16 ||
      height < 16 ||
      width > 512 ||
      height > 512
    ) {
      addToast("El ancho y alto deben ser enteros entre 16 y 512 píxeles.", "error");
      return null;
    }
    return { width, height };
  };

  const handleUploadLogo = async () => {
    if (!logoFile) {
      addToast("Selecciona una imagen antes de subirla.", "warning");
      return;
    }
    if (!["image/png", "image/jpeg", "image/webp"].includes(logoFile.type)) {
      addToast("Solo se permiten imágenes PNG, JPG o WebP.", "error");
      return;
    }
    try {
      setIsUploadingLogo(true);
      await configService.uploadBrandLogo(logoFile);
      setLogoFile(null);
      await refetchBrandLogo();
      addToast("Logo actualizado correctamente.", "success");
    } catch (error) {
      addToast(error instanceof Error ? error.message : "No se pudo actualizar el logo", "error");
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleSaveLogoUrl = async () => {
    const size = parseLogoSize();
    if (!size) return;
    const ref = logoUrlInput.trim();
    if (!ref.startsWith("https://")) {
      addToast("La URL del logo debe usar HTTPS.", "error");
      return;
    }
    try {
      setIsSavingLogo(true);
      const value: BrandLogoValue = { source: { kind: "url", ref }, ...size };
      await updateConfig({ key: "branding_logo", value });
      setLogoUrlInput("");
      await refetchBrandLogo();
    } catch {
      // updateConfig ya muestra el toast de error.
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handleSaveLogoSize = async () => {
    const size = parseLogoSize();
    if (!size || !brandLogo) return;
    try {
      setIsSavingLogo(true);
      const value: BrandLogoValue = { source: brandLogo.source, ...size };
      await updateConfig({ key: "branding_logo", value });
      await refetchBrandLogo();
    } catch {
      // updateConfig ya muestra el toast de error.
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    try {
      setIsSavingLogo(true);
      await updateConfig({ key: "branding_logo", value: null });
      await refetchBrandLogo();
    } catch {
      // updateConfig ya muestra el toast de error.
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handleSaveGlobalMaxHours = async () => {
    const parsed = maxWeeklyHoursFormSchema.safeParse({ value: maxWeeklyHoursInputValue });
    if (!parsed.success) {
      setFieldErrors((prev) => ({ ...prev, maxHours: parsed.error.issues[0]?.message }));
      return;
    }
    setFieldErrors((prev) => ({ ...prev, maxHours: undefined }));
    const newMaxHours = parseInt(parsed.data.value, 10);
    try {
      await updateConfig({ key: "global_max_hours", value: newMaxHours });
    } catch {
      // updateConfig ya muestra el toast de error.
    }
  };

  const handleAddArea = async () => {
    const parsed = addAreaFormSchema.safeParse({ name: newAreaName });
    if (!parsed.success) {
      setFieldErrors((prev) => ({ ...prev, area: parsed.error.issues[0]?.message }));
      return;
    }
    const trimmedArea = parsed.data.name;
    if (areaList.some((area: string) => area.toLowerCase() === trimmedArea.toLowerCase())) {
      setFieldErrors((prev) => ({ ...prev, area: "El área ya existe." }));
      return;
    }
    setFieldErrors((prev) => ({ ...prev, area: undefined }));
    const newList = [...areaList, trimmedArea];
    try {
      await updateConfig({ key: "area_list", value: newList });
      setNewAreaName("");
    } catch {
      // updateConfig ya muestra el toast de error; preservar input.
    }
  };

  const handleDeleteArea = (area: string) => {
    const isUsed = employees.some((emp) => emp.area === area);
    if (isUsed) {
      addToast("No se puede eliminar. El área está en uso por uno o más empleados.", "error");
      return;
    }
    setAreaToDelete(area);
  };

  const handleConfirmDeleteArea = async () => {
    // !== null (no truthy): una línea vacía legacy ("") también se borra.
    if (areaToDelete === null) return;
    const newList = areaList.filter((area: string) => area !== areaToDelete);
    try {
      await updateConfig({ key: "area_list", value: newList });
      setAreaToDelete(null);
    } catch {
      // updateConfig ya muestra el toast de error.
    }
  };

  const handleAddWorkdayType = async () => {
    const parsed = addWorkdayTypeFormSchema.safeParse({ name: newWorkdayTypeName });
    if (!parsed.success) {
      setFieldErrors((prev) => ({ ...prev, workdayType: parsed.error.issues[0]?.message }));
      return;
    }
    const trimmedType = parsed.data.name;
    if (workdayTypeList.some((type: string) => type.toLowerCase() === trimmedType.toLowerCase())) {
      setFieldErrors((prev) => ({ ...prev, workdayType: "El tipo de jornada ya existe." }));
      return;
    }
    setFieldErrors((prev) => ({ ...prev, workdayType: undefined }));
    const newList = [...workdayTypeList, trimmedType];
    try {
      await updateConfig({ key: "workday_types", value: newList });
      setNewWorkdayTypeName("");
    } catch {
      // updateConfig ya muestra el toast de error; preservar input.
    }
  };

  const handleDeleteWorkdayType = (type: string) => {
    const isUsed = employees.some((emp) => emp.workdayType === type);
    if (isUsed) {
      addToast(
        "No se puede eliminar. El tipo de jornada está en uso por uno o más empleados.",
        "error",
      );
      return;
    }
    setWorkdayTypeToDelete(type);
  };

  const handleConfirmDeleteWorkdayType = async () => {
    if (workdayTypeToDelete === null) return;
    const newList = workdayTypeList.filter((type: string) => type !== workdayTypeToDelete);
    try {
      await updateConfig({ key: "workday_types", value: newList });
      setWorkdayTypeToDelete(null);
    } catch {
      // updateConfig ya muestra el toast de error.
    }
  };

  const handleAddEmailRecipient = async () => {
    const parsed = addEmailRecipientFormSchema.safeParse({ email: newEmailRecipient });
    if (!parsed.success) {
      setFieldErrors((prev) => ({ ...prev, emailRecipient: parsed.error.issues[0]?.message }));
      return;
    }
    const trimmedEmail = parsed.data.email;
    if (
      emailRecipientsList.some(
        (email: string) => email.toLowerCase() === trimmedEmail.toLowerCase(),
      )
    ) {
      setFieldErrors((prev) => ({
        ...prev,
        emailRecipient: "Este correo electrónico ya está en la lista.",
      }));
      return;
    }
    setFieldErrors((prev) => ({ ...prev, emailRecipient: undefined }));
    const newList = [...emailRecipientsList, trimmedEmail];
    try {
      await updateConfig({ key: "email_recipients", value: newList });
      setNewEmailRecipient("");
    } catch {
      // updateConfig ya muestra el toast de error; preservar input.
    }
  };

  const handleDeleteEmailRecipient = (email: string) => {
    setEmailRecipientToDelete(email);
  };

  const handleConfirmDeleteEmailRecipient = async () => {
    if (emailRecipientToDelete === null) return;
    const newList = emailRecipientsList.filter((email: string) => email !== emailRecipientToDelete);
    try {
      await updateConfig({ key: "email_recipients", value: newList });
      setEmailRecipientToDelete(null);
    } catch {
      // updateConfig ya muestra el toast de error.
    }
  };

  // Escribir en un campo limpia su error inline (spec 151 AC6); los nombres
  // públicos se conservan para la vista y los tests existentes.
  const clearFieldError = (key: keyof GlobalVariableFieldErrors) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleMaxWeeklyHoursInputChange = (value: string) => {
    setMaxWeeklyHoursInputValue(value);
    clearFieldError("maxHours");
  };

  const handleNewAreaNameChange = (value: string) => {
    setNewAreaName(value);
    clearFieldError("area");
  };

  const handleNewWorkdayTypeNameChange = (value: string) => {
    setNewWorkdayTypeName(value);
    clearFieldError("workdayType");
  };

  const handleNewEmailRecipientChange = (value: string) => {
    setNewEmailRecipient(value);
    clearFieldError("emailRecipient");
  };

  // Spec 151 AC9: encender es inmediato; apagar pide confirmación porque
  // deshabilita Libro de Novedades, Medidores y Comunicaciones.
  const handleToggleControlInterno = (next: boolean) => {
    if (!next) {
      setIsControlInternoDisableConfirmOpen(true);
      return;
    }
    updateConfig({ key: "is_control_interno_enabled", value: true }).catch(() => undefined);
  };

  const handleConfirmDisableControlInterno = async () => {
    setIsControlInternoDisableConfirmOpen(false);
    try {
      await updateConfig({ key: "is_control_interno_enabled", value: false });
    } catch {
      // updateConfig ya muestra el toast de error.
    }
  };

  const logoPreviewSrc = !brandLogo
    ? null
    : brandLogo.source.kind === "upload"
      ? (brandLogo.url ?? null)
      : brandLogo.source.ref;

  return {
    globalMaxWeeklyHours,
    isMaxHoursLoading,
    areaListArr,
    isAreasLoading,
    workdayTypeListArr,
    isWorkdayTypesLoading,
    emailRecipientsListArr,
    isEmailsLoading,
    isControlInternoEnabled,
    isControlInternoLoading,
    brandLogo,
    refetchBrandLogo,
    updateConfig,
    employees,
    currentUser,
    addToast,
    areaList,
    workdayTypeList,
    emailRecipientsList,
    isLoading,
    maxWeeklyHoursInputValue,
    setMaxWeeklyHoursInputValue: handleMaxWeeklyHoursInputChange,
    newAreaName,
    setNewAreaName: handleNewAreaNameChange,
    areaToDelete,
    setAreaToDelete,
    newWorkdayTypeName,
    setNewWorkdayTypeName: handleNewWorkdayTypeNameChange,
    workdayTypeToDelete,
    setWorkdayTypeToDelete,
    newEmailRecipient,
    setNewEmailRecipient: handleNewEmailRecipientChange,
    fieldErrors,
    handleToggleControlInterno,
    isControlInternoDisableConfirmOpen,
    setIsControlInternoDisableConfirmOpen,
    handleConfirmDisableControlInterno,
    emailRecipientToDelete,
    setEmailRecipientToDelete,
    policyFile,
    setPolicyFile,
    policyMeta,
    setPolicyMeta,
    isUploadingPolicy,
    setIsUploadingPolicy,
    logoFile,
    setLogoFile,
    logoUrlInput,
    setLogoUrlInput,
    logoWidthInput,
    setLogoWidthInput,
    logoHeightInput,
    setLogoHeightInput,
    isUploadingLogo,
    setIsUploadingLogo,
    isSavingLogo,
    setIsSavingLogo,
    handleUploadPolicy,
    parseLogoSize,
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
  };
};

export type GlobalVariablesManagerController = ReturnType<typeof useGlobalVariablesController>;
