import React from "react";
import { Navigate } from "react-router";
import { useAuth } from "../hooks/useAuth";
import { ROUTES } from "../constants";
import { UserRole } from "../types/index";
import { getDefaultRouteForRole } from "../utils/routeUtils";
import { logger } from "../utils/logger";
import { hasAnyPermission } from "../utils/permissions";

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRoles?: UserRole[];
  /** Permiso RBAC requerido (spec 124); basta uno si hay varios. */
  requiredPermissions?: string[];
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredRoles,
  requiredPermissions,
}) => {
  const { isAuthenticated, currentUser, isAuthLoading } = useAuth();

  if (isAuthLoading) {
    return null;
  }

  if (!isAuthenticated || !currentUser || currentUser.mustChangePassword) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  const lacksPermission =
    requiredPermissions &&
    requiredPermissions.length > 0 &&
    !hasAnyPermission(currentUser, requiredPermissions);

  // Updated logic to check against an array of roles
  if (
    lacksPermission ||
    (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(currentUser.role))
  ) {
    // Only log in development mode to reduce console noise
    if (import.meta.env.MODE === "development") {
      logger.info(
        `Access denied. User role ${currentUser.role} is not in the required roles list [${requiredRoles.join(", ")}]. Redirecting...`,
      );
    }
    // Smart redirect based on role to prevent loops
    const defaultRoute = getDefaultRouteForRole(currentUser.role);
    return <Navigate to={defaultRoute} state={{ accessDenied: true }} />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
