import { request as apiRequest, errorMessageOr, ApiHttpError } from "./apiClient";
import { authTokenStore } from "./authToken";
import { logger } from "../utils/logger";
import { authClient } from "../lib/authClient";

const USE_BETTER_AUTH = import.meta.env.VITE_BETTER_AUTH_ENABLED === "true";

export interface LoginResponse {
  userId: string;
  username: string;
  role: string;
  employeeId?: string | null;
  token?: string;
  mfaRequired?: boolean;
  mfaToken?: string;
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
  permissions?: string[];
  message?: string;
}

export interface AuthService {
  login: (username: string, password: string) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  isAuthenticated: () => boolean;
  getToken: () => string | null;
  setToken: (token: string) => void;
  removeToken: () => void;
  getAuthHeader: () => HeadersInit;
  getKioskToken: () => string | null;
  setKioskToken: (token: string) => void;
  removeKioskToken: () => void;
  setupMFA: () => Promise<{ qrCode: string; secret: string }>;
  verifyMFASetup: (token: string) => Promise<{ message: string }>;
  validateMFACode: (mfaToken: string, code: string) => Promise<LoginResponse>;
  kioskVerifyPin: (
    employeeId: string,
    pin: string,
    options?: { signal?: AbortSignal },
  ) => Promise<{
    success: boolean;
    message: string;
    employeeName?: string;
    mustChangePin?: boolean;
    status?: number;
    code?: string;
  }>;
  kioskLogout: () => Promise<void>;
}

/**
 * Servicio de autenticacion (spec 034, T14).
 *
 * Las llamadas pasan por `apiClient`, asi que heredan timeout, dedup y
 * `ApiHttpError` con status. **El contrato de error se preserva**:
 *
 * - `login`, `setupMFA`, `verifyMFASetup` y `validateMFACode` **lanzan** un
 *   error con el mensaje del backend (`data.message`) y, si el backend no lo
 *   trae, con el mensaje generico historico de cada metodo.
 * - `kioskVerifyPin` **devuelve** `{ success: false, message }` en vez de
 *   lanzar (el kiosk muestra el mensaje en pantalla).
 *
 * Los 3 endpoints anonimos (`/auth/login`, `/auth/mfa/validate`,
 * `/auth/kiosk-login`) no emiten eventos globales: un 401 por credencial
 * invalida no cierra la sesion. `/auth/mfa/setup` y `/auth/mfa/verify` si los
 * emiten (son parte de la sesion activa).
 */
class AuthServiceImpl implements AuthService {
  async login(username: string, password: string): Promise<LoginResponse> {
    if (USE_BETTER_AUTH) {
      const { data, error } = await authClient.signIn.email({
        email: username.includes("@") ? username : `${username}@portal.local`,
        password,
      });
      if (error || !data) {
        logger.error("Login error:", error);
        throw new Error(error?.message ?? "Error en el inicio de sesión");
      }
      const user = data.user as {
        id: string;
        email: string;
        name?: string | null;
        role?: string;
      };
      if (data.token) this.setToken(data.token);
      return {
        userId: user.id,
        username: username,
        role: user.role ?? "Usuario",
        message: "Login exitoso",
      };
    }
    try {
      const data = await apiRequest<LoginResponse>({
        method: "POST",
        url: "/api/auth/login",
        body: { username, password },
      });

      if (data.token) {
        this.setToken(data.token);
      }
      return data;
    } catch (error) {
      logger.error("Login error:", error);
      throw new Error(errorMessageOr(error, "Error en el inicio de sesión"), {
        cause: error,
      });
    }
  }

  async setupMFA(): Promise<{ qrCode: string; secret: string }> {
    try {
      return await apiRequest<{ qrCode: string; secret: string }>({
        method: "POST",
        url: "/api/auth/mfa/setup",
      });
    } catch (error) {
      throw new Error(errorMessageOr(error, "Error al configurar MFA"), { cause: error });
    }
  }

