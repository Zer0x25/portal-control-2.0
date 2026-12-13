import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { auditLogService } from "../../services/auditLogService";
import { queryKeys } from "../../lib/queryKeys";

export interface IntegrityStatusSnapshot {
  status: "ok" | "degraded";
  lastRunAt: string | null;
  lastCheckedCount: number;
  lastBrokenCount: number;
  bulkModeLastRun: boolean;
  lastBrokenByReason: {
    missingHash: number;
    hashMismatch: number;
    prevHashMismatch: number;
  };
  lastBackfillAt: string | null;
  lastBackfillProcessed: number;
  lastBackfillErrors: number;
  bulkAlert: {
    lastSignature: string | null;
    lastAlertAt: string | null;
    suppressedCount: number;
  };
  auditChain?: {
    lastRunAt: string | null;
    ok: boolean | null;
    checked: number;
    anchors: number;
    brokenAt: string | null;
    reason: string | null;
  };
}

export const useIntegrityStatus = () => {
  return useQuery<IntegrityStatusSnapshot>({
    queryKey: queryKeys.integrityStatus(),
    queryFn: () => auditLogService.getIntegrityStatus(),
    refetchInterval: 1000 * 30, // Poll every 30 seconds
    staleTime: 1000 * 10,
  });
};

export const useRefreshIntegrityStatus = () => {
  const queryClient = useQueryClient();

  // Expose a stable invalidation action to integrity panels and command buttons.
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.integrityStatus() }),
    [queryClient],
  );
};
