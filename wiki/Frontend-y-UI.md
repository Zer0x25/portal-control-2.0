# Frontend y UI

## Stack

| Pieza         | Tecnología                                                            |
| :------------ | :-------------------------------------------------------------------- |
| UI            | React 19 + TypeScript, Vite 8, React Router 8                         |
| Estilos       | Tailwind CSS 4, tokens semánticos y design system propio              |
| Estado remoto | TanStack Query 5 (persistencia selectiva en IndexedDB)                |
| Estado local  | Zustand 5 para sesión, tema, toasts, progreso y señales transversales |
| Formularios   | `useAppForm` + Zod 4 + primitivas certificadas                        |
| Tablas        | TanStack Table/Virtual con `DataTable`, `ReportTable` y paginación    |
| Tiempo real   | Socket.IO client                                                      |
| Catálogo      | Storybook 10 con addons de a11y, docs y Vitest                        |
| Calidad       | Vitest 5, Testing Library, MSW, Playwright, axe-core, Lighthouse      |

## Estructura

```txt
frontend/src/
  features/<dominio>/
    components/   # UI interna del dominio
    containers/   # composición de hooks, efectos y vistas
    views/        # presentación pura por props
    hooks/        # datos (use*Data) y controladores (use*Controller)
  components/ui/  # primitivas certificadas del design system
  components/layout/
  hooks/          # hooks compartidos y de shell
  services/       # apiClient y servicios por dominio
  store/          # slices Zustand
  lib/            # queryKeys, queryCache, utilidades de datos
  router/         # ProtectedRoute y notificaciones de acceso
```

La regla de dependencias es **views → props, containers → hooks, hooks → services**. Una `view` no importa servicios, clientes HTTP, stores ni navegación; un `container` mantiene una sola raíz JSX y conecta datos con presentación.

## Capas y guardrails

| Capa          | Puede                                              | No puede                                               |
| :------------ | :------------------------------------------------- | :----------------------------------------------------- |
| `views/`      | Recibir datos/callbacks por props, renderizar      | Usar estado, queries, permisos, navegación o servicios |
| `containers/` | Componer hooks, efectos y vistas                   | Implementar presentación compleja inline               |
| `hooks/`      | Consultas, mutaciones, reglas de UI y orquestación | Renderizar JSX                                         |
| `services/`   | Hablar con `apiClient`, mapear DTOs                | Acceder al DOM o al store                              |

`npm run lint:guardrails` y `npm run test:guardrails` verifican capas, pureza de vistas, cliente HTTP único, claves de query, design system, tokens, modales, spinners, tipografía, z-index y más. El presupuesto es **0**: una violación nueva falla CI.

## Estado

| Estado                                                 | Hogar                                     |
| :----------------------------------------------------- | :---------------------------------------- |
| Colecciones, consultas y mutaciones remotas            | TanStack Query (`use*Data`)               |
| Modal, tab, menú, filtros y borradores                 | `useState` o `use*Controller` del feature |
| Sesión y `mustChangePassword`                          | Zustand `authSlice`                       |
| Tema, toasts, cola de sincronización y offset de reloj | Zustand                                   |
| Señal `hasUnreadNotes`                                 | Zustand, compartida con WebSocket         |

No se duplican colecciones remotas en Zustand. Las claves de query salen de `src/lib/queryKeys.ts` (cero literales) y toda raíz usada está clasificada como persistida o sensible en `src/lib/queryCache.ts`.

## Cliente HTTP

- Toda llamada pasa por `src/services/apiClient.ts`; `fetch`, `XMLHttpRequest` y `axios` directos están prohibidos fuera de la whitelist congelada (clima y un asset estático).
- `apiClient` es el único dueño del retry: solo GET, con `Retry-After` y backoff. TanStack Query no reintenta (`retry: false`).
- Los errores se lanzan como `ApiHttpError` con `status` numérico y mensaje del backend; no se silencian.
- `Unauthorized` dispara el flujo global de sesión expirada y logout seguro.

## Design system

- Los tokens semánticos viven en `src/index.css` y se generan/verifican con `tokens:check`.
- Las primitivas certificadas están en `components/ui/` y se documentan en Storybook.
- El catálogo interno (`#/design-system`, solo `Super_Administrador`) se construye desde el manifiesto del design system.
- `npm run audit:design-system` y los guardrails bloquean colores HEX arbitrarios, iconos duplicados, primitivas paralelas y patrones prohibidos.
- No se envuelven componentes atómicos en `motion.div` para animaciones triviales: se usan clases CSS de Tailwind aceleradas por GPU.

## Rutas y roles

