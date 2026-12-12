# Plan 151: Configuración UI/UX — Variables Globales y Centro de Correos

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

Implementación 100% frontend, por capas de riesgo, sin tocar contratos. La
aprobación humana de esta spec habilita los archivos `UI-PROTECTED` de las dos
pestañas (no otras superficies protegidas).

1. **Baseline en rojo (TDD)**: extender tests de vistas/controllers de
   `frontend/src/tests/features/configuration/` para fijar los AC1–AC15 contra
   el código actual (estados de banner, footer del composer, validación por
   toast, loading, modal). Se trabaja contra la API pública actual de cada
   controller; los tests se ajustan solo cuando una tarea cambia esa API.
2. **Email — estados honestos y reglas (AC1–AC5, AC12, AC13 parcial)**:
   `emailService.verifyStatus()` ya distingue "no configurado" en el mensaje;
   el controller lo tipifica en un discriminante
   (`ok | unconfigured | error`) sin cambiar el servicio — si el mensaje no
   basta para discriminar, se extiende el tipo de retorno del servicio como
   campo aditivo opcional, sin tocar payloads. Banner con CTA contextual;
   footer del composer derivado del mismo discriminante. Reglas: dirty contra
   snapshot cargado, errores mapeados por path (`autoCloseShift.recipient`,…)
   desde `emailRulesFormSchema` en vez de `issues[0]` con toast, `RuleEditor`
   sobre el `Switch` compartido, retiro de la auto-asignación, y enlace a
   destinatarios vía ancla (`id="alertas-email"` + `scrollIntoView`/focus en
   Variables al montar con hash). El aviso al cambiar de tab con reglas dirty
   se implementa subiendo el flag `rulesDirty` al contenedor de Configuración
   (callback opcional) y cortando `handleTabChange` con `ConfirmationModal`
   en `Configuration.view.tsx` — único toque al shell, mínimo y testeable.
3. **Variables — formularios, carga y borrado (AC6–AC9, AC14)**:
   convertir cada agregado (área, protocolo, correo) y las horas máx. en
   `<form onSubmit>` con error inline por campo; la validación se mueve del
   controller a un schema zod por form en `schemas/forms/` reusando
   `ERROR_MESSAGES`, o queda como error de campo devuelto por el controller
   tipificado (`fieldErrors`), manteniendo el patrón `useAppForm` de la spec 036. Enter nace gratis al ser `<form>`. La vista consume el `isLoading`
   que el controller ya expone y pinta skeleton por sección. Eliminar deja de
   ser `opacity-0`; protegidos muestran `Badge`/lock con motivo. Apagar
   Control Interno abre `ConfirmationModal` antes de llamar `updateConfig`.
   Fila de tamaño del logo: envolver cada `Input` en contenedor de ancho fijo
   (el `className` del `Input` no acota el wrapper flex) y agrupar botones.
4. **Modal SMTP (AC10–AC13)**: quitar el scroll interno del form; el cuerpo
   scrollea una sola vez y el footer va en flujo normal al final del único
   scroll (o `sticky bottom-0` dentro de ese scroll). Toggle SSL/TLS al
   `Switch` compartido conservando el sync puerto↔seguro del controller.
   Descarte con cambios: el controller ya tiene Escape propio; se unifica el
   cierre en un `requestClose` del controller (dirty = valores vivos ≠
   cargados/perfiles locales ≠ snapshot al abrir) usado por X, backdrop
   (`CinematicModal.onClose`) y footer, con `ConfirmationModal` de descarte.
   Copy: "principal al guardar" + fix "a la Bóveda".
5. **Transversal y cierre (AC14, AC15)**: alinear el guard de la ruta legacy
   `EMAIL_CENTER` a `configs.readSensitive` en `App.tsx`; retirar
   `uppercase` del contenido de usuario (listas de Variables, textarea del
   composer) conservando el uppercase de headings/etiquetas del sistema.
   Historias de Storybook para estados nuevos (banner no-configurado, reglas
   con error inline, modal SMTP con/sin cambios) siguiendo `storybook-workflow`.

## Archivos a tocar

