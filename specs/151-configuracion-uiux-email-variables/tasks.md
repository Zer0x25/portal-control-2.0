# Tareas 151: Configuración UI/UX — Variables Globales y Centro de Correos

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.
Tests en rojo antes que implementación (TDD); marcar `[x]` al cerrar cada una.

- [x] T1: Tests base de EmailCenter — banner triestado, footer del composer y DESPACHAR deshabilitado con motivo (AC1, AC2)
- [x] T2: Tests base de reglas — sin auto-asignación, error inline por regla, dirty sin guardar (AC3, AC4)
- [x] T3: Discriminante de estado SMTP en controller/servicio y banner honesto con CTA contextual + footer consistente (AC1, AC2)
- [x] T4: Reglas: snapshot y dirty, errores por path desde `emailRulesFormSchema`, retiro de la auto-asignación (AC3, AC4) — sin toast de primer issue
- [x] T5: `RuleEditor` sobre el `Switch` compartido (`role="switch"`), conservando reveal animado del selector (AC12)
- [x] T6: Corte de tab con confirmación si hay reglas sin guardar: flag dirty hacia el contenedor de Configuración y `ConfirmationModal` en el cambio de tab (AC4)
- [x] T7: Ancla de destinatarios: `id` en "Central de Alertas Email" + acción "Administrar destinatarios" desde las reglas con lista vacía (o siempre visible) que navega y focaliza la sección (AC5)
- [x] T8: Tests base de Variables — validación por toast, Enter inerte, falsos vacíos en carga, borrar invisible, switch sin confirmación (AC6, AC7, AC8, AC9)
- [x] T9: Schemas/formularios de agregado en Variables (área, protocolo, correo, horas) con error inline y Enter = enviar, payloads intactos (AC6)
- [x] T10: Estados de carga por sección en Variables consumiendo el `isLoading` del controller (AC7)
- [x] T11: Borrar siempre visible y táctil; protegidos con marca "Protegido" y motivo accesible (AC8)
- [x] T12: Confirmación al desactivar el Módulo Control Interno nombrando las funciones que se apagan (AC9)
- [x] T13: Tests base del modal SMTP — scroll anidado/footer oculto, cierre sin confirmar, toast de principal (AC10, AC11, AC12)
- [x] T14: Modal SMTP: scroll único con footer siempre visible, toggle SSL/TLS sobre `Switch`, `requestClose` con confirmación de descarte (X/backdrop/Escape) y copy "principal al guardar" / "a la Bóveda" (AC10, AC11, AC12, AC13)
- [x] T15: Limpieza transversal: sin `uppercase` en contenido de usuario (listas de Variables, textarea del composer) (AC13)
- [x] T16: Responsive: fila Ancho/Alto del logo agrupada y botones `+` compactos en móvil, verificados a 390px (AC14)
- [x] T17: Guard de ruta legacy `EMAIL_CENTER` alineado a `configs.readSensitive` (AC15)
- [x] T18: Historias de Storybook de los estados nuevos (banner no-configurado, regla con error, modal SMTP) con smoke + axe (AC1, AC3, AC10)
- [x] T19: Correr `npm run check`, `npm run lint`, `npm run check:sdk` y `npm run validate:ci` en frontend; `npm run spec:check` y `npm run docs:check` en raíz; `npm run preflight -- --pr` antes de PR
- [x] T20: Actualizar esta spec (estado → Implementado) al cerrar; sin ADR nuevo por reutilizar ADR-0025