| Ruta                            | Roles                                                                                 |
| :------------------------------ | :------------------------------------------------------------------------------------ |
| `#/` login, `#/kiosk`           | Público / kiosco                                                                      |
| `#/dashboard`                   | `Reloj_Control`, `Super_Administrador`, `Administrador`                               |
| `#/dashboard-supervisor`        | `Supervisor`, `Super_Administrador`, `Administrador`                                  |
| `#/time-control`                | `Reloj_Control`, `Supervisor`, `Administrador`, `Super_Administrador`, `Fiscalizador` |
| `#/logbook`, `#/meter-readings` | `Reloj_Control`, `Super_Administrador`, `Administrador`                               |
| `#/communications`              | `Reloj_Control`, `Supervisor`, `Administrador`, `Super_Administrador`, `Fiscalizador` |
| `#/configuration`               | `Super_Administrador`, `Administrador`                                                |
| `#/personnel-management`        | `Super_Administrador`, `Administrador`, `Supervisor`, `Reloj_Control`                 |
| `#/theoretical-shifts`          | `Super_Administrador`, `Administrador`, `Supervisor`                                  |
| `#/planning/monthly`            | `Super_Administrador`, `Administrador`, `Supervisor`                                  |
| `#/shift-calendar`              | Todos los roles operativos, incluido `Usuario`                                        |
| `#/worker-portal`               | `Usuario`                                                                             |
| `#/admin/governance`            | `Super_Administrador`, `Administrador`, `Fiscalizador`                                |
| `#/design-system`               | `Super_Administrador`                                                                 |

`ProtectedRoute` valida rol y redirige a la ruta por defecto del rol para evitar bucles. El backend vuelve a validar permisos: la UI no es la frontera de seguridad.

Las rutas `#/dashboard`, `#/logbook`, `#/meter-readings` y `#/communications` solo se registran cuando `control_interno` está habilitado en configuración.

## Registros, marcaje y supervisión (UI vigente)

- **Filtros por ejes** (spec 145): Control horario filtra records por Fase (`phase`), Tipo de ausencia (`absenceKind`) y Motivo de revisión (`reviewReason`); el `status` legacy ya no es entrada de filtrado, solo etiqueta derivada si el payload lo trae. Los tipos de los ejes vienen del SDK generado (`DailyTimeRecord`), sin redefinir el vocabulario en frontend.
- **Intent explícito de marcaje** (specs 141–143): kiosco, panel del operador y portal del trabajador derivan «Inicio/Fin Jornada» y colaciones de la **fila abierta real** —hoy, ayer (turno nocturno) o anomalía abierta cerrable— (`findOpenRecord`), no del estado derivado de hoy. El backend sigue siendo la autoridad y responde el motivo si la acción no procede.
- **Bandeja de revisión del supervisor** (spec 146): pestaña «Revisión» del dashboard de supervisión (`?tab=reviews`), con filas físicas y virtuales sin marcaje agrupadas por motivo, conteos por grupo y rangos rápidos 7/30 días; resuelve con el modal de anomalías existente sin resolución masiva.
- **KPIs operativos** (spec 147): sección en Analytics del dashboard supervisor alimentada por `POST /api/kpis/operational`.
- **Explicación al trabajador** (spec 148): el portal muestra, bajo la insignia de estado y en el historial, una explicación en lenguaje simple del día derivada en cliente de los ejes (`explainDayState`), espejo de la prioridad del backend.
- **Configuración** (spec 151): Variables Globales con validación inline y Enter para agregar, estados de carga por sección, eliminar siempre visible y confirmación al desactivar Control Interno; Centro de Correos con banner de estado SMTP en tres estados, reglas con cambios sin guardar y errores inline. Detalle en [KPIs, Reportes y Comunicaciones](KPIs-Reportes-y-Comunicaciones.md).

## Rendimiento y PWA

- React Compiler corre en dev, tests y build con diagnósticos de bail-out.
- Todo modal secundario y tab pesada se carga con `React.lazy` + `Suspense`.
- El CSS se emite como archivo hasheado (nunca inline masivo); `dist/index.html` debe quedar ≤ 6 KiB.
- `check:bundle-budget` mide react-core, charts y precache; el presupuesto solo puede bajar.
- La PWA usa Workbox con `autoUpdate`, denylist para `/api` y `/socket.io`, y caching selectivo de fuentes y assets.
- `check:bootstrap-csp` y `check:font-subsets` protegen el arranque y las fuentes.

## Pruebas y catálogo

- `test:jsdom`: pruebas de componentes y hooks con MSW.
- `test:browser`: proyectos Vitest en navegador.
- `test:storybook`: smoke y a11y de stories.
- `e2e`: Playwright funcional, visual, accesibilidad y performance contra staging.
- `npm run storybook`: catálogo en `http://127.0.0.1:6006`.

Ver [Pruebas y Calidad](Pruebas-y-Calidad.md) para comandos y ratchets.

## Referencias

- [ADR-0020: design system y gobernanza](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0020-design-system-governance.md)
- [ADR-0023: frontera de capas frontend](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0023-frontend-layering-hardening.md)
- [ADR-0024: cliente HTTP único](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0024-frontend-http-client-consolidation.md)
- [ADR-0025: primitivas de formularios y tablas](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0025-frontend-form-table-primitives.md)
- [ADR-0026: rendering y observabilidad](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0026-frontend-rendering-observability.md)
- [ADR-0033: integración agéntica de Storybook](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0033-storybook-agentic-integration.md)
- [Guía de features](https://github.com/Zer0x25/portal-control-2.0/blob/main/frontend/src/features/README.md)
- [Rendimiento frontend](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/rules/frontend-performance.md)
