# Spec 151: Configuración UI/UX — Variables Globales y Centro de Correos

- Estado: Implementado (2026-12-12)
- Autor: zer0x
- Fecha: 2026-12-12
- ADR relacionado: N/A (reusa ADR-0025 de primitivas de formulario; no introduce invariante nuevo)

## Problema

Recorrido UI/UX en vivo (dic-2026, `localhost:5173`, `#/configuration?tab=variables`
y `?tab=email`) más lectura de código. Las dos pestañas funcionan, pero la
experiencia tiene fricciones verificables:

**Email (`EmailCenter.view.tsx` + `useEmailCenterController.ts`)**

- El estado "SMTP no configurado" se pinta como error grave rojo
  ("ERROR DE ENLACE", `EmailCenter.view.tsx:176-216`) y el CTA de arreglo
  ("Configurar SMTP") está desacoplado del banner, arriba a la derecha.
- El composer dice "LISTO PARA DESPACHAR" (`:331-333`) aunque DESPACHAR está
  deshabilitado por `!status.success` (`:337`): se llena el formulario y recién
  ahí se descubre que no se puede enviar.
- Las reglas de notificación guardan solo con un botón al fondo de la columna,
  sin indicador de cambios sin guardar: cambiar de tab pierde los toggles sin
  aviso. Al activar una regla se auto-asigna el primer destinatario en silencio
  (`useEmailCenterController.ts:111-118`) y el error de validación sale como
  toast con el primer issue (`:129-136`), no junto a la regla.
- Los destinatarios de las reglas se administran en la **otra** pestaña
  (Variables → "Central de Alertas Email") sin que Email lo explique ni enlace:
  con la lista vacía, el selector solo trae "Seleccionar Correo…".

**Variables (`GlobalVariablesManager.view.tsx` + `useGlobalVariablesController.ts`)**

- Validación solo por toast tras el click (vacío, duplicado, correo inválido,
  horas 1–168), nunca inline; los inputs no están en un `<form>`, así que Enter
  no agrega nada.
- El botón de eliminar tiene `opacity-0` hasta hover (`:184,255,328`):
  en touch no existe. Los ítems protegidos (`Otros`, `Artículo 22`, `Full-Time`,
  `Part-Time`) simplemente no muestran botón, sin explicar por qué.
