import { z } from "zod";
import { ERROR_MESSAGES } from "../../utils/errorMessages";
import { emailField, requiredText } from "./common";

/**
 * Spec 151 (AC6): validación de los agregados de Variables Globales.
 *
 * Estos formularios no tienen schema propio en el backend: viajan como
 * valores de lista dentro de `updateConfig` (`area_list`, `workday_types`,
 * `email_recipients`, `global_max_hours`). Las reglas de aquí replican las
 * que el controller ya aplicaba antes de la spec (texto no vacío, correo
 * válido, horas enteras entre 1 y 168); lo que cambia es el canal de error:
 * junto al campo, no como toast. Por eso no se registran en
 * `FORM_SCHEMA_CONTRACTS` (sin contraparte OpenAPI que espejar).
 *
 * Ojo: `requiredText` solo recorta espacios, no exige contenido. Sin el
 * `min(1)` explícito el vacío/esos espacios pasaban y se persistía una
 * línea vacía en la lista (luego imposible de borrar vía modal).
 */

/** Nombre de un área/departamento nuevo. */
export const addAreaFormSchema = z.object({
  name: requiredText("El área").min(1, ERROR_MESSAGES.required("El área")),
});

/** Nombre de un protocolo/tipo de jornada nuevo. */
export const addWorkdayTypeFormSchema = z.object({
  name: requiredText("El protocolo de jornada").min(
    1,
    ERROR_MESSAGES.required("El protocolo de jornada"),
  ),
});

/** Correo de un destinatario nuevo de la lista de difusión. */
export const addEmailRecipientFormSchema = z.object({
  email: emailField("El correo"),
});

/** Máximo semanal permitido, como texto del input (1–168, igual que antes). */
export const maxWeeklyHoursFormSchema = z.object({
  value: z
    .string({ error: ERROR_MESSAGES.required("Las horas semanales") })
    .trim()
    .min(1, ERROR_MESSAGES.required("Las horas semanales"))
    .refine((value) => /^\d+$/.test(value), ERROR_MESSAGES.invalidNumber())
    .refine(
      (value) => Number.parseInt(value, 10) >= 1,
      ERROR_MESSAGES.minValue("Las horas semanales", 1),
    )
    .refine(
      (value) => Number.parseInt(value, 10) <= 168,
      ERROR_MESSAGES.maxValue("Las horas semanales", 168),
    ),
});

export type AddAreaFormValues = z.input<typeof addAreaFormSchema>;
export type AddWorkdayTypeFormValues = z.input<typeof addWorkdayTypeFormSchema>;
export type AddEmailRecipientFormValues = z.input<typeof addEmailRecipientFormSchema>;
export type MaxWeeklyHoursFormValues = z.input<typeof maxWeeklyHoursFormSchema>;
