import prisma from "./db";
import { ulid } from "ulid";
import { SocketService } from "./socketService";
import { auditService } from "./auditService";
import { toAuditCategory } from "../utils/auditCategories";
import { toBusinessDateChile } from "../utils/timeUtils";
import {
  createGetHolidays,
  createHolidayCommands,
  createPrismaHolidayCommands,
  createBoostrProvider,
  createPrismaHolidayRepository,
  type HolidayOptions,
} from "../modules/holidays";
import { logger } from "../utils/logger";
import { requestContext } from "../utils/context";

/** Payload fields `upsertHoliday` reads. */
export interface HolidayUpsertData {
  id?: string;
  date: string;
  name: string;
  type?: string | null;
  isRenounceable?: boolean;
}

/** Row shape of a bulk import; same fields as an upsert payload. */
export interface BulkHolidayInput {
  id?: string;
  date: string;
  name: string;
  type?: string | null;
  isRenounceable?: boolean;
}

export class HolidayService {
  /**
   * Obtiene los feriados del sistema, permitiendo filtrado delta.
   */
  async getHolidays(options: HolidayOptions = {}) {
    return createGetHolidays({
      repository: createPrismaHolidayRepository({
        findMany: (args) => prisma.holiday.findMany(args),
        count: (args) => prisma.holiday.count(args),
      }),
      clock: { businessDate: () => toBusinessDateChile(), year: () => new Date().getFullYear() },
      autosyncEnabled: () => process.env.DISABLE_HOLIDAY_AUTOSYNC !== "true",
      sync: (year) => this.syncExternalHolidays(year),
      onAutosync: (year) => logger.warn(`[HolidayService] Auto-syncing holidays for ${year}...`),
      onAutosyncDisabled: () =>
        logger.warn("[HolidayService] Auto-sync skipped (DISABLE_HOLIDAY_AUTOSYNC=true)."),
    })(options);
  }

  private commands() {
    return createHolidayCommands({
      // Los comandos ya auditan manual (HOLIDAY_*); sin skipTrigger la
      // extensión duplicaría cada escritura (spec 155).
      // Ojo: las queries Prisma son thenables perezosos (se ejecutan al
      // await); el await debe quedar DENTRO del run o la extensión no ve el skip.
      repository: createPrismaHolidayCommands({
        create: (args) =>
          requestContext.run({ ...requestContext.getStore(), skipTrigger: true }, async () => {
            return await prisma.holiday.create(args);
          }),
        update: (args) =>
          requestContext.run({ ...requestContext.getStore(), skipTrigger: true }, async () => {
            return await prisma.holiday.update(args);
          }),
        upsert: (args) =>
          requestContext.run({ ...requestContext.getStore(), skipTrigger: true }, async () => {
            return await prisma.holiday.upsert(args);
          }),
        findUnique: (args) => prisma.holiday.findUnique(args),
        delete: (args) =>
          requestContext.run({ ...requestContext.getStore(), skipTrigger: true }, async () => {
            return await prisma.holiday.delete(args);
          }),
      }),
      provider: createBoostrProvider(
        (input, init) =>
          fetch(input, {
            ...init,
            signal: init?.signal ?? AbortSignal.timeout(5000),
          }),
        logger,
      ),
      id: () => ulid(),
      year: () => new Date().getFullYear(),
      audit: (entry) => auditService.log({ ...entry, category: toAuditCategory(entry.category) }),
      emit: (payload) => SocketService.emit("holiday:updated", payload),
    });
  }

  syncExternalHolidays(year?: number, actorUsername = "SYSTEM") {
    return this.commands().sync(year, actorUsername);
  }
  upsertHoliday(data: HolidayUpsertData, actorUsername: string) {
    return this.commands().upsert(data, actorUsername);
  }
  deleteHoliday(id: string, actorUsername: string) {
    return this.commands().delete(id, actorUsername);
  }
  bulkUpsertHolidays(holidays: BulkHolidayInput[], actorUsername: string) {
    return this.commands().bulk(holidays, actorUsername);
  }
}

export const holidayService = new HolidayService();
