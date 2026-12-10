import { Prisma, PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { requestContext } from "../utils/context";
import { SocketService } from "./socketService";
import { logger } from "../utils/logger";
import { dayFieldsForStatus } from "../domain/dayState";

const prismaLogConfig: Prisma.PrismaClientOptions["log"] = ["error", "warn"];

// Prisma 7 exige driver adapter: la conexion la provee un pg.Pool propio
// en lugar del pool interno del cliente v6. Paridad con v6:
//   - max 10 ~= connection_limit por defecto de v6 (nucleos*2+1).
//   - connectionTimeoutMillis 5000 = connect_timeout de v6 (pg por defecto
//     no tiene timeout: 0). Importante via PgBouncer para no colgar.
// Los pools son lazy (pg no conecta en el constructor), igual que el
// cliente v6: sin DATABASE_URL el fallo aparece al primer query, no al
// importar este modulo (los unit tests mockean servicios sin DB).
export function sanitizePgConnectionString(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.delete("pgbouncer");
    parsed.searchParams.delete("connection_limit");
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function createPool(connectionString: string | undefined, maxConnections = 10): Pool {
  return new Pool({
    connectionString: sanitizePgConnectionString(connectionString),
    max: maxConnections,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  });
}

export function resolvePoolMax(envValue: string | undefined, defaultValue = 10): number {
  return Math.max(Number.parseInt(envValue ?? String(defaultValue), 10) || defaultValue, 1);
}

export const runtimePoolMax = resolvePoolMax(process.env.DB_POOL_MAX);
export const directPoolMax = resolvePoolMax(process.env.DB_DIRECT_POOL_MAX);

const runtimePool = createPool(process.env.DATABASE_URL?.trim(), runtimePoolMax);

// Runtime client via PgBouncer
const basePrisma = new PrismaClient({
  adapter: new PrismaPg(runtimePool),
  log: prismaLogConfig,
});

/**
 * Puente Fase 4b (spec 132): convierte un `status` legacy presente en los args
 * de escritura de TimeRecord a los ejes persistidos y lo elimina antes de
 * ejecutar. Cubre fixtures de tests y scripts que aún no migraron; los sitios
 * de `src` ya no lo usan. Retirar en Fase 4c al migrar esos fixtures.
 */
function stripLegacyTimeRecordStatus(data: unknown): void {
  if (Array.isArray(data)) {
    for (const item of data) stripLegacyTimeRecordStatus(item);
    return;
  }
  if (data === null || typeof data !== "object") return;
  const record = data as Record<string, unknown>;
  const status = record.status;
  if (typeof status !== "string") return;
  const fields = dayFieldsForStatus(
    status,
    typeof record.justification === "string" ? record.justification : null,
  );
  delete record.status;
  if (record.phase === undefined) record.phase = fields.phase;
  if (record.absenceKind === undefined) record.absenceKind = fields.absenceKind;
  if (record.reviewReason === undefined) record.reviewReason = fields.reviewReason;
}

const TIME_RECORD_WRITE_OPERATIONS = new Set([
  "create",
  "update",
  "upsert",
  "createMany",
  "updateMany",
]);

function translateLegacyTimeRecordWriteArgs(
  model: string | undefined,
  operation: string,
  args: unknown,
): void {
  if (model !== "TimeRecord" || !TIME_RECORD_WRITE_OPERATIONS.has(operation)) return;
  if (args === null || typeof args !== "object") return;
  const a = args as Record<string, unknown>;
  stripLegacyTimeRecordStatus(a.data);
  stripLegacyTimeRecordStatus(a.create);
  stripLegacyTimeRecordStatus(a.update);
}

// Direct client for interactive transactions that are incompatible with PgBouncer transaction pooling
const directDatabaseUrl = process.env.DIRECT_URL?.trim();
const directPool = directDatabaseUrl ? createPool(directDatabaseUrl, directPoolMax) : null;
const directPrisma = directPool
  ? new PrismaClient({
      adapter: new PrismaPg(directPool),
      log: prismaLogConfig,
    })
  : basePrisma;

// El cliente directo comparte el adaptador legacy de la Fase 4b (spec 132) y es
// la superficie de `withDirectTransaction` (su $transaction conserva la extensión).
export const prismaDirect = directPrisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        translateLegacyTimeRecordWriteArgs(model, operation, args);
        const runQuery = query as (operationArgs: typeof args) => Promise<unknown>;
        return runQuery(args);
      },
    },
  },
});

type TransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

export async function withDirectTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  const context = requestContext.getStore();
  const username = context?.username || "SYSTEM";

  return prismaDirect.$transaction(async (tx) => {
    if (context?.skipTrigger) {
      await tx.$executeRaw`SELECT set_config('audit.skip_trigger', 'true', true)`;
    } else if (username) {
      await tx.$executeRaw`SELECT set_config('audit.username', ${username}, true)`;
      await tx.$executeRaw`SELECT set_config('audit.skip_trigger', 'false', true)`;
    }

    return fn(tx as Prisma.TransactionClient);
  }, options);
}

function createExtendedClient(client: PrismaClient) {
  return client.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          translateLegacyTimeRecordWriteArgs(model, operation, args);
          // Prisma 7.10 tipa `query` como `never` en este callback sin
          // genéricos de modelo; se invoca vía alias tipado (sin cambio runtime).
          const runQuery = query as (operationArgs: typeof args) => Promise<unknown>;
          const mutations = [
            "create",
            "update",
            "delete",
            "upsert",
            "createMany",
            "updateMany",
            "deleteMany",
            "paginated", // Custom operations if any
          ];

          const isMutation = mutations.includes(operation);
          const context = requestContext.getStore();
          const username = context?.username || "SYSTEM";

          const ignoredModels = [
            "AuditLog",
            "ActiveSession",
            "SystemConfig",
            "SeedingJob",
            "SeedingJobLog",
          ];

          if (isMutation && !context?.skipTrigger) {
            // Use the direct connection for transaction-scoped audit variables and interactive safety.
            return withDirectTransaction(
              async (tx) => {
                if (!model) return runQuery(args);

                // Robust model key lookup (try camelCase then PascalCase)
                const modelKey = model.charAt(0).toLowerCase() + model.slice(1);
                const txAny = tx as Record<string, unknown>;
                const modelClient = (txAny[modelKey] || txAny[model]) as
                  Record<string, unknown> | undefined;

                if (!modelClient || typeof modelClient[operation] !== "function") {
                  return runQuery(args); // Fallback to original query if lookup fails (should not happen for valid models)
                }

                const modelOperation = modelClient[operation] as (
                  args: unknown,
                ) => Promise<unknown>;
                const result = await modelOperation(args);

                // Audit after success (Application Level)
                // WE DIRECTLY USE client to avoid circular dependency with auditService
                if (!ignoredModels.includes(model)) {
                  let category = "DATA";
                  if (model === "User") category = "USER_MGMT";
                  if (["TimeRecord", "AssignedShift", "ShiftPattern"].includes(model))
                    category = "CTRL_HOURS";
                  if (model === "Holiday") category = "CONFIG";

                  const details = {
                    model,
                    operation,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    id: (result as any)?.id ?? (args as any)?.where?.id ?? "N/A",
                  };

                  await client.auditLog
                    .create({
                      data: {
                        actorUsername: username,
                        action: `${model.toUpperCase()}_${operation.toUpperCase()}`,
                        category,
                        severity: "INFO",
                        outcome: "SUCCESS",
                        details,
                      },
                    })
                    .then((log) => {
                      SocketService.emitToAll("auditLog:created", {
                        ...log,
                        details,
                      });
                    })
                    .catch((err) =>
                      logger.error(`[Audit-DB-Ext] Failed to log ${model} ${operation}`, err),
                    );
                }

                return result;
              },
              {
                // Keep transaction small and fast
                timeout: 10000,
              },
            );
          }

          // Default path (queries or skipped mutations)
          return runQuery(args);
        },
      },
    },
  });
}

// Combined Extension for PostgreSQL triggers + Application Audit Logs
// This ensures that mutations are wrapped in a transaction that sets the audit session variables
// AND that application-level audit logs are recorded after success.
export const prisma = createExtendedClient(basePrisma);

export default prisma;

/** Candidate runtime owns these pools; Prisma does not dispose externally supplied pg.Pools. */
export async function closeDatabase(): Promise<void> {
  await Promise.all([
    basePrisma.$disconnect(),
    ...(directPrisma !== basePrisma ? [directPrisma.$disconnect()] : []),
  ]);
  await Promise.all([runtimePool.end(), ...(directPool ? [directPool.end()] : [])]);
}
