export interface UserProjection {
  id: string;
  username: string;
  role: string;
  employeeId: string | null;
  isForcePasswordChange: boolean;
  isArchived?: boolean;
  archivedAt?: Date | null;
  mfaEnabled: boolean;
  lastLogin: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface PublicUser {
  id: string;
  username: string;
  role: string;
  employeeId: string | null;
  mustChangePassword: boolean;
  isArchived: boolean;
  archivedAt: string | null;
  mfaEnabled: boolean;
  lastLogin: string | null;
  createdAt: string;
  updatedAt: string;
}
/** Explicit allowlist: database columns never become public by object spread. */
export function toPublicUser(user: UserProjection): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role ? user.role.trim().replace(/\s+/g, "_") : "Usuario",
    employeeId: user.employeeId,
    mustChangePassword: user.isForcePasswordChange,
    isArchived: user.isArchived ?? false,
    archivedAt: user.archivedAt?.toISOString() ?? null,
    mfaEnabled: user.mfaEnabled,
    lastLogin: user.lastLogin?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
