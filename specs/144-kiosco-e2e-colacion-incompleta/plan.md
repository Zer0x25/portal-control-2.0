# Plan 144: Regresión e2e de kiosco tras spec 142

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. Actualizar el paso 2 de `kiosk-hardening.spec.ts`: tras "Fin Jornada" con
   colación incompleta de 20 min, esperar paso `success` y retorno a
   `rut_input` (mismo patrón de reset que ya usa el flujo feliz del archivo).
2. Renombrar el título del test para reflejar el comportamiento vigente.
3. Verificar contra el staging local rebuildido (`compose.staging.yaml`
   desde el checkout actual, que además aplica la migración de la matview
   de la spec 143), corriendo solo este spec.
4. Mergear y dejar que release-please abra el 8.50.1; su CD debe pasar el
   gate completo y pinear digests sin tocar producción hasta desplegar.

## Archivos a tocar

| Archivo                                     | Cambio                                        |
| ------------------------------------------- | --------------------------------------------- |
| `frontend/e2e/kiosk-hardening.spec.ts`      | Paso 2 espera éxito en vez de error de 60 min |
| `specs/144-kiosco-e2e-colacion-incompleta/` | Spec/plan/tareas                              |

## Contratos afectados

Ninguno.

## Riesgos y rollback

- Si el paso 2 enmascarara un problema real de la spec 142, el resto de la
  suite (unit/integration/API de la 142) ya lo cubre en verde local y CI.
- Rollback: revertir el commit.

## Verificación

```bash
docker compose --env-file .env.staging -f compose.staging.yaml up -d --build
cd frontend && E2E_BASE_URL=http://127.0.0.1:8080 E2E_API_URL=http://127.0.0.1:8080/api \
  npx playwright test --project=functional e2e/kiosk-hardening.spec.ts -g "ON_LEAVE"
cd frontend && npm run check
npm run spec:check && npm run preflight
```
