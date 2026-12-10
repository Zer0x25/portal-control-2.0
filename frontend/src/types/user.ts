import { Syncable } from "./common";

export type UserRole =
  | "Usuario"
  | "Reloj_Control"
  | "Supervisor"
  | "Super_Administrador"
  | "Administrador"
  | "Fiscalizador";

export interface User extends Syncable {
  id: string;
  username: string;
  password?: string;
  role: UserRole;
  employeeId?: string;
  mustChangePassword?: boolean;
  isArchived?: boolean;
  archivedAt?: string | null;
  mfaEnabled?: boolean;
  /** Permisos efectivos RBAC (spec 124); ausente en sesiones legacy. */
  permissions?: string[];
}

export type EmployeeStatus = "Activo" | "Archivado";

export interface Employee extends Syncable {
  id: string;
  name: string;
  rut?: string;
  rutHash?: string;
  position: string;
  area: string;
  workdayType: string;
  status?: EmployeeStatus;
  email?: string;
  pin?: string;
  pinFailedAttempts?: number;
  isPinBlocked?: boolean;
}
