import { createAuthFlows } from "../modules/auth";
import { AuthService } from "./AuthService";
import { auditService } from "./auditService";
import { toAuditCategory } from "../utils/auditCategories";
import { clearLoginFailures, recordLoginFailure } from "./loginFailures";
import { logger } from "../utils/logger";
import { getConfiguredPermissionResolver } from "./permissions/configuredResolver";

export const authFlows = createAuthFlows({
  service: AuthService,
  failures: { record: recordLoginFailure, clear: clearLoginFailures },
  audit: (entry) => auditService.log({ ...entry, category: toAuditCategory(entry.category) }),
  log: (message, context) => logger.info(message, context),
  resolvePermissions: (subject) => getConfiguredPermissionResolver().resolve(subject),
});