- La vista ignora el `isLoading` del controller: mientras cargan las queries se
  pintan los estados vacíos ("SIN DEPARTAMENTOS REGISTRADOS", "LISTA DE
  DIFUSIÓN VACÍA") como si fueran reales.
- El switch de Modularidad guarda al instante, sin confirmación, aunque apaga
  Libro de Novedades, Medidores y Comunicaciones (`:374-384`).
- En desktop la fila de tamaño del logo queda descompensada (Ancho a la
  izquierda, Alto al centro, botones a la derecha) y Modularidad deja media
  columna vacía; en móvil los botones `+` de solo ícono se estiran a full-width.
- El contenido del usuario se fuerza a mayúsculas visuales (`uppercase`) en
  inputs de área/protocolo, lo que dificulta leer lo que se escribió.

**Modal SMTP (`SmtpConfigModal.view.tsx` + `useSmtpConfigController.ts`)**

- Doble scroll anidado: el cuerpo del modal scrollea (`overflow-y-auto
max-h-[85vh]`) y adentro otro div `max-h-[60vh] overflow-y-auto
no-scrollbar` (`:88,155`). El footer (Probar Correo / Guardar Todo) queda
  fuera de vista sin pista de scroll.
- "Establecer como perfil principal" solo cambia estado local hasta Guardar
  Todo, pero el toast afirma "marcado como activo" (`useSmtpConfigController.ts:302-306`):
  cerrar el modal pierde la marca sin aviso. Cerrar con X, backdrop o Escape
  tampoco confirma el descarte de cambios.
- Copy: "Accediendo al Bóveda de Configuración" (`:123`, error de género).

**Transversal**

- Tres implementaciones del mismo switch: `Switch` (Variables), checkbox peer
  artesanal en `RuleEditor` (`EmailCenter.view.tsx:60-70`) y otro en el modal
  SMTP (`SmtpConfigModal.view.tsx:233-243`), con tamaños distintos. El
  componente compartido ya implementa el contrato a11y de la spec 036
  (`role="switch"`, `aria-label`, `aria-invalid`/`error`, `Switch.tsx`).
- Ruta legacy `#/email-center` exige `email.read` y redirige a `#/configuration`,
  que exige `configs.readSensitive` (`App.tsx:207-222,325-332`): un usuario
  solo con `email.read` pasa el primer guard y rebota en el destino.

## Alcance

Dentro:

- **Email**: banner de estado honesto con tres estados distinguibles
  (configurado-ok, no configurado, error de conexión) y CTA contextual;
  footer del composer consistente con el estado real; reglas con dirty
  tracking, errores inline por regla, confirmación al descartar al cambiar de
  tab; acceso visible a la administración de destinatarios (ancla a la sección
  en Variables); sin auto-asignación silenciosa de destinatario.
- **Variables**: validación inline junto al campo + Enter envía, en horas
  semanales, áreas, protocolos y destinatarios de correo; estados de carga por
  sección (sin falsos vacíos); eliminar siempre visible y táctil, protegidos
  explicados; confirmación al **desactivar** el Módulo Control Interno; fila de
  tamaño del logo agrupada; botones de agregado compactos en móvil.
- **Modal SMTP**: un único scroll con footer siempre visible; `Switch`
  compartido; confirmación de descarte al cerrar con cambios sin guardar;
  copy del estado "principal" honesta ("se aplica al guardar"); corregir
  "la Bóveda".
- **Transversal**: migrar los toggles artesanales al `Switch` compartido;
  contenido del usuario sin `text-transform: uppercase`; alinear el guard de
  la ruta legacy de email con el permiso efectivo de su destino.

Fuera (explícito):

- Cambios de contrato backend, payloads, schemas OpenAPI/SDK o claves de
  configuración: se reutilizan tal cual (`global_max_hours`, `area_list`,
  `workday_types`, `email_recipients`, `is_control_interno_enabled`,
  `EmailRules`, `MultiSmtpConfig`, `SendTestEmail`).
- Rediseño del sistema de diseño (spec 031/ADR-0022) o de los tokens: el estilo
  uppercase de headings se mantiene; solo deja de aplicarse al contenido
  cargado por el usuario.
- Pestañas hermanas (`scheduled-reports`, `master-data`) y el shell de
  `Configuration.view` más allá del ancla de destinatarios.
- Cambios en el modelo de permisos (spec 125): solo se alinea el guard legacy.
- Visibilidad por rol de Reglamento/Logo (solo Super_Administrador): se mantiene.

## Criterios de aceptación

- [ ] AC1: Dado SMTP sin configurar, el banner muestra estado "no configurado"
      (no rojo de error) con CTA "Configurar SMTP" dentro del propio banner; dado
      un error de conexión real muestra error; dado servicio operativo muestra ok.
- [ ] AC2: Con SMTP no operativo, el footer del composer indica que falta
      configurar el servidor y DESPACHAR permanece deshabilitado con el motivo
      alcanzable por lector de pantalla (`aria-describedby` o texto visible);
      nunca dice "LISTO PARA DESPACHO" en ese estado.
- [ ] AC3: Activar una regla no asigna destinatario automáticamente; si la
      regla activa carece de destinatario, el error de `emailRulesFormSchema`
      aparece inline bajo esa regla (no como toast) y nada se guarda.
- [ ] AC4: Las reglas exponen estado "sin guardar" (botón guardar deshabilitado
      sin cambios y con marca visual al editar); cambiar de tab con cambios sin
      guardar abre confirmación (Descartar / Seguir editando) y cancelar conserva
      la edición.
- [ ] AC5: Con la lista de destinatarios vacía, las reglas muestran ayuda
      visible con acción "Administrar destinatarios" que navega a
      `#/configuration?tab=variables` y desplaza/focaliza la sección "Central de
      Alertas Email" (ancla estable).
- [ ] AC6: En Variables, vacío/duplicado/correo inválido/horas fuera de rango
      se reportan inline bajo el campo (`aria-invalid` + mensaje), sin toast como
      único canal; Enter en un input de agregado equivale a pulsar su botón.
- [ ] AC7: Mientras las queries cargan, cada sección de Variables muestra su
      estado de carga (skeleton/spinner) y nunca el texto de lista vacía; el input
      de horas máx. está deshabilitado hasta tener el valor cargado.
- [ ] AC8: El botón eliminar es visible sin hover (también en touch, área
      táctil ≥ 40px) y los ítems protegidos muestran una marca "Protegido" con su
      motivo en el nombre accesible.
- [ ] AC9: Desactivar el Módulo Control Interno exige confirmación que nombra
      las funciones que se apagan (Libro, Medidores, Notas/Comunicaciones);
      cancelar deja el switch como estaba.
- [ ] AC10: El modal SMTP tiene un único contenedor con scroll y el footer
      (Probar Correo / Cerrar / Guardar Todo) es visible sin scrollear en un
      viewport de 800px de alto; el centro de scroll no contiene scrollbars
      anidados ni contenido cortado sin affordance.
- [ ] AC11: Cerrar el modal SMTP (X, backdrop o Escape) con cambios sin guardar
      pide confirmación de descarte; la acción "principal" se rotula como
      "se aplica al guardar" y su toast no afirma persistencia.
- [ ] AC12: Reglas de notificación y toggle SSL/TLS usan el `Switch`
      compartido (`role="switch"`), sin markup de toggle artesanal duplicado; el
      comportamiento puerto↔TLS del modal se conserva.
- [ ] AC13: El contenido cargado por el usuario (nombres de área/protocolo en
      listas, mensaje del composer) se muestra sin transformación a mayúsculas;
      se corrige "al Bóveda" por "a la Bóveda".
- [ ] AC14: En desktop la fila Ancho/Alto del logo se renderiza agrupada
      (campos adyacentes, botones a continuación, sin hueco intermedio) y en
      móvil (390px) los botones icon-only de agregar no ocupan el 100% del ancho.
- [ ] AC15: La ruta legacy de email exige el mismo permiso efectivo que su
      destino `configs.readSensitive`, de modo que ningún usuario pasa un guard
      para rebotar en el siguiente.

## Restricciones

- Constitución I: sin cambios de contrato; no se regenera `swagger.json` ni el
  SDK (verificar con `npm run check:sdk` que sigue verde).
- Constitución IV: ratchet lint 0/0, sin `any` nuevo en `src/`, tests primero
  (TDD por tarea).
- Spec 036/ADR-0025: los formularios de Email/SMTP ya validan inline; esta
  spec extiende ese patrón a Variables y al guardado de reglas, y reutiliza el
  `Switch` con su contrato a11y. Sin ADR nuevo: no se crea invariante nuevo.
- `Configuration.view.tsx` y `EmailCenter.view.tsx` están marcados
  `UI-PROTECTED: EDIT ONLY WITH HUMAN APPROVAL`: la aprobación de esta spec
  por el mantenedor es esa aprobación; no se tocan otras superficies protegidas.
- Guardrails existentes (`tabSystemGuardrails`, `responsiveViewportGuardrails`,
  `frontendAuditGuardrails`, `formTableGuardrails`) deben seguir verdes; si un
  AC exige relajar uno, se justifica en el PR y no se sube el ratchet.
- Orden de implementación por riesgo: primero estados/validación (bajo riesgo),
  después dirty/cancelación cruzada (medio), modal al final.

## Trazabilidad

- Tests que lo probarán: unitarios de vistas/controllers en
  `frontend/src/tests/features/configuration/` (nuevos o extendidos:
  estados de Email, reglas dirty/inline, formularios de Variables, carga,
  protegidos, confirmaciones, modal SMTP) + `npm run validate:ci` frontend.
  Historias de Storybook para los estados nuevos del modal SMTP y de las
  reglas (workflow `storybook-workflow`), con smoke + axe.
- Docs a actualizar: ninguna fuera de esta spec (sin contrato nuevo); el
  avance se marca en `tasks.md`. Specs relacionadas: 031 (UI/UX), 036
  (formularios), 119 (correo/reportes), 125 (permisos de rutas).