  async verifyMFASetup(token: string): Promise<{ message: string }> {
    try {
      return await apiRequest<{ message: string }>({
        method: "POST",
        url: "/api/auth/mfa/verify",
        body: { token },
      });
    } catch (error) {
      throw new Error(errorMessageOr(error, "Error al verificar MFA"), { cause: error });
    }
  }

  async validateMFACode(mfaToken: string, code: string): Promise<LoginResponse> {
    try {
      const data = await apiRequest<LoginResponse>({
        method: "POST",
        url: "/api/auth/mfa/validate",
        body: { mfaToken, code },
      });

      if (data.token) this.setToken(data.token);
      return data;
    } catch (error) {
      throw new Error(errorMessageOr(error, "Código MFA inválido"), { cause: error });
    }
  }

  async logout(): Promise<void> {
    const token = this.getToken();
    try {
      if (USE_BETTER_AUTH) {
        await authClient.signOut({});
      } else if (token) {
        await apiRequest({
          method: "POST",
          url: "/api/auth/logout",
          skipAuthEvents: true,
        });
      }
    } catch (error) {
      logger.warn("Logout request failed:", error);
      return;
    } finally {
      this.removeToken();
    }
  }

  isAuthenticated(): boolean {
    const token = this.getToken();
    if (!token) return false;
    try {
      const parts = token.split(".");
      if (parts.length < 2 || !parts[1]) return false;
      const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
      const payload = JSON.parse(atob(padded)) as { exp?: unknown; role?: unknown };
      return (
        typeof payload.exp === "number" &&
        payload.exp * 1000 > Date.now() &&
        payload.role !== "Kiosk_Employee"
      );
    } catch {
      return false;
    }
  }

  getToken(): string | null {
    return authTokenStore.getToken();
  }

  setToken(token: string): void {
    authTokenStore.setToken(token);
  }

  removeToken(): void {
    authTokenStore.removeToken();
  }

  getAuthHeader(): HeadersInit {
    return authTokenStore.getAuthHeader();
  }

  getKioskToken(): string | null {
    return authTokenStore.getKioskToken();
  }

  setKioskToken(token: string): void {
    authTokenStore.setKioskToken(token);
  }

  removeKioskToken(): void {
    authTokenStore.removeKioskToken();
  }

  async kioskVerifyPin(
    employeeId: string,
    pin: string,
    options?: { signal?: AbortSignal },
  ): Promise<{
    success: boolean;
    message: string;
    employeeName?: string;
    mustChangePin?: boolean;
    status?: number;
    code?: string;
  }> {
    try {
      const data = await apiRequest<{
        success: boolean;
        message: string;
        employeeName?: string;
        token?: string;
        mustChangePin?: boolean;
      }>({
        method: "POST",
        url: "/api/auth/kiosk-login",
        body: { employeeId, pin },
        signal: options?.signal,
        skipAuthEvents: true,
      });

      if (data.token) {
        this.setKioskToken(data.token);
      }

      return data;
    } catch (error) {
      logger.error("Kiosk verify pin error:", error);
      // El kiosk no lanza: muestra el mensaje en pantalla. Un 4xx del backend
      // trae su propio mensaje ("PIN incorrecto"); un fallo de red no.
      if (error instanceof ApiHttpError) {
        const errorCode =
          error.data &&
          typeof error.data === "object" &&
          "code" in error.data &&
          typeof (error.data as { code?: unknown }).code === "string"
            ? (error.data as { code: string }).code
            : undefined;
        return {
          success: false,
          message: errorMessageOr(error, "Error de verificación"),
          status: error.status,
          ...(errorCode ? { code: errorCode } : {}),
        };
      }
      return { success: false, message: "Error de conexión con el servidor" };
    }
  }

  async kioskLogout(): Promise<void> {
    const kioskToken = this.getKioskToken();
    try {
      if (kioskToken) {
        await apiRequest({
          method: "POST",
          url: "/api/auth/logout",
          authScope: "kiosk",
          skipAuthEvents: true,
        });
      }
    } catch (error) {
      logger.warn("Kiosk logout request failed:", error);
    } finally {
      this.removeKioskToken();
    }
  }
}

export const authService: AuthService = new AuthServiceImpl();
