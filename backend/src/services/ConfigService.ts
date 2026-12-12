import prisma, { withDirectTransaction } from "./db";
import { ACCOUNTING_TRANSACTION_OPTIONS } from "./accountingTransaction";
import type { Prisma } from "../generated/prisma/client";
import { redactAuditFields } from "../modules/audit";
import { configAuditValue, mergeSmtpSecrets } from "../modules/configs";
import { closureValidationService } from "./closureValidationService";
import { SocketService } from "./socketService";
import { safeJsonParse } from "../utils/configUtils";
import { requestContext } from "../utils/context";
import {
  toBusinessDateChile,
  getChileNow,
  getRollingAccountingCutoffChile,
} from "../utils/timeUtils";
import { AppError, ClosureBlockedError } from "../utils/AppError";
import type { BlockingItems } from "./closureValidationService";
import { roleHasPermission } from "../platform/fastify/permissions/catalog";

const BUSINESS_TIMEZONE = "America/Santiago";

export class ConfigService {
  private static readonly PROTECTED_KEYS = new Set(["SMTP_CONFIG", "EMAIL_NOTIFICATION_RULES"]);

  /**
   * Returns current server time information.
   */
  static getServerTime() {
    const now = new Date();
    return {
      iso: now.toISOString(),
      timestamp: now.getTime(),
      timezone: BUSINESS_TIMEZONE,
      businessDate: toBusinessDateChile(now),
    };
  }

  /**
   * Retrieves a single configuration value, applying role-based protection.
   */
  static async get(key: string, role?: string) {
    const isElevated = roleHasPermission(role, "configs.readSensitive");

    if (this.PROTECTED_KEYS.has(key) && !isElevated) {
      throw new Error("FORBIDDEN");
    }

    const config = await prisma.systemConfig.findUnique({
      where: { key },
    });

    if (!config) {
      // Dynamic fallback for accounting_lock_date (Production resilience):
      // sin fila, el corte efectivo es el rolling (fin del mes n-2, spec 150).
      if (key === "accounting_lock_date") {
        return getRollingAccountingCutoffChile(getChileNow());
      }
      return null;
    }

    const parsed = safeJsonParse(config.value);
    // Corte efectivo (spec 150): el lock guardado puede ir por detrás del
    // rolling; lo que la UI muestra es el máximo de ambos.
    if (
      key === "accounting_lock_date" &&
      typeof parsed === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed)
    ) {
      const rolling = getRollingAccountingCutoffChile(getChileNow());
      return parsed > rolling ? parsed : rolling;
    }
    return parsed;
  }

  /**
   * Lists all configuration values, filtering those protected by role.
   */
  static async list(role?: string) {
    const isElevated = roleHasPermission(role, "configs.readSensitive");

    const configs = await prisma.systemConfig.findMany({
      select: { key: true, value: true },
    });

    return configs
      .filter((c) => isElevated || !this.PROTECTED_KEYS.has(c.key))
      .map((c) => ({
        key: c.key,
        value: safeJsonParse(c.value),
      }));
  }

  /**
   * Updates or creates a configuration value.
   * Includes validation for accounting_lock_date and auditing.
   */
  static async set(key: string, value: unknown, actorUsername: string = "SYSTEM") {
    return (
      await this.replace(
        key,
        value,
        actorUsername,
        key === "SMTP_CONFIG" ? mergeSmtpSecrets : undefined,
      )
    ).value;
  }

  static async replace(
    key: string,
    value: unknown,
    actorUsername: string = "SYSTEM",
    prepare?: (value: unknown, previous: unknown) => unknown,
  ) {
    const result = await requestContext.run(
      { ...requestContext.getStore(), skipTrigger: true },
      () =>
        withDirectTransaction(
          async (tx) => {
            // Serialize first writes too: a row lock cannot lock a missing key.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(17018, hashtext(${key}))`;
            const oldConfig = await tx.systemConfig.findUnique({ where: { key } });
            const previousValue = oldConfig ? safeJsonParse(oldConfig.value) : null;
            // 1. Domain Validation
            if (
              key === "accounting_lock_date" &&
              typeof previousValue === "string" &&
              /^\d{4}-\d{2}-\d{2}$/.test(previousValue)
            ) {
              // Spec 150: el lock no retrocede ni se limpia una vez fijado; la
              // reinicialización solo ocurre por reset de mantención de la DB.
              const nextValue = value === null || value === "null" ? "" : String(value);
              if (nextValue < previousValue) {
                throw new AppError(
                  "La fecha de cierre contable no puede retroceder ni limpiarse una vez fijada.",
                  400,
                  "LOCK_DATE_BACKWARD",
                );
              }
            }
            if (key === "accounting_lock_date" && value && value !== "null") {
              const today = toBusinessDateChile();
              if (String(value) > today) {
                throw new Error("CANNOT_LOCK_FUTURE_DATES");
              }
              const validation = await closureValidationService.validateManualClosure(
                String(value),
              );
              if (!validation.allowed) {
                // `configController` matches on `message` and rebuilds the API error,
                // so the blocking items travel as structured payload on the throw.
                throw new ClosureBlockedError<BlockingItems>(validation.details);
              }
            }

            const prepared = prepare ? prepare(value, previousValue) : value;
            const updated = await tx.systemConfig.upsert({
              where: { key },
              update: { value: JSON.stringify(prepared) },
              create: { key, value: JSON.stringify(prepared) },
            });
            const safe = redactAuditFields(
              "CONFIG_SET",
              {
                key,
                previousValue: configAuditValue(key, previousValue),
                newValue: configAuditValue(key, prepared),
              },
              undefined,
            );
            const audit = await tx.auditLog.create({
              data: {
                actorUsername,
                action: "CONFIG_SET",
                category: "OPERATIONS",
                severity: "WARNING",
                outcome: "SUCCESS",
                details: safe.details as Prisma.InputJsonValue,
                metadata: safe.metadata as Prisma.InputJsonValue,
              },
            });
            return { value: safeJsonParse(updated.value), previousValue, audit };
          },
          key === "accounting_lock_date" ? ACCOUNTING_TRANSACTION_OPTIONS : undefined,
        ),
    );
    SocketService.emitToAll("auditLog:created", result.audit);
    SocketService.emit("config:updated", { key, value: result.value });
    return { value: result.value, previousValue: result.previousValue };
  }
}
