# Política de seguridad

## Versiones soportadas

`portal-control` se distribuye como imágenes GHCR multiarch
(`ghcr.io/zer0x25/portal-control-2-0-{backend,frontend,gateway}`) pineadas
por digest en `compose.yaml`. Solo la última release publicada y `main`
reciben correcciones de seguridad.

## Reportar una vulnerabilidad

No abras un issue público para vulnerabilidades.

Usa el canal privado de GitHub: en el repo, pestaña **Security →
Advisories → Report a vulnerability** (private vulnerability reporting
está habilitado). Incluye:

- Componente afectado (backend, frontend, gateway, CI/CD).
- Pasos de reproducción o prueba de concepto.
- Impacto estimado y versiones/digests afectados.

Intentamos acusar recibo dentro de 7 días y coordinar la divulgación tras
publicar la corrección. Este es un proyecto sin programa de recompensas.

## Alcance

Este repo público es un clon sanitizado: no contiene dominios productivos
ni credenciales reales. Los hallazgos en el código y en el pipeline
(`.github/workflows/`, imágenes GHCR) están dentro del alcance; las
copias desplegadas por terceros, fuera.
