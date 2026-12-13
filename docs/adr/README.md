# Architecture Decision Records

Log versionado de decisiones arquitectónicas de `portal-control`.
Docs as Code: Markdown en el repo, revisado por PR, formateado
con Prettier (`printWidth: 100`).

## Índice

| ADR                                                     | Estado    | Resumen                                |
| ------------------------------------------------------- | --------- | -------------------------------------- |
| [0001](0001-postgres-pgbouncer-dual-url.md)             | Aceptado  | Postgres + PgBouncer + URL dual        |
| [0002](0002-prisma-migrate-seed-entrypoint.md)          | Aceptado  | Migración y seed en entrypoint         |
| [0003](0003-express-zod-openapi-contract-guard.md)      | Aceptado  | Contrato API con guards                |
| [0004](0004-jwt-fail-fast.md)                           | Aceptado  | JWT fail-fast sin fallback débil       |
| [0005](0005-gitops-portainer-ghcr.md)                   | Aceptado  | GitOps Portainer + GHCR                |
| [0006](0006-gateway-nginx-proxy-net.md)                 | Aceptado  | Gateway Nginx + `proxy_net`            |
| [0007](0007-frontend-vite-sdk-generado.md)              | Aceptado  | Frontend Vite + SDK generado           |
| [0008](0008-ratchets-calidad.md)                        | Aceptado  | Ratchets de lint y validación          |
| [0009](0009-observabilidad-minima.md)                   | Aceptado  | Observabilidad mínima incremental      |
| [0010](0010-sdd-agentic-workflow.md)                    | Aceptado  | SDD mínimo (spec → plan → tasks)       |
| [0011](0011-runtime-hardening.md)                       | Aceptado  | Endurecimiento runtime y secretos      |
| [0012](0012-rock-solid-governance.md)                   | Aceptado  | Cobertura, e2e smoke, docs check       |
| [0013](0013-ci-pr-full-deploy-main-gates.md)            | Aceptado  | CI completa en PR, solo gates en main  |
| [0014](0014-ci-por-cambios-ahorro-minutos.md)           | Aceptado  | CI por cambios para ahorrar minutos    |
| [0015](0015-prisma-7-driver-adapters.md)                | Aceptado  | Prisma 7 con driver adapters           |
| [0016](0016-e2e-staging-local.md)                       | Aceptado  | E2E completa contra staging local      |
| [0017](0017-modulos-estrictos-node26-fastify-piloto.md) | Propuesto | Módulo estricto, Node 26 y piloto HTTP |
| [0018](0018-fastify-base-migracion-modular.md)          | Aceptado  | Base Fastify y migración por módulos   |
| [0019](0019-auth-mfa-pin-estado-persistente.md)         | Aceptado  | Estado persistente para MFA y PIN      |
| [0020](0020-design-system-governance.md)                | Aceptado  | Design System & Gobernanza Agéntica    |
| [0021](0021-branding-por-instancia-logo.md)             | Propuesto | Branding por instancia en SystemConfig |
| [0022](0022-ui-ux-consolidation.md)                     | Aceptado  | Ui Ux Consolidation                    |
| [0023](0023-frontend-layering-hardening.md)             | Aceptado  | Frontera de capas frontend enforceable |
| [0024](0024-frontend-http-client-consolidation.md)      | Aceptado  | Cliente HTTP único en el frontend      |
| [0025](0025-frontend-form-table-primitives.md)          | Aceptado  | Capa headless de formularios y tablas  |
| [0026](0026-frontend-rendering-observability.md)        | Aceptado  | Compilador, container queries y CWV    |
| [0027](0027-design-system-catalog-pipeline.md)          | Aceptado  | Catálogo externo y pipeline de tokens  |
| [0028](0028-frontend-testing-stack.md)                  | Propuesto | MSW, browser mode y cobertura          |
| [0029](0029-release-build-once-manual-performance.md)   | Aceptado  | Release build once y performance       |
| [0030](0030-node-runtime-2613.md)                       | Propuesto | Runtime de aplicación Node 26.13.0     |
| [0031](0031-better-auth.md)                             | Aceptado  | Integración better-auth como autoridad |
| [0032](0032-semantica-paneles.md)                       | Propuesto | Semántica de paneles                   |
| [0033](0033-storybook-agentic-integration.md)           | Aceptado  | Storybook agéntico                     |
| [0034](0034-renamespace-roles.md)                       | Aceptado  | Renamespace de roles                   |
| [0035](0035-wiki-publicada-desde-wiki.md)               | Aceptado  | Wiki publicada desde `wiki/`           |
| [0000](0000-template.md)                                | Plantilla | No usar como decisión                  |

## Ciclo de vida

`Propuesto` -> `Aceptado` -> `Deprecado` | `Reemplazado por ADR-XXXX`.

Reglas:

1. Nunca se borra un ADR aceptado. Se supersede con enlace.
2. Un ADR en `Propuesto` puede editarse en el mismo PR.
3. Un ADR `Aceptado` solo cambia por un ADR nuevo que lo reemplace.
4. Cada ADR cita archivos y líneas que lo implementan.

## Crear un ADR nuevo

1. Copiar `0000-template.md` a `NNNN-titulo-corto.md`.
2. Estado inicial: `Propuesto`.
3. Contexto con hechos verificables del código, no opiniones.
4. Registrar alternativas consideradas y por qué se descartaron.
5. En el PR, pasar a `Aceptado` al hacer merge.
6. Actualizar esta tabla en el mismo commit.

## Relación con otra documentación

- `AGENTS.md`: reglas operativas para agentes. Los ADR explican el porqué.
- `.jules/bolt.md`, `.jules/sentinel.md`: memoria de correcting.
  Cuando un aprendizaje se vuelve decisión permanente, se promueve a ADR.
- `README.md`: cómo desplegar. Los ADR explican por qué se despliega así.
- `OBSERVABILITY.md`: señales actuales. Detalle operativo de ADR-0009.
- `backend/docs/swagger.json`: contrato generado. Ver ADR-0003.
  | [0036](0036-permisos-rbac.md) | Propuesto | Permisos Rbac |
  | [0037](0037-matriz-rbac-uso.md) | Propuesto | Matriz Rbac Uso |
  | [0038](0038-simplificacion-estados-registros.md) | Propuesto | Simplificacion Estados Registros |
  | [0039](0039-marcacion-sin-friccion.md) | Propuesto | Marcacion Sin Friccion |
  | [0040](0040-marcacion-sin-friccion-fase-b.md) | Propuesto | Marcacion Sin Friccion Fase B |
  | [0041](0041-marcacion-multitramo-fase-c.md) | Propuesto | Marcacion Multitramo Fase C |
  | [0042](0042-wiki-sin-deriva.md) | Aceptado | Wiki sin deriva (gate PR + PR automático) |
  | [0043](0043-ci-requerido-stack-guard.md) | Aceptado | CI requerido (agregador), filtro stack y guard anti-deriva |
  | [0044](0044-github-security-hardening.md) | Propuesto | Github Security Hardening |
  | [0045](0045-auditoria-generacion-hardening.md) | Propuesto | Auditoria Generacion Hardening |
  | [0046](0046-auditoria-generacion-p1.md) | Propuesto | Auditoria Generacion P1 |
  | [0047](0047-auditoria-p2-integridad.md) | Propuesto | Auditoria P2 Integridad |
