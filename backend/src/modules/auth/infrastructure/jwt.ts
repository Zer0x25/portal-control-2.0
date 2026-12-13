import jwt from "jsonwebtoken";
import { AuthError } from "../../../utils/AppError";
import type { AuthUser } from "../application/authenticate";

export function verifyAccessToken(token: string, secret: string): AuthUser {
  const value: unknown = jwt.verify(token, secret);
  if (
    !value ||
    typeof value !== "object" ||
    !("id" in value) ||
    !("username" in value) ||
    !("role" in value) ||
    typeof value.id !== "string" ||
    !value.id ||
    typeof value.username !== "string" ||
    !value.username ||
    typeof value.role !== "string" ||
    !value.role ||
    ("employeeId" in value &&
      value.employeeId !== undefined &&
      value.employeeId !== null &&
      typeof value.employeeId !== "string")
  )
    throw new AuthError("Token inválido o malformado");
  return {
    id: value.id,
    username: value.username,
    role: value.role,
    employeeId:
      "employeeId" in value && typeof value.employeeId === "string" ? value.employeeId : null,
    jti: "jti" in value && typeof value.jti === "string" ? value.jti : null,
  };
}

export function resolveAccessToken(authorization: string | undefined): string | undefined {
  if (!authorization) return undefined;
  // Sin regex con backtracking sobre input del cliente (alerta
  // js/polynomial-redos de CodeQL): primer whitespace por búsqueda lineal.
  const trimmed = authorization.trim();
  const separatorIndex = trimmed.search(/\s/);
  if (separatorIndex === -1) return undefined;
  if (trimmed.slice(0, separatorIndex).toLowerCase() !== "bearer") return undefined;
  const token = trimmed.slice(separatorIndex).trim();
  return token || undefined;
}
