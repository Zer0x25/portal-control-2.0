# Spec 144: Regresión e2e de kiosco tras spec 142

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: ninguno (corrección de test; la decisión de producto vive en ADR-0039/0040).

## Problema

El CD del release 8.50.0 falló en su gate de staging (91/92 specs en verde).
El único rojo es `e2e/kiosk-hardening.spec.ts` ("ON_LEAVE,
BREAK_INCOMPLETE_TOO_EARLY, ..."): su paso 2 espera que "Fin Jornada" con
colación incompleta de 20 min sea rechazado con el mensaje "colación
incompleta debe superar 60 minutos", pero la spec 142 eliminó ese bloqueo
deliberadamente (la salida se permite siempre y queda en revisión
`BREAK_INCOMPLETE`). El test quedó desactualizado respecto de la decisión de
producto vigente; el backend y la UI se comportan como manda la spec 142.

## Alcance

Dentro:

- Actualizar el paso 2 del e2e para esperar el nuevo comportamiento: la
  salida con colación incompleta (<60 min) se registra (paso a éxito del
  kiosco) y el flujo vuelve a `rut_input`.

Fuera (explícito):

- Cambios de producto/backend/UI: ninguno. El paso 1 (ON_LEAVE con
  Vacaciones) y los pasos 3–4 (401 expirado, exit-button) no cambian.

## Criterios de aceptación

- [x] AC1: El spec de kiosco-hardenings pasa completo contra staging
      rebuildido con el código actual (salida con colación incompleta de
      20 min ⇒ paso `success` y retorno a `rut_input`).
- [x] AC2: Sin cambios en `src/` (solo el e2e y esta spec): el contrato de
      producto de la spec 142 queda intacto.
- [x] AC3: `npm run check` frontend y preflight en verde; el próximo release
      (8.50.1) pasa el gate de staging del CD.

## Restricciones

- Misma disciplina que la spec 140: solo se corrige el test desactualizado,
  nunca se baja una aserción para que pase sin verificar el comportamiento.
- Rollback: revertir el commit del e2e.

## Trazabilidad

- Tests que lo probarán: `frontend/e2e/kiosk-hardening.spec.ts` (el propio).
- Docs a actualizar: ninguno (ADR-0040 ya documenta la decisión).