| Archivo                                                                                     | Cambio                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/features/configuration/views/EmailCenter.view.tsx`                            | AC1, AC2, AC5: banner triestado con CTA, footer honesto, ayuda+enlace a destinatarios; AC12: `RuleEditor` sobre `Switch`; AC13: textarea sin uppercase                                                               |
| `frontend/src/features/configuration/hooks/useEmailCenterController.ts`                     | AC1: discriminante de estado; AC3: sin auto-asignación, errores por path; AC4: snapshot+dirty de reglas                                                                                                              |
| `frontend/src/features/configuration/views/Configuration.view.tsx`                          | AC4: corte de tab con confirmación si hay reglas dirty (toque mínimo al shell)                                                                                                                                       |
| `frontend/src/features/configuration/containers/Configuration.container.tsx`                | AC4: cablea el aviso de dirty entre Email y el cambio de tab                                                                                                                                                         |
| `frontend/src/features/configuration/views/GlobalVariablesManager.view.tsx`                 | AC6: forms con error inline; AC7: skeletons por sección; AC8: borrar visible + protegidos; AC9: confirmación al desactivar; AC13: listas sin uppercase; AC14: fila del logo agrupada, botones `+` compactos en móvil |
| `frontend/src/features/configuration/hooks/useGlobalVariablesController.ts`                 | AC6: errores de campo tipificados (y/o schemas nuevos); AC9: gate de confirmación para apagar Control Interno                                                                                                        |
| `frontend/src/features/configuration/components/GlobalVariablesView.tsx`                    | AC5: ancla `id="alertas-email"` y foco/scroll al llegar con el hash                                                                                                                                                  |
| `frontend/src/features/configuration/components/SmtpConfigModal.view.tsx`                   | AC10: scroll único; AC11: cierre vía `requestClose`, copy "principal al guardar", "a la Bóveda"; AC12: toggle SSL/TLS sobre `Switch`                                                                                 |
| `frontend/src/features/configuration/hooks/useSmtpConfigController.ts`                      | AC11: dirty vs snapshot al abrir + `requestClose`; copy del toast de perfil principal                                                                                                                                |
| `frontend/src/features/configuration/containers/EmailCenter.container.tsx`                  | AC4: reporta `rulesDirty` hacia arriba (callback opcional, default no-op)                                                                                                                                            |
| `frontend/src/schemas/forms/` (nuevo: `globalVariables.ts` o extensión de `smtp.ts`)        | AC6: schemas de agregado (área/protocolo/correo/horas) con `ERROR_MESSAGES`                                                                                                                                          |
| `frontend/src/App.tsx`                                                                      | AC15: guard de ruta legacy `EMAIL_CENTER` a `configs.readSensitive`                                                                                                                                                  |
| `frontend/src/services/emailService.ts`                                                     | AC1 solo si el mensaje actual no discrimina: campo aditivo opcional de estado, sin cambio de payload                                                                                                                 |
| `frontend/src/tests/features/configuration/*`                                               | Tests AC1–AC15 (nuevos/extendidos)                                                                                                                                                                                   |
| `frontend/src/features/configuration/components/SmtpConfigModal.view.stories.tsx`           | AC10–AC12: variantes con cambios/errores para revisión visual y axe                                                                                                                                                  |
| `frontend/src/features/configuration/views/*.stories.tsx` (nuevas, si el workflow las pide) | AC1–AC5: estados de banner y reglas                                                                                                                                                                                  |

## Contratos afectados

Ninguno. No se modifican rutas HTTP, schemas backend, `swagger.json`,
`frontend/src/types/api-schema.ts` ni payloads (`global_max_hours`,
`area_list`, `workday_types`, `email_recipients`, `is_control_interno_enabled`,
`branding_logo`, `EmailRules`, `MultiSmtpConfig`, `SendTestEmail` se mantienen
byte a byte a nivel wire). La única salvedad posible es un campo aditivo de
solo lectura en el retorno de `verifyStatus` en el frontend (AC1), que no
viaja a la red. Perfiles SMTP y reglas ya validan con los schemas de la spec
036 (`schemas/forms/smtp.ts`); los schemas nuevos de Variables replican reglas
que hoy viven en el controller (correos válidos, horas 1–168), sin divergencia
declarada nueva respecto del backend.

## Riesgos y rollback

- **Doble Escape en el modal SMTP**: el controller escucha Escape y
  `CinematicModal` también cierra por backdrop; unificar en `requestClose`
  evita cierre doble y el descarte sin confirmar. Riesgo cubierto por test del
  controller (AC11).
- **Tests que buscan `checkbox`**: migrar toggles a `Switch` cambia el rol a
  `switch`; tests existentes de reglas/SMTP deben actualizarse a
  `getByRole("switch")` (es el contrato correcto según spec 036 AC3).
- **Dirty de reglas al cambiar de tab**: si el cableado container↔tabs resulta
  invasivo, el fallback es reducir AC4 a marca visual + botón sticky sin corte
  de tab (degradación explícita, nunca silenciosa).
- **Ancla de destinatarios**: el router es hash (`#/configuration?tab=…`); el
  hash de sección debe convivir sin romper `useSearchParams`. Se usa
  `location.hash` interno post-`?tab=` o estado de navegación; verificar que
  `tabSystemGuardrails` no lo prohíba.
- **Forms inline en Variables**: riesgo de divergir de las validaciones de
  uso-en-empleados (área/protocolo en uso) que dependen de datos cargados; se
  conservan en el controller como error de campo, no solo en el schema.
- **Rollback**: cada tarea es un commit independiente y revertible; sin
  migración de datos ni de contrato, revertir restaura el comportamiento
  anterior sin efectos persistentes (los datos ya guardados siguen válidos).

## Verificación

```bash
# desde la raíz del repo
npm run spec:check
npm run docs:check

# frontend (desde frontend/)
npx vitest run src/tests/features/configuration/
npm run check
npm run lint
npm run check:sdk        # debe seguir verde: sin cambio de contrato
npm run validate:ci      # suite frontend completa

# cierre
npm run preflight -- --pr
```

Verificación manual/visual (workflow `storybook-workflow`): historias nuevas
del modal SMTP y de EmailCenter en tres estados; captura 1440px y 390px de
`?tab=variables` (fila del logo, botones `+`) y `?tab=email` (banner sin
configurar, sin lista de destinatarios) contra el staging local.
