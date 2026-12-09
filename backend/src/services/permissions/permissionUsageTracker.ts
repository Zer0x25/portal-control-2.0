import prisma from "../db";
import { logger } from "../../utils/logger";

/**
 * Analítica de uso de permisos (spec 128, ADR-0037). El guard registra en un
 * acumulador en memoria y un flush periódico (def. 60 s) vuelca a
 * `permission_usage`. Un flush fallido restaura el buffer: la analítica
 * jamás bloquea ni tumba una request.
 */

export interface PermissionUsageEntry {
  permissionKey: string;
  lastUsedAt: Date;
  count: number;
}

export interface PermissionUsageSink {
  record(entries: PermissionUsageEntry[]): Promise<void>;
}

const prismaSink: PermissionUsageSink = {
  async record(entries) {
    if (entries.length === 0) return;
    // Acotado al tamaño del catálogo (≤60 claves): una transacción por flush.
    await prisma.$transaction(
      entries.map((entry) =>
        prisma.permissionUsage.upsert({
          where: { permissionKey: entry.permissionKey },
          create: {
            permissionKey: entry.permissionKey,
            lastUsedAt: entry.lastUsedAt,
            useCount: entry.count,
          },
          update: { lastUsedAt: entry.lastUsedAt, useCount: { increment: entry.count } },
        }),
      ),
    );
  },
};

interface BufferedUsage {
  count: number;
  lastUsedAt: Date;
}

export class PermissionUsageTracker {
  private readonly buffer = new Map<string, BufferedUsage>();
  private timer: NodeJS.Timeout | null = null;
  private flushing = false;

  constructor(
    private readonly sink: PermissionUsageSink,
    private readonly flushMs: number,
  ) {}

  record(permissionKey: string, at: Date = new Date()): void {
    const current = this.buffer.get(permissionKey);
    if (current) {
      current.count += 1;
      if (at > current.lastUsedAt) current.lastUsedAt = at;
    } else {
      this.buffer.set(permissionKey, { count: 1, lastUsedAt: at });
    }
  }

  /** Claves distintas pendientes de volcar (observabilidad y tests). */
  pendingCount(): number {
    return this.buffer.size;
  }

  async flush(): Promise<void> {
    if (this.flushing || this.buffer.size === 0) return;
    this.flushing = true;
    const snapshot: PermissionUsageEntry[] = [...this.buffer.entries()].map(
      ([permissionKey, usage]) => ({
        permissionKey,
        lastUsedAt: usage.lastUsedAt,
        count: usage.count,
      }),
    );
    this.buffer.clear();
    try {
      await this.sink.record(snapshot);
    } catch (error) {
      logger.warn("Guardando uso de permisos: se restauró el buffer para el próximo intento", {
        error: error instanceof Error ? error.message : String(error),
        entries: snapshot.length,
      });
      for (const entry of snapshot) {
        const current = this.buffer.get(entry.permissionKey);
        if (current) {
          current.count += entry.count;
          if (entry.lastUsedAt > current.lastUsedAt) current.lastUsedAt = entry.lastUsedAt;
        } else {
          this.buffer.set(entry.permissionKey, {
            count: entry.count,
            lastUsedAt: entry.lastUsedAt,
          });
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flush();
    }, this.flushMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flush();
  }
}

function resolveFlushMs(): number {
  const parsed = Number.parseInt(process.env.PERMISSION_USAGE_FLUSH_MS ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1_000 ? parsed : 60_000;
}

export const permissionUsageTracker = new PermissionUsageTracker(prismaSink, resolveFlushMs());

export function recordPermissionUsage(permissionKey: string): void {
  permissionUsageTracker.record(permissionKey);
}
